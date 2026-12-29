"""
K2NET FTTH AI Gateway — Lapisan 2: Automated Tenant Knowledge Indexer (ADR-0045 / V122)
Features:
- Idempotent upsert keyed on (tenant_id, source_type, source_ref) + SHA-256 content_hash deduplication
- DLP / PII & Secret Redaction before chunking & embedding
- BM25-First Graceful Degradation (embedding_pending=true when embedding API fails/rate-limits)
- 4 Automated Extractors: FILE_MANAGER (via storage-gateway), COMPLIANCE_DOC, TOPOLOGY_SNAPSHOT, INCIDENT_MEMORY
- Instant De-Index + Semantic Cache Invalidation on Trash/Delete events
- Concurrency Semaphore (max=2) for low-RAM host safety
"""
from __future__ import annotations

import asyncio
import hashlib
import io
import logging
import uuid
from typing import Any, Dict, List, Optional, Tuple

import httpx
from sqlalchemy import text

from app.core.config import settings
from app.core.dlp_redactor import redact_sensitive_text
from app.core.quota_meter import default_daily_limit_for_tier, default_max_docs_for_tier
from app.db.session import get_db_session
from app.db.vector_store import vector_store
from app.services.rag_retriever import DocumentChunker
from app.services.semantic_cache import semantic_cache

logger = logging.getLogger(__name__)

_INDEX_SEMAPHORE = asyncio.Semaphore(2)
_MAX_VAULT_FILE_BYTES = 10 * 1024 * 1024  # 10 MB
_MAX_PDF_PAGES = 50
_ALLOWED_VAULT_FOLDERS = (
    "documents/technical",
    "documents/legal",
    "documents/compliance",
    "documents/billing",
)
_SUPPORTED_TEXT_EXTS = (".pdf", ".txt", ".md", ".markdown", ".csv", ".log")


def resolve_required_permission_for_folder(folder: Optional[str]) -> str:
    f = (folder or "").strip().lower().strip("/")
    if f.startswith("documents/legal") or f.startswith("documents/compliance"):
        return "org.compliance.view"
    if f.startswith("documents/billing"):
        return "billing.view"
    return "storage.files.view"


def is_indexable_vault_folder(folder: Optional[str]) -> bool:
    f = (folder or "").strip().lower().strip("/")
    return any(f == allowed or f.startswith(allowed + "/") for allowed in _ALLOWED_VAULT_FOLDERS)


def extract_text_from_bytes(file_bytes: bytes, content_type: str, file_name: str = "") -> str:
    ct = (content_type or "").lower()
    fn = (file_name or "").lower()
    if "pdf" in ct or fn.endswith(".pdf"):
        try:
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(file_bytes))
            pages = []
            for idx, page in enumerate(reader.pages):
                if idx >= _MAX_PDF_PAGES:
                    break
                extracted = page.extract_text() or ""
                if extracted.strip():
                    pages.append(extracted.strip())
            return "\n\n".join(pages)
        except Exception as exc:
            logger.warning("PDF extraction failed for %s: %s", file_name, exc)
            return ""
    if any(fn.endswith(ext) for ext in _SUPPORTED_TEXT_EXTS) or ct.startswith("text/") or "markdown" in ct or "csv" in ct:
        return file_bytes.decode("utf-8", errors="replace")
    return ""


async def get_or_create_tenant_knowledge_config(tenant_id: uuid.UUID) -> Dict[str, Any]:
    async with get_db_session() as session:
        res = await session.execute(
            text("""
                SELECT c.*, o.slug AS org_slug, COALESCE(o.is_platform_root, false) AS is_platform_root,
                       UPPER(COALESCE(sp.name, 'FREE')) AS plan_tier
                FROM ai_tenant_knowledge_configs c
                JOIN organizations o ON o.id = c.organization_id
                LEFT JOIN subscription_plans sp ON sp.id = o.plan_id
                WHERE c.organization_id = :org_id
                LIMIT 1
            """),
            {"org_id": str(tenant_id)},
        )
        row = res.mappings().fetchone()
        if row:
            return dict(row)

        org_res = await session.execute(
            text("""
                SELECT o.slug, COALESCE(o.is_platform_root, false) AS is_platform_root,
                       UPPER(COALESCE(sp.name, 'FREE')) AS plan_tier
                FROM organizations o
                LEFT JOIN subscription_plans sp ON sp.id = o.plan_id
                WHERE o.id = :org_id
                LIMIT 1
            """),
            {"org_id": str(tenant_id)},
        )
        org_row = org_res.mappings().fetchone()
        tier = "ENTERPRISE" if (org_row and org_row["is_platform_root"]) else (org_row["plan_tier"] if org_row else "FREE")
        max_docs = default_max_docs_for_tier(tier)
        daily_lim = default_daily_limit_for_tier(tier)
        pro_plus = tier in ("PRO", "ENTERPRISE")

        ins = await session.execute(
            text("""
                INSERT INTO ai_tenant_knowledge_configs (
                    organization_id, auto_index_file_manager, auto_index_compliance,
                    auto_index_topology, auto_index_incidents, enable_live_tools,
                    enable_dlp_redaction, max_indexed_documents, daily_query_limit
                ) VALUES (
                    :org_id, true, true, true, :pro_plus, :pro_plus, true, :max_docs, :daily_lim
                )
                ON CONFLICT (organization_id) DO UPDATE SET updated_at = NOW()
                RETURNING *
            """),
            {"org_id": str(tenant_id), "pro_plus": pro_plus, "max_docs": max_docs, "daily_lim": daily_lim},
        )
        created = dict(ins.mappings().fetchone())
        created["plan_tier"] = tier
        created["org_slug"] = org_row["slug"] if org_row else ""
        return created


async def _fetch_storage_object_bytes(tenant_slug: str, object_key: str) -> Optional[bytes]:
    base_url = (settings.STORAGE_GATEWAY_URL or "http://ftth-storage-gateway:5004").rstrip("/")
    slug = (tenant_slug or "").strip()
    headers = {
        "X-Tenant-ID": slug,
        "X-Gateway-Token": settings.GATEWAY_INTERNAL_TOKEN or "",
    }
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.get(
                f"{base_url}/api/v1/objects/content",
                params={"slug": slug, "key": object_key},
                headers=headers,
            )
            if resp.status_code != 200:
                logger.warning("storage-gateway returned %s for key=%s slug=%s", resp.status_code, object_key, slug)
                return None
            if len(resp.content) > _MAX_VAULT_FILE_BYTES:
                logger.warning("Skipping oversized vault file (%d bytes): %s", len(resp.content), object_key)
                return None
            return resp.content
    except Exception as exc:
        logger.warning("Failed fetching vault object %s from storage-gateway: %s", object_key, exc)
        return None


async def upsert_auto_indexed_document(
    *,
    tenant_id: uuid.UUID,
    source_type: str,
    source_ref: str,
    title: str,
    category: str,
    raw_text: str,
    required_permission: Optional[str],
    project_id: Optional[str] = None,
    deep_link_url: Optional[str] = None,
    file_name: Optional[str] = None,
    mime_type: str = "text/markdown",
    enable_dlp: bool = True,
    max_documents: int = 250,
) -> Dict[str, Any]:
    """
    Idempotent upsert with SHA-256 content_hash dedup, DLP redaction, and BM25-First fallback.
    """
    cleaned_text = (raw_text or "").strip()
    if len(cleaned_text) < 20:
        return {"status": "skipped_empty", "source_ref": source_ref}

    redaction_count = 0
    if enable_dlp:
        cleaned_text, redaction_count = redact_sensitive_text(cleaned_text)

    content_hash = hashlib.sha256(cleaned_text.encode("utf-8")).hexdigest()

    async with _INDEX_SEMAPHORE:
        async with get_db_session() as session:
            existing_res = await session.execute(
                text("""
                    SELECT id, content_hash, status, COALESCE(embedding_pending, false) AS embedding_pending
                    FROM ai_documents
                    WHERE tenant_id = :tid AND source_type = :stype AND source_ref = :sref
                    LIMIT 1
                """),
                {"tid": str(tenant_id), "stype": source_type, "sref": source_ref},
            )
            existing = existing_res.mappings().fetchone()

            if existing and existing["content_hash"] == content_hash and existing["status"] == "INDEXED" and not existing["embedding_pending"]:
                await session.execute(
                    text("UPDATE ai_documents SET last_synced_at = NOW() WHERE id = :id"),
                    {"id": str(existing["id"])},
                )
                return {"status": "unchanged", "document_id": str(existing["id"]), "redactions": redaction_count}

            if not existing:
                cnt_res = await session.execute(
                    text("SELECT COUNT(*) FROM ai_documents WHERE tenant_id = :tid AND scope = 'TENANT_INTERNAL'"),
                    {"tid": str(tenant_id)},
                )
                current_count = int(cnt_res.scalar() or 0)
                if current_count >= max_documents:
                    logger.info("Tenant %s reached max_indexed_documents quota (%d/%d); skipping %s", tenant_id, current_count, max_documents, source_ref)
                    return {"status": "quota_exceeded", "source_ref": source_ref}

            doc_id = uuid.UUID(str(existing["id"])) if existing else uuid.uuid4()
            size_bytes = len(cleaned_text.encode("utf-8"))

            if existing:
                await session.execute(
                    text("DELETE FROM ai_document_chunks WHERE document_id = :doc_id AND tenant_id = :tid"),
                    {"doc_id": str(doc_id), "tid": str(tenant_id)},
                )
                await session.execute(
                    text("""
                        UPDATE ai_documents
                        SET title = :title,
                            category = :category,
                            project_id = CAST(:project_id AS uuid),
                            required_permission = :req_perm,
                            deep_link_url = :deep_link,
                            file_name = :file_name,
                            file_size_bytes = :size_bytes,
                            mime_type = :mime_type,
                            raw_content = :raw_content,
                            content_hash = :content_hash,
                            is_auto_indexed = true,
                            status = 'PROCESSING',
                            error_message = NULL,
                            last_synced_at = NOW(),
                            updated_at = NOW()
                        WHERE id = :doc_id AND tenant_id = :tid
                    """),
                    {
                        "doc_id": str(doc_id),
                        "tid": str(tenant_id),
                        "title": title[:250],
                        "category": category.upper()[:95],
                        "project_id": project_id,
                        "req_perm": required_permission,
                        "deep_link": deep_link_url,
                        "file_name": file_name,
                        "size_bytes": size_bytes,
                        "mime_type": mime_type,
                        "raw_content": cleaned_text[:100000],
                        "content_hash": content_hash,
                    },
                )
            else:
                await session.execute(
                    text("""
                        INSERT INTO ai_documents (
                            id, tenant_id, title, category, scope, project_id, required_permission,
                            source_type, source_ref, content_hash, is_auto_indexed, embedding_pending,
                            deep_link_url, file_name, file_size_bytes, mime_type, status, raw_content,
                            last_synced_at, created_at, updated_at
                        ) VALUES (
                            :doc_id, :tid, :title, :category, 'TENANT_INTERNAL', CAST(:project_id AS uuid), :req_perm,
                            :stype, :sref, :content_hash, true, false,
                            :deep_link, :file_name, :size_bytes, :mime_type, 'PROCESSING', :raw_content,
                            NOW(), NOW(), NOW()
                        )
                    """),
                    {
                        "doc_id": str(doc_id),
                        "tid": str(tenant_id),
                        "title": title[:250],
                        "category": category.upper()[:95],
                        "project_id": project_id,
                        "req_perm": required_permission,
                        "stype": source_type,
                        "sref": source_ref,
                        "content_hash": content_hash,
                        "deep_link": deep_link_url,
                        "file_name": file_name,
                        "size_bytes": size_bytes,
                        "mime_type": mime_type,
                        "raw_content": cleaned_text[:100000],
                    },
                )

        chunker = DocumentChunker(chunk_size=settings.RAG_CHUNK_SIZE, overlap=settings.RAG_CHUNK_OVERLAP)
        chunks = chunker.chunk_text(cleaned_text)
        if not chunks:
            await vector_store.update_document_status(doc_id, tenant_id, "FAILED", 0, "No chunks generated")
            return {"status": "failed", "document_id": str(doc_id)}

        from app.services.llm_engine import LLMEngine
        engine = LLMEngine()
        embedding_pending = False
        stored_count = 0

        for idx, chunk_text in enumerate(chunks[:60]):
            vec: Optional[List[float]] = None
            if not embedding_pending:
                try:
                    vec = await engine.generate_embedding(chunk_text)
                except Exception as emb_err:
                    logger.warning(
                        "Embedding failed on doc=%s chunk=%d (%s); switching to BM25-First fallback (embedding_pending=true)",
                        doc_id, idx, emb_err,
                    )
                    embedding_pending = True
                    vec = None

            try:
                await vector_store.store_chunk(
                    document_id=doc_id,
                    tenant_id=tenant_id,
                    chunk_index=idx,
                    content=chunk_text,
                    token_count=chunker.count_tokens(chunk_text),
                    embedding=vec,
                    metadata={
                        "source_type": source_type,
                        "source_ref": source_ref,
                        "required_permission": required_permission,
                        "project_id": project_id,
                        "redactions": redaction_count,
                    },
                )
                stored_count += 1
            except Exception as chunk_err:
                # If pgvector extension is temporarily unavailable, document raw_content FTS still serves queries
                logger.warning("store_chunk failed for doc=%s (%s); marking embedding_pending=true", doc_id, chunk_err)
                embedding_pending = True
                break

        await vector_store.update_document_status(
            document_id=doc_id,
            tenant_id=tenant_id,
            status="INDEXED",
            chunk_count=stored_count,
            error_message=None,
            embedding_pending=embedding_pending,
        )
        await semantic_cache.invalidate_tenant(str(tenant_id))

        return {
            "status": "indexed_bm25_pending" if embedding_pending else "indexed",
            "document_id": str(doc_id),
            "chunks": stored_count,
            "redactions": redaction_count,
        }


async def deindex_source(tenant_id: uuid.UUID, source_type: str, source_ref: str) -> int:
    """Instant removal from ai_documents (cascades chunks) + Redis cache invalidation."""
    async with get_db_session() as session:
        res = await session.execute(
            text("""
                DELETE FROM ai_documents
                WHERE tenant_id = :tid AND source_type = :stype AND source_ref = :sref
            """),
            {"tid": str(tenant_id), "stype": source_type, "sref": source_ref},
        )
        deleted = res.rowcount or 0
    if deleted > 0:
        await semantic_cache.invalidate_tenant(str(tenant_id))
        logger.info("De-indexed %s/%s for tenant=%s", source_type, source_ref, tenant_id)
    return deleted


async def index_single_vault_file(tenant_id: uuid.UUID, object_key: str) -> Dict[str, Any]:
    cfg = await get_or_create_tenant_knowledge_config(tenant_id)
    if not cfg.get("auto_index_file_manager", True):
        return {"status": "disabled"}

    async with get_db_session() as session:
        res = await session.execute(
            text("""
                SELECT id, object_key, folder, display_name, description, content_type,
                       size_bytes, CAST(project_id AS text) AS project_id
                FROM tenant_file_metadata
                WHERE organization_id = :org_id AND object_key = :key AND deleted_at IS NULL
                LIMIT 1
            """),
            {"org_id": str(tenant_id), "key": object_key},
        )
        row = res.mappings().fetchone()

    if not row:
        await deindex_source(tenant_id, "FILE_MANAGER", object_key)
        return {"status": "deindexed_missing"}

    if not is_indexable_vault_folder(row["folder"]):
        return {"status": "skipped_folder", "folder": row["folder"]}

    tenant_slug = str(cfg.get("org_slug") or tenant_id)
    file_bytes = await _fetch_storage_object_bytes(tenant_slug, object_key)
    if not file_bytes:
        return {"status": "skipped_fetch_failed"}

    extracted = extract_text_from_bytes(file_bytes, row["content_type"] or "", row["display_name"] or object_key)
    header = f"# {row['display_name'] or object_key}\nFolder: {row['folder']}\n"
    if row["description"]:
        header += f"Description: {row['description']}\n"
    full_text = f"{header}\n{extracted}".strip()

    req_perm = resolve_required_permission_for_folder(row["folder"])
    folder_q = (row["folder"] or "").strip("/")
    deep_link = f"/files?folder={folder_q}" if folder_q else "/files"

    return await upsert_auto_indexed_document(
        tenant_id=tenant_id,
        source_type="FILE_MANAGER",
        source_ref=object_key,
        title=row["display_name"] or object_key.rsplit("/", 1)[-1],
        category="VAULT_DOCUMENT",
        raw_text=full_text,
        required_permission=req_perm,
        project_id=row["project_id"],
        deep_link_url=deep_link,
        file_name=row["display_name"],
        mime_type=row["content_type"] or "application/octet-stream",
        enable_dlp=bool(cfg.get("enable_dlp_redaction", True)),
        max_documents=int(cfg.get("max_indexed_documents", 25)),
    )


async def index_single_compliance_doc(tenant_id: uuid.UUID, compliance_doc_id: str) -> Dict[str, Any]:
    cfg = await get_or_create_tenant_knowledge_config(tenant_id)
    if not cfg.get("auto_index_compliance", True):
        return {"status": "disabled"}

    async with get_db_session() as session:
        res = await session.execute(
            text("""
                SELECT id, doc_code, title, category, status, current_version, object_key,
                       file_name, content_type, reviewer_notes, expiry_date
                FROM tenant_compliance_documents
                WHERE organization_id = :org_id AND id = CAST(:doc_id AS uuid) AND deleted_at IS NULL
                LIMIT 1
            """),
            {"org_id": str(tenant_id), "doc_id": compliance_doc_id},
        )
        row = res.mappings().fetchone()

    if not row or not row["object_key"]:
        await deindex_source(tenant_id, "COMPLIANCE_DOC", compliance_doc_id)
        return {"status": "deindexed"}

    tenant_slug = str(cfg.get("org_slug") or tenant_id)
    file_bytes = await _fetch_storage_object_bytes(tenant_slug, row["object_key"])
    body = extract_text_from_bytes(file_bytes, row["content_type"] or "", row["file_name"] or "") if file_bytes else ""
    summary = (
        f"# Compliance Document: {row['title']} ({row['doc_code']})\n"
        f"- Category: {row['category']}\n"
        f"- Verification Status: {row['status']} (v{row['current_version']})\n"
        f"- Expiry Date: {row['expiry_date'] or 'N/A'}\n"
        f"- Reviewer Notes: {row['reviewer_notes'] or '-'}\n\n"
        f"{body}"
    ).strip()

    return await upsert_auto_indexed_document(
        tenant_id=tenant_id,
        source_type="COMPLIANCE_DOC",
        source_ref=str(row["id"]),
        title=f"[Compliance] {row['title']} ({row['doc_code']})",
        category="LEGAL_COMPLIANCE",
        raw_text=summary,
        required_permission="org.compliance.view",
        project_id=None,
        deep_link_url="/settings/compliance",
        file_name=row["file_name"],
        mime_type=row["content_type"] or "application/pdf",
        enable_dlp=bool(cfg.get("enable_dlp_redaction", True)),
        max_documents=int(cfg.get("max_indexed_documents", 25)),
    )


async def sync_topology_snapshots(tenant_id: uuid.UUID, project_id: Optional[str] = None) -> int:
    cfg = await get_or_create_tenant_knowledge_config(tenant_id)
    if not cfg.get("auto_index_topology", True):
        return 0

    proj_filter = "AND id = CAST(:pid AS uuid)" if project_id else ""
    params: Dict[str, Any] = {"org_id": str(tenant_id)}
    if project_id:
        params["pid"] = project_id

    async with get_db_session() as session:
        proj_res = await session.execute(
            text(f"""
                SELECT CAST(id AS text) AS id, name, code, region, status, description
                FROM projects
                WHERE organization_id = :org_id AND deleted_at IS NULL {proj_filter}
                ORDER BY created_at DESC
                LIMIT 50
            """),
            params,
        )
        projects = proj_res.mappings().fetchall()

        plans_res = await session.execute(
            text("""
                SELECT code, name, download_mbps, upload_mbps, monthly_price, currency
                FROM isp_service_plans
                WHERE organization_id = :org_id AND deleted_at IS NULL AND is_active = true
                ORDER BY monthly_price ASC
                LIMIT 20
            """),
            {"org_id": str(tenant_id)},
        )
        plans = plans_res.mappings().fetchall()

    synced = 0
    for proj in projects:
        pid = proj["id"]
        async with get_db_session() as session:
            pops_cnt = (await session.execute(
                text("SELECT COUNT(*) FROM network_pops WHERE organization_id = :oid AND project_id = CAST(:pid AS uuid) AND deleted_at IS NULL"),
                {"oid": str(tenant_id), "pid": pid},
            )).scalar() or 0

            nodes_res = await session.execute(
                text("""
                    SELECT UPPER(COALESCE(node_type, 'OTHER')) AS nt, COUNT(*) AS cnt
                    FROM network_nodes
                    WHERE organization_id = :oid AND project_id = CAST(:pid AS uuid) AND deleted_at IS NULL
                    GROUP BY UPPER(COALESCE(node_type, 'OTHER'))
                """),
                {"oid": str(tenant_id), "pid": pid},
            )
            node_counts = {r[0]: int(r[1]) for r in nodes_res.fetchall()}

            hot_odps_res = await session.execute(
                text("""
                    SELECT nn.code, o.used_port, o.total_port
                    FROM odp o
                    JOIN network_nodes nn ON nn.id = o.id
                    WHERE nn.organization_id = :oid AND nn.project_id = CAST(:pid AS uuid)
                      AND nn.deleted_at IS NULL AND o.total_port > 0
                      AND (CAST(o.used_port AS float) / o.total_port) >= 0.85
                    ORDER BY (o.total_port - o.used_port) ASC
                    LIMIT 15
                """),
                {"oid": str(tenant_id), "pid": pid},
            )
            hot_odps = hot_odps_res.mappings().fetchall()

        lines = [
            f"# Ringkasan Topologi FTTH Proyek: {proj['name']} ({proj['code'] or pid[:8]})",
            f"- Wilayah / Region: {proj['region'] or '-'}",
            f"- Status Proyek: {proj['status'] or 'ACTIVE'}",
            f"- Total POP: {pops_cnt}",
            f"- Jumlah Node Jaringan: OLT={node_counts.get('OLT', 0)}, ODC={node_counts.get('ODC', 0)}, ODP={node_counts.get('ODP', 0)}, Customer={node_counts.get('CUSTOMER', 0)}",
        ]
        if hot_odps:
            lines.append("\n## Daftar ODP Utilitas Tinggi (>= 85%):")
            for ho in hot_odps:
                free = max(0, int(ho["total_port"]) - int(ho["used_port"]))
                lines.append(f"- {ho['code']}: terpakai {ho['used_port']}/{ho['total_port']} port (sisa {free} port)")
        if plans:
            lines.append("\n## Katalog Paket Broadband Aktif:")
            for pl in plans:
                lines.append(f"- {pl['name']} ({pl['code']}): {pl['download_mbps']}/{pl['upload_mbps']} Mbps — {pl['currency']} {pl['monthly_price']}")

        await upsert_auto_indexed_document(
            tenant_id=tenant_id,
            source_type="TOPOLOGY_SNAPSHOT",
            source_ref=f"project:{pid}",
            title=f"[Topology Snapshot] {proj['name']}",
            category="GIS_MANUAL",
            raw_text="\n".join(lines),
            required_permission="network.view",
            project_id=pid,
            deep_link_url=f"/project/{pid}/infrastructure/topology",
            enable_dlp=bool(cfg.get("enable_dlp_redaction", True)),
            max_documents=int(cfg.get("max_indexed_documents", 25)),
        )
        synced += 1

    return synced


async def sync_resolved_incidents(tenant_id: uuid.UUID, project_id: Optional[str] = None, days: int = 90) -> int:
    cfg = await get_or_create_tenant_knowledge_config(tenant_id)
    if not cfg.get("auto_index_incidents", True):
        return 0

    proj_filter = "AND project_id = CAST(:pid AS uuid)" if project_id else ""
    params: Dict[str, Any] = {"org_id": str(tenant_id), "days": days}
    if project_id:
        params["pid"] = project_id

    synced = 0
    async with get_db_session() as session:
        out_res = await session.execute(
            text(f"""
                SELECT CAST(id AS text) AS id, CAST(project_id AS text) AS project_id,
                       root_asset_type, root_asset_code, title, description, severity,
                       affected_customers_count, duration_minutes, root_cause_summary, resolved_at
                FROM network_outages
                WHERE organization_id = :org_id AND status = 'RESOLVED'
                  AND resolved_at >= NOW() - make_interval(days => :days)
                  {proj_filter}
                ORDER BY resolved_at DESC
                LIMIT 30
            """),
            params,
        )
        outages = out_res.mappings().fetchall()

        tkt_res = await session.execute(
            text(f"""
                SELECT CAST(id AS text) AS id, CAST(project_id AS text) AS project_id,
                       title, description, priority, ticket_source, resolved_at
                FROM tasks
                WHERE organization_id = :org_id AND deleted_at IS NULL
                  AND UPPER(COALESCE(scope, '')) = 'TENANT_INTERNAL'
                  AND status IN ('RESOLVED', 'CLOSED', 'DONE')
                  AND resolved_at >= NOW() - make_interval(days => :days)
                  {proj_filter}
                ORDER BY resolved_at DESC
                LIMIT 30
            """),
            params,
        )
        tickets = tkt_res.mappings().fetchall()

    for out in outages:
        pid = out["project_id"]
        text_body = (
            f"# Memori Insiden Gangguan Selesai: {out['title']}\n"
            f"- Aset Terdampak: {out['root_asset_type']} {out['root_asset_code']}\n"
            f"- Severity: {out['severity']} | Pelanggan Terdampak: {out['affected_customers_count']} | Durasi: {out['duration_minutes'] or 0} menit\n"
            f"- Waktu Pemulihan: {out['resolved_at']}\n"
            f"- Deskripsi: {out['description'] or '-'}\n"
            f"- Root Cause & Resolusi: {out['root_cause_summary'] or 'Diselesaikan oleh tim NOC.'}\n"
        )
        await upsert_auto_indexed_document(
            tenant_id=tenant_id,
            source_type="INCIDENT_MEMORY",
            source_ref=f"outage:{out['id']}",
            title=f"[Incident Outage] {out['root_asset_code']}: {out['title']}",
            category="TROUBLESHOOTING",
            raw_text=text_body,
            required_permission="ticket.view",
            project_id=pid,
            deep_link_url=f"/project/{pid}/issues/outages" if pid else "/projects",
            enable_dlp=bool(cfg.get("enable_dlp_redaction", True)),
            max_documents=int(cfg.get("max_indexed_documents", 25)),
        )
        synced += 1

    for tkt in tickets:
        pid = tkt["project_id"]
        text_body = (
            f"# Memori Tiket Gangguan Selesai: {tkt['title']}\n"
            f"- Prioritas: {tkt['priority']} | Sumber: {tkt['ticket_source']}\n"
            f"- Diselesaikan pada: {tkt['resolved_at']}\n"
            f"- Detail & Resolusi:\n{tkt['description'] or '-'}\n"
        )
        await upsert_auto_indexed_document(
            tenant_id=tenant_id,
            source_type="INCIDENT_MEMORY",
            source_ref=f"ticket:{tkt['id']}",
            title=f"[Resolved Ticket] {tkt['title']}",
            category="TROUBLESHOOTING",
            raw_text=text_body,
            required_permission="ticket.view",
            project_id=pid,
            deep_link_url=f"/project/{pid}/issues/tickets" if pid else "/projects",
            enable_dlp=bool(cfg.get("enable_dlp_redaction", True)),
            max_documents=int(cfg.get("max_indexed_documents", 25)),
        )
        synced += 1

    return synced


async def run_full_tenant_sync(tenant_id: uuid.UUID) -> Dict[str, Any]:
    """Runs full idempotent delta sync across all enabled Layer 2 sources for a tenant."""
    cfg = await get_or_create_tenant_knowledge_config(tenant_id)
    stats = {"vault_files": 0, "compliance_docs": 0, "topology_snapshots": 0, "incident_memories": 0}
    try:
        async with get_db_session() as session:
            await session.execute(
                text("UPDATE ai_tenant_knowledge_configs SET last_sync_status = 'SYNCING', last_sync_error = NULL, updated_at = NOW() WHERE organization_id = :oid"),
                {"oid": str(tenant_id)},
            )

        if cfg.get("auto_index_file_manager", True):
            async with get_db_session() as session:
                f_res = await session.execute(
                    text("""
                        SELECT object_key, folder FROM tenant_file_metadata
                        WHERE organization_id = :oid AND deleted_at IS NULL
                        ORDER BY updated_at DESC LIMIT 50
                    """),
                    {"oid": str(tenant_id)},
                )
                for r in f_res.mappings().fetchall():
                    if is_indexable_vault_folder(r["folder"]):
                        res = await index_single_vault_file(tenant_id, r["object_key"])
                        if res.get("status", "").startswith("indexed") or res.get("status") == "unchanged":
                            stats["vault_files"] += 1

        if cfg.get("auto_index_compliance", True):
            async with get_db_session() as session:
                c_res = await session.execute(
                    text("""
                        SELECT CAST(id AS text) AS id FROM tenant_compliance_documents
                        WHERE organization_id = :oid AND deleted_at IS NULL AND object_key IS NOT NULL
                        LIMIT 30
                    """),
                    {"oid": str(tenant_id)},
                )
                for r in c_res.mappings().fetchall():
                    res = await index_single_compliance_doc(tenant_id, r["id"])
                    if res.get("status", "").startswith("indexed") or res.get("status") == "unchanged":
                        stats["compliance_docs"] += 1

        if cfg.get("auto_index_topology", True):
            stats["topology_snapshots"] = await sync_topology_snapshots(tenant_id)

        if cfg.get("auto_index_incidents", True):
            stats["incident_memories"] = await sync_resolved_incidents(tenant_id)

        async with get_db_session() as session:
            await session.execute(
                text("""
                    UPDATE ai_tenant_knowledge_configs
                    SET last_full_sync_at = NOW(), last_sync_status = 'IDLE', last_sync_error = NULL, updated_at = NOW()
                    WHERE organization_id = :oid
                """),
                {"oid": str(tenant_id)},
            )
        return {"status": "ok", "stats": stats}
    except Exception as exc:
        logger.error("Full tenant sync failed for tenant=%s: %s", tenant_id, exc)
        async with get_db_session() as session:
            await session.execute(
                text("""
                    UPDATE ai_tenant_knowledge_configs
                    SET last_sync_status = 'ERROR', last_sync_error = :err, updated_at = NOW()
                    WHERE organization_id = :oid
                """),
                {"oid": str(tenant_id), "err": str(exc)[:500]},
            )
        return {"status": "error", "error": str(exc), "stats": stats}


async def backfill_pending_embeddings(limit: int = 10) -> int:
    """Backfills vectors for BM25-First documents marked embedding_pending=true."""
    from app.services.llm_engine import LLMEngine
    engine = LLMEngine()
    repaired = 0

    async with get_db_session() as session:
        res = await session.execute(
            text("""
                SELECT id, tenant_id FROM ai_documents
                WHERE embedding_pending = true AND status = 'INDEXED'
                ORDER BY updated_at ASC LIMIT :lim
            """),
            {"lim": limit},
        )
        docs = res.mappings().fetchall()

    for doc in docs:
        doc_id = str(doc["id"])
        tid = str(doc["tenant_id"])
        try:
            async with get_db_session() as session:
                ch_res = await session.execute(
                    text("""
                        SELECT id, content FROM ai_document_chunks
                        WHERE document_id = CAST(:did AS uuid) AND tenant_id = CAST(:tid AS uuid) AND embedding IS NULL
                        ORDER BY chunk_index ASC LIMIT 40
                    """),
                    {"did": doc_id, "tid": tid},
                )
                chunks = ch_res.mappings().fetchall()
            for ch in chunks:
                vec = await engine.generate_embedding(ch["content"])
                async with get_db_session() as session:
                    await session.execute(
                        text("UPDATE ai_document_chunks SET embedding = CAST(:vec AS vector) WHERE id = CAST(:cid AS uuid)"),
                        {"vec": str(vec), "cid": str(ch["id"])},
                    )
            async with get_db_session() as session:
                await session.execute(
                    text("UPDATE ai_documents SET embedding_pending = false, updated_at = NOW() WHERE id = CAST(:did AS uuid)"),
                    {"did": doc_id},
                )
            repaired += 1
        except Exception as exc:
            logger.debug("Embedding backfill deferred for doc=%s: %s", doc_id, exc)
            break
    return repaired
