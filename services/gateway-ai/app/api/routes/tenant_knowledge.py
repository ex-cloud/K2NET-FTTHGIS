"""
K2NET FTTH AI Gateway — Tenant AI Knowledge Hub, Retrieval Tester, @ Mentions & Ephemeral Attachments
Reference: RFC-008, ADR-0045 (V122)
"""
from __future__ import annotations

import logging
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import text

from app.api.dependencies import (
    TenantContext,
    require_tenant_permission,
    verify_gateway_and_tenant,
)
from app.core.dlp_redactor import redact_sensitive_text
from app.core.quota_meter import (
    default_daily_limit_for_tier,
    default_max_docs_for_tier,
    get_daily_quota_status,
)
from app.db.session import get_db_session
from app.services.index_event_listener import enqueue_index_event
from app.services.live_tools import route_and_execute_live_tools
from app.services.rag_retriever import RAGRetriever
from app.services.semantic_cache import semantic_cache
from app.services.tenant_indexer import (
    extract_text_from_bytes,
    get_or_create_tenant_knowledge_config,
    run_full_tenant_sync,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1/ai/tenant", tags=["Tenant AI Knowledge & Agentic UX"])

_MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024  # 5 MB ephemeral attachment limit


class TenantKnowledgeConfigUpdate(BaseModel):
    auto_index_file_manager: Optional[bool] = None
    auto_index_compliance: Optional[bool] = None
    auto_index_topology: Optional[bool] = None
    auto_index_incidents: Optional[bool] = None
    enable_live_tools: Optional[bool] = None
    enable_dlp_redaction: Optional[bool] = None


class RetrievalTestRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=1000)
    project_id: Optional[str] = None
    limit: int = Field(default=6, ge=1, le=15)


@router.get("/knowledge/config")
async def get_tenant_knowledge_config(
    ctx: TenantContext = Depends(verify_gateway_and_tenant),
):
    """Returns Tenant AI Knowledge Hub configuration, document counts & daily query quota."""
    require_tenant_permission(ctx, "ai.copilot.use")
    cfg = await get_or_create_tenant_knowledge_config(ctx.tenant_id)
    daily_limit = int(cfg.get("daily_query_limit") or default_daily_limit_for_tier(ctx.plan_tier))
    quota = await get_daily_quota_status(ctx.tenant_id, daily_limit)

    async with get_db_session() as session:
        counts_res = await session.execute(
            text("""
                SELECT
                    COUNT(*) FILTER (WHERE tenant_id = :tid AND scope = 'TENANT_INTERNAL') AS tenant_docs,
                    COUNT(*) FILTER (WHERE tenant_id = :tid AND scope = 'TENANT_INTERNAL' AND is_auto_indexed = true) AS auto_indexed_docs,
                    COALESCE(SUM(chunk_count) FILTER (WHERE tenant_id = :tid AND scope = 'TENANT_INTERNAL'), 0) AS tenant_chunks,
                    COUNT(*) FILTER (WHERE tenant_id = '00000000-0000-0000-0000-000000000000' AND scope = 'GLOBAL' AND status = 'INDEXED') AS global_base_docs,
                    COUNT(*) FILTER (WHERE tenant_id = :tid AND embedding_pending = true) AS embedding_pending_docs
                FROM ai_documents
            """),
            {"tid": str(ctx.tenant_id)},
        )
        c = dict(counts_res.mappings().fetchone())

    return {
        "organization_id": str(ctx.tenant_id),
        "plan_tier": ctx.plan_tier,
        "auto_index_file_manager": bool(cfg.get("auto_index_file_manager", True)),
        "auto_index_compliance": bool(cfg.get("auto_index_compliance", True)),
        "auto_index_topology": bool(cfg.get("auto_index_topology", True)),
        "auto_index_incidents": bool(cfg.get("auto_index_incidents", True)),
        "enable_live_tools": bool(cfg.get("enable_live_tools", True)),
        "enable_dlp_redaction": bool(cfg.get("enable_dlp_redaction", True)),
        "max_indexed_documents": int(cfg.get("max_indexed_documents") or default_max_docs_for_tier(ctx.plan_tier)),
        "daily_query_limit": daily_limit,
        "last_full_sync_at": cfg.get("last_full_sync_at"),
        "last_sync_status": cfg.get("last_sync_status") or "IDLE",
        "last_sync_error": cfg.get("last_sync_error"),
        "stats": {
            "tenant_docs": int(c.get("tenant_docs") or 0),
            "auto_indexed_docs": int(c.get("auto_indexed_docs") or 0),
            "tenant_chunks": int(c.get("tenant_chunks") or 0),
            "global_base_docs": int(c.get("global_base_docs") or 0),
            "embedding_pending_docs": int(c.get("embedding_pending_docs") or 0),
        },
        "quota": quota,
    }


@router.put("/knowledge/config")
async def update_tenant_knowledge_config(
    payload: TenantKnowledgeConfigUpdate,
    ctx: TenantContext = Depends(verify_gateway_and_tenant),
):
    require_tenant_permission(ctx, "ai.knowledge.manage")
    await get_or_create_tenant_knowledge_config(ctx.tenant_id)

    updates: List[str] = ["updated_at = NOW()"]
    params: Dict[str, Any] = {"oid": str(ctx.tenant_id)}
    for field_name in (
        "auto_index_file_manager",
        "auto_index_compliance",
        "auto_index_topology",
        "auto_index_incidents",
        "enable_live_tools",
        "enable_dlp_redaction",
    ):
        val = getattr(payload, field_name)
        if val is not None:
            updates.append(f"{field_name} = :{field_name}")
            params[field_name] = bool(val)

    async with get_db_session() as session:
        await session.execute(
            text(f"UPDATE ai_tenant_knowledge_configs SET {', '.join(updates)} WHERE organization_id = :oid"),
            params,
        )

    await semantic_cache.invalidate_tenant(str(ctx.tenant_id))
    return await get_tenant_knowledge_config(ctx)


@router.post("/knowledge/sync")
async def trigger_tenant_knowledge_sync(
    immediate: bool = Query(default=True),
    ctx: TenantContext = Depends(verify_gateway_and_tenant),
):
    """Triggers a delta synchronization of all enabled Layer 2 knowledge sources."""
    require_tenant_permission(ctx, "ai.knowledge.manage")
    if immediate:
        result = await run_full_tenant_sync(ctx.tenant_id)
        return result
    queued = await enqueue_index_event({"action": "FULL_SYNC", "tenant_id": str(ctx.tenant_id)})
    return {"status": "queued" if queued else "fallback_running"}


@router.get("/knowledge/documents")
async def list_tenant_knowledge_documents(
    source_type: Optional[str] = Query(default=None),
    project_id: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    search: Optional[str] = Query(default=None),
    include_global: bool = Query(default=True),
    page: int = Query(default=0, ge=0),
    size: int = Query(default=20, ge=1, le=100),
    ctx: TenantContext = Depends(verify_gateway_and_tenant),
):
    """Server-side paginated listing of Tenant Knowledge Hub documents (+ Global Base Knowledge)."""
    require_tenant_permission(ctx, "ai.knowledge.manage")

    params: Dict[str, Any] = {
        "tid": str(ctx.tenant_id),
        "limit": size,
        "offset": page * size,
    }

    if include_global:
        scope_cond = "((d.tenant_id = :tid AND d.scope = 'TENANT_INTERNAL') OR (d.tenant_id = '00000000-0000-0000-0000-000000000000' AND d.scope = 'GLOBAL' AND d.status = 'INDEXED'))"
    else:
        scope_cond = "(d.tenant_id = :tid AND d.scope = 'TENANT_INTERNAL')"

    conditions = [scope_cond]
    if source_type and source_type.upper() != "ALL":
        conditions.append("COALESCE(d.source_type, 'MANUAL') = :stype")
        params["stype"] = source_type.upper()
    if project_id and project_id.upper() != "ALL":
        conditions.append("CAST(d.project_id AS text) = :pid")
        params["pid"] = project_id
    if status_filter and status_filter.upper() != "ALL":
        conditions.append("d.status = :st")
        params["st"] = status_filter.upper()
    if search and search.strip():
        conditions.append("(d.title ILIKE :q OR COALESCE(d.source_ref, '') ILIKE :q)")
        params["q"] = f"%{search.strip()}%"

    where_sql = " AND ".join(conditions)

    async with get_db_session() as session:
        total = int((await session.execute(
            text(f"SELECT COUNT(*) FROM ai_documents d WHERE {where_sql}"),
            params,
        )).scalar() or 0)

        rows = (await session.execute(
            text(f"""
                SELECT
                    CAST(d.id AS text) AS id,
                    CAST(d.tenant_id AS text) AS tenant_id,
                    d.title, d.category, d.scope,
                    COALESCE(d.source_type, 'MANUAL') AS source_type,
                    d.source_ref,
                    d.required_permission,
                    CAST(d.project_id AS text) AS project_id,
                    p.name AS project_name,
                    d.deep_link_url,
                    COALESCE(d.is_auto_indexed, false) AS is_auto_indexed,
                    COALESCE(d.embedding_pending, false) AS embedding_pending,
                    d.status, d.chunk_count, d.file_size_bytes,
                    d.last_synced_at, d.updated_at, d.created_at
                FROM ai_documents d
                LEFT JOIN projects p ON p.id = d.project_id
                WHERE {where_sql}
                ORDER BY d.updated_at DESC
                LIMIT :limit OFFSET :offset
            """),
            params,
        )).mappings().fetchall()

    return {
        "content": [dict(r) for r in rows],
        "totalElements": total,
        "page": page,
        "size": size,
        "totalPages": (total + size - 1) // size if size > 0 else 1,
    }


@router.delete("/knowledge/documents/{doc_id}")
async def delete_tenant_knowledge_document(
    doc_id: uuid.UUID,
    ctx: TenantContext = Depends(verify_gateway_and_tenant),
):
    require_tenant_permission(ctx, "ai.knowledge.manage")
    async with get_db_session() as session:
        res = await session.execute(
            text("""
                DELETE FROM ai_documents
                WHERE id = :did AND tenant_id = :tid AND scope = 'TENANT_INTERNAL'
            """),
            {"did": str(doc_id), "tid": str(ctx.tenant_id)},
        )
        if not res.rowcount:
            raise HTTPException(status_code=404, detail="Dokumen tenant tidak ditemukan atau bersifat global read-only.")
    await semantic_cache.invalidate_tenant(str(ctx.tenant_id))
    return {"status": "deleted", "id": str(doc_id)}


@router.post("/knowledge/test-retrieval")
async def test_tenant_knowledge_retrieval(
    payload: RetrievalTestRequest,
    ctx: TenantContext = Depends(verify_gateway_and_tenant),
):
    """
    Live RAG Retrieval Tester ('Test My Knowledge Base') for Tenant Admin transparency & PBAC verification.
    """
    require_tenant_permission(ctx, "ai.knowledge.manage")
    if payload.project_id and not ctx.can_access_project(payload.project_id):
        raise HTTPException(status_code=403, detail="Forbidden: Akses lintas-proyek ditolak.")

    retriever = RAGRetriever(
        tenant_id=ctx.tenant_id,
        is_platform_admin=ctx.is_platform_admin,
        user_permissions=ctx.permissions,
        all_projects_allowed=ctx.all_projects_allowed,
        allowed_project_ids=ctx.allowed_project_ids,
        active_project_id=payload.project_id,
        include_global_base=not ctx.is_platform_admin,
    )
    _, sources = await retriever.retrieve_context(
        query=payload.query,
        limit=payload.limit,
        scope="GENERAL",
    )
    live_tools, _, _ = await route_and_execute_live_tools(
        ctx,
        payload.query,
        active_project_id=payload.project_id,
    )
    return {
        "query": payload.query,
        "project_id": payload.project_id,
        "caller_role": ctx.actor_role,
        "strict_project_isolation": ctx.strict_project_isolation,
        "chunks_matched": sources,
        "live_tools_triggered": [
            {
                "tool": t.get("tool"),
                "status": t.get("status"),
                "title": t.get("title"),
                "required_permission": t.get("required_permission"),
                "summary_preview": (t.get("summary_text") or "")[:300],
            }
            for t in live_tools
        ],
    }


@router.get("/resources/search")
async def search_mentionable_resources(
    q: str = Query(default="", max_length=100),
    resource_type: str = Query(default="all", alias="type"),
    project_id: Optional[str] = Query(default=None),
    ctx: TenantContext = Depends(verify_gateway_and_tenant),
):
    """
    Autocomplete endpoint for '@' Resource Mentions in AiPromptInput.
    Strictly filtered by organization_id, PBAC permissions, and Strict Project Isolation!
    """
    require_tenant_permission(ctx, "ai.copilot.use")
    if project_id and not ctx.can_access_project(project_id):
        raise HTTPException(status_code=403, detail="Forbidden: Akses proyek tidak diizinkan.")

    search_pat = f"%{q.strip()}%"
    rtype = (resource_type or "all").lower()
    items: List[Dict[str, Any]] = []

    proj_guard_clause = ""
    base_params: Dict[str, Any] = {"oid": str(ctx.tenant_id), "pat": search_pat}
    if not ctx.is_platform_admin and not ctx.all_projects_allowed:
        if not ctx.allowed_project_ids:
            return {"items": []}
        proj_guard_clause = "AND CAST(id AS text) = ANY(:allowed_pids)"
        base_params["allowed_pids"] = list(ctx.allowed_project_ids)

    async with get_db_session() as session:
        # 1. Projects (@project)
        if rtype in ("all", "project"):
            p_rows = (await session.execute(
                text(f"""
                    SELECT CAST(id AS text) AS id, name, code, region
                    FROM projects
                    WHERE organization_id = :oid AND deleted_at IS NULL
                      {proj_guard_clause}
                      AND (name ILIKE :pat OR COALESCE(code, '') ILIKE :pat)
                    ORDER BY name ASC LIMIT 6
                """),
                base_params,
            )).mappings().fetchall()
            for r in p_rows:
                items.append({
                    "id": r["id"],
                    "type": "project",
                    "label": r["name"],
                    "subtitle": r["code"] or r["region"] or "FTTH Project",
                    "project_id": r["id"],
                })

        # 2. ODP & OLT nodes (@odp, @olt) — requires network.view
        if rtype in ("all", "odp", "olt") and ctx.has_permission("network.view"):
            node_params = dict(base_params)
            node_proj_sql = ""
            if project_id:
                node_proj_sql += " AND CAST(nn.project_id AS text) = :active_pid"
                node_params["active_pid"] = project_id
            if not ctx.is_platform_admin and not ctx.all_projects_allowed:
                node_proj_sql += " AND CAST(nn.project_id AS text) = ANY(:allowed_pids)"

            allowed_types = ["ODP", "OLT"] if rtype == "all" else [rtype.upper()]
            node_params["ntypes"] = allowed_types
            n_rows = (await session.execute(
                text(f"""
                    SELECT CAST(nn.id AS text) AS id, UPPER(nn.node_type) AS nt, nn.code,
                           CAST(nn.project_id AS text) AS project_id, p.name AS project_name
                    FROM network_nodes nn
                    LEFT JOIN projects p ON p.id = nn.project_id
                    WHERE nn.organization_id = :oid AND nn.deleted_at IS NULL
                      AND UPPER(nn.node_type) = ANY(:ntypes)
                      AND nn.code ILIKE :pat
                      {node_proj_sql}
                    ORDER BY nn.code ASC LIMIT 8
                """),
                node_params,
            )).mappings().fetchall()
            for r in n_rows:
                items.append({
                    "id": r["id"],
                    "type": r["nt"].lower(),
                    "label": r["code"],
                    "subtitle": f"{r['nt']} · {r['project_name'] or '-'}",
                    "project_id": r["project_id"],
                })

        # 3. Vault Files (@file) — requires storage.files.view (and org.compliance.view for legal/compliance)
        if rtype in ("all", "file") and ctx.has_permission("storage.files.view"):
            f_params = dict(base_params)
            f_extra = ""
            if not ctx.has_permission("org.compliance.view"):
                f_extra += " AND LOWER(COALESCE(folder, '')) NOT LIKE 'documents/legal%' AND LOWER(COALESCE(folder, '')) NOT LIKE 'documents/compliance%'"
            if not ctx.has_permission("billing.view"):
                f_extra += " AND LOWER(COALESCE(folder, '')) NOT LIKE 'documents/billing%'"
            if project_id:
                f_extra += " AND (project_id IS NULL OR CAST(project_id AS text) = :active_pid)"
                f_params["active_pid"] = project_id

            f_rows = (await session.execute(
                text(f"""
                    SELECT CAST(id AS text) AS id, display_name, folder, object_key,
                           CAST(project_id AS text) AS project_id
                    FROM tenant_file_metadata
                    WHERE organization_id = :oid AND deleted_at IS NULL
                      AND (COALESCE(display_name, '') ILIKE :pat OR object_key ILIKE :pat)
                      {f_extra}
                    ORDER BY updated_at DESC LIMIT 6
                """),
                f_params,
            )).mappings().fetchall()
            for r in f_rows:
                items.append({
                    "id": r["object_key"],
                    "type": "file",
                    "label": r["display_name"] or r["object_key"].rsplit("/", 1)[-1],
                    "subtitle": f"Vault · {r['folder'] or 'root'}",
                    "project_id": r["project_id"],
                })

        # 4. Open Tickets (@ticket) — requires ticket.view
        if rtype in ("all", "ticket") and ctx.has_permission("ticket.view"):
            t_params = dict(base_params)
            t_extra = ""
            if project_id:
                t_extra += " AND CAST(t.project_id AS text) = :active_pid"
                t_params["active_pid"] = project_id
            if not ctx.is_platform_admin and not ctx.all_projects_allowed:
                t_extra += " AND CAST(t.project_id AS text) = ANY(:allowed_pids)"

            t_rows = (await session.execute(
                text(f"""
                    SELECT CAST(t.id AS text) AS id, t.title, t.status, t.priority,
                           CAST(t.project_id AS text) AS project_id
                    FROM tasks t
                    WHERE t.organization_id = :oid AND t.deleted_at IS NULL
                      AND UPPER(COALESCE(t.scope, 'TENANT_INTERNAL')) = 'TENANT_INTERNAL'
                      AND (t.title ILIKE :pat OR CAST(t.id AS text) ILIKE :pat)
                      {t_extra}
                    ORDER BY t.created_at DESC LIMIT 6
                """),
                t_params,
            )).mappings().fetchall()
            for r in t_rows:
                items.append({
                    "id": r["id"],
                    "type": "ticket",
                    "label": f"#{r['id'][:8].upper()} {r['title'][:42]}",
                    "subtitle": f"{r['priority']} · {r['status']}",
                    "project_id": r["project_id"],
                })

    return {"items": items[:15]}


@router.post("/attachments/parse")
async def parse_ephemeral_chat_attachment(
    file: UploadFile = File(...),
    ctx: TenantContext = Depends(verify_gateway_and_tenant),
):
    """
    Ephemeral In-Chat File Attachment Parser (<= 5 MB, PDF/TXT/MD/CSV/LOG).
    Runs DLP Secret Redaction before returning text to the active chat session.
    Does NOT persist into permanent Vector DB (user can optionally Save to Vault separately).
    """
    require_tenant_permission(ctx, "ai.copilot.use")
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="File lampiran kosong.")
    if len(raw_bytes) > _MAX_ATTACHMENT_BYTES:
        raise HTTPException(status_code=413, detail="Ukuran lampiran melebihi batas maksimum 5 MB.")

    fname = (file.filename or "attachment.txt").strip()
    ct = file.content_type or "text/plain"
    extracted = extract_text_from_bytes(raw_bytes, ct, fname)
    if not extracted.strip():
        raise HTTPException(
            status_code=422,
            detail="Format berkas tidak dapat diekstrak. Gunakan PDF berbasis teks, TXT, MD, CSV, atau LOG.",
        )

    sanitized, redactions = redact_sensitive_text(extracted)
    trimmed = sanitized[:16000]
    return {
        "file_name": fname,
        "content_type": ct,
        "size_bytes": len(raw_bytes),
        "char_count": len(trimmed),
        "truncated": len(sanitized) > 16000,
        "dlp_redactions": redactions,
        "extracted_text": trimmed,
    }
