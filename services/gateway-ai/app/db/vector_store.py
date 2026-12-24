"""
K2NET FTTH AI Gateway — Vector Store (ADR-0045 / V122 PBAC & 3-Layer Auto-RAG)
Pencarian kemiripan kosinus pgvector + PostgreSQL BM25 FTS dengan:
1. Lapisan 1: Base Knowledge GLOBAL (00000000-0000-0000-0000-000000000000) terbaca read-only oleh semua tenant
2. Lapisan 2: TENANT_INTERNAL terisolasi ketat per tenant_id + required_permission (PBAC) + project_id (Strict Project Isolation)
3. BM25-First Graceful Degradation: chunk tetap dapat disimpan & dicari via tsvector walau embedding IS NULL
"""
from __future__ import annotations

import json
import logging
import uuid
from typing import Iterable, Optional

from sqlalchemy import text

from app.db.session import get_db_session

logger = logging.getLogger(__name__)

PLATFORM_GLOBAL_TENANT_STR = "00000000-0000-0000-0000-000000000000"


def _build_access_where_clause(
    *,
    tenant_id: uuid.UUID,
    is_platform_admin: bool,
    include_global_base: bool,
    allowed_scopes: Optional[list[str]],
    scope: str,
    category: str,
    user_permissions: Optional[Iterable[str]],
    all_projects_allowed: bool,
    allowed_project_ids: Optional[Iterable[str]],
    active_project_id: Optional[str],
    has_chunk_alias: bool,
) -> tuple[str, dict]:
    """
    Constructs server-authoritative SQL WHERE conditions enforcing:
    - Multi-Tenant isolation
    - Layer 1 GLOBAL Base Knowledge visibility for non-platform tenants
    - Intra-Tenant PBAC (d.required_permission)
    - Strict Project Isolation (d.project_id)
    """
    params: dict = {
        "tenant_id": str(tenant_id),
        "global_tenant_id": PLATFORM_GLOBAL_TENANT_STR,
    }
    conditions: list[str] = ["d.status = 'INDEXED'"]

    if is_platform_admin:
        if has_chunk_alias:
            conditions.append("c.tenant_id = :tenant_id")
        conditions.append("d.tenant_id = :tenant_id")
        if allowed_scopes:
            conditions.append("d.scope = ANY(:allowed_scopes)")
            params["allowed_scopes"] = list(allowed_scopes)
        elif scope and scope.upper() not in ("ALL", "GENERAL"):
            conditions.append("(d.scope = :scope OR d.category = :scope)")
            params["scope"] = scope.upper()
    else:
        # Non-platform tenant: NEVER allowed to see PLATFORM_INTERNAL
        perms_list = sorted(set(user_permissions or []))
        proj_list = sorted(set(str(p) for p in (allowed_project_ids or [])))
        params["user_permissions"] = perms_list
        params["all_projects_allowed"] = bool(all_projects_allowed)
        params["allowed_project_ids"] = proj_list

        tenant_branch_parts = [
            "d.tenant_id = :tenant_id",
            "d.scope = 'TENANT_INTERNAL'",
            "(d.required_permission IS NULL OR d.required_permission = ANY(:user_permissions))",
            "(d.project_id IS NULL OR :all_projects_allowed = TRUE OR CAST(d.project_id AS text) = ANY(:allowed_project_ids))",
        ]
        if has_chunk_alias:
            tenant_branch_parts.insert(0, "c.tenant_id = :tenant_id")

        if active_project_id:
            params["active_project_id"] = str(active_project_id)
            tenant_branch_parts.append(
                "(d.project_id IS NULL OR CAST(d.project_id AS text) = :active_project_id)"
            )

        tenant_branch = "(" + " AND ".join(tenant_branch_parts) + ")"

        if include_global_base:
            global_parts = [
                "d.tenant_id = :global_tenant_id",
                "d.scope = 'GLOBAL'",
            ]
            if has_chunk_alias:
                global_parts.insert(0, "c.tenant_id = :global_tenant_id")
            global_branch = "(" + " AND ".join(global_parts) + ")"
            conditions.append(f"({global_branch} OR {tenant_branch})")
        else:
            conditions.append(tenant_branch)

    if category and category.upper() != "ALL":
        conditions.append("d.category = :category")
        params["category"] = category.upper()

    return " AND ".join(conditions), params


class VectorStore:
    """
    Antarmuka untuk operasi pgvector & FTS dengan isolasi multi-tenant, PBAC, dan project_id.
    """

    async def similarity_search(
        self,
        query_embedding: list[float],
        tenant_id: uuid.UUID,
        scope: str = "ALL",
        category: str = "ALL",
        allowed_scopes: Optional[list[str]] = None,
        limit: int = 4,
        min_similarity: float = 0.25,
        *,
        is_platform_admin: bool = False,
        include_global_base: bool = True,
        user_permissions: Optional[Iterable[str]] = None,
        all_projects_allowed: bool = True,
        allowed_project_ids: Optional[Iterable[str]] = None,
        active_project_id: Optional[str] = None,
    ) -> list[dict]:
        where_sql, params = _build_access_where_clause(
            tenant_id=tenant_id,
            is_platform_admin=is_platform_admin,
            include_global_base=include_global_base,
            allowed_scopes=allowed_scopes,
            scope=scope,
            category=category,
            user_permissions=user_permissions,
            all_projects_allowed=all_projects_allowed,
            allowed_project_ids=allowed_project_ids,
            active_project_id=active_project_id,
            has_chunk_alias=True,
        )
        params.update({
            "query_vec": str(query_embedding),
            "min_similarity": min_similarity,
            "limit": limit,
        })

        sql = text(f"""
            SELECT
                CAST(c.id AS text)               AS chunk_id,
                CAST(c.document_id AS text)      AS document_id,
                d.title                          AS document_title,
                d.category                       AS category,
                d.scope                          AS scope,
                COALESCE(d.source_type, 'MANUAL') AS source_type,
                d.required_permission            AS required_permission,
                CAST(d.project_id AS text)       AS project_id,
                d.deep_link_url                  AS deep_link_url,
                c.chunk_index                    AS chunk_index,
                c.content                        AS content,
                c.metadata                       AS metadata,
                1 - (c.embedding <=> CAST(:query_vec AS vector)) AS similarity_score
            FROM ai_document_chunks c
            JOIN ai_documents d ON d.id = c.document_id
            WHERE {where_sql}
              AND c.embedding IS NOT NULL
              AND 1 - (c.embedding <=> CAST(:query_vec AS vector)) >= :min_similarity
            ORDER BY c.embedding <=> CAST(:query_vec AS vector)
            LIMIT :limit
        """)

        async with get_db_session() as session:
            result = await session.execute(sql, params)
            rows = result.mappings().fetchall()

        return [
            {
                "chunk_id": str(r["chunk_id"]),
                "document_id": str(r["document_id"]),
                "title": r["document_title"],
                "category": r["category"],
                "scope": r.get("scope", "GLOBAL"),
                "source_type": r.get("source_type", "MANUAL"),
                "required_permission": r.get("required_permission"),
                "project_id": r.get("project_id"),
                "deep_link_url": r.get("deep_link_url"),
                "chunk_index": r["chunk_index"],
                "content": r["content"],
                "similarity_score": float(r["similarity_score"]),
            }
            for r in rows
        ]

    async def store_chunk(
        self,
        document_id: uuid.UUID,
        tenant_id: uuid.UUID,
        chunk_index: int,
        content: str,
        token_count: int,
        embedding: Optional[list[float]],
        metadata: dict,
    ) -> uuid.UUID:
        """Simpan chunk teks (dengan atau tanpa vektor embedding untuk BM25-First fallback)."""
        if embedding is not None:
            sql = text("""
                INSERT INTO ai_document_chunks
                    (document_id, tenant_id, chunk_index, content, token_count, embedding, metadata)
                VALUES
                    (:document_id, :tenant_id, :chunk_index, :content, :token_count, CAST(:embedding AS vector), CAST(:metadata AS jsonb))
                RETURNING id
            """)
            params = {
                "document_id": str(document_id),
                "tenant_id": str(tenant_id),
                "chunk_index": chunk_index,
                "content": content,
                "token_count": token_count,
                "embedding": str(embedding),
                "metadata": json.dumps(metadata),
            }
        else:
            sql = text("""
                INSERT INTO ai_document_chunks
                    (document_id, tenant_id, chunk_index, content, token_count, embedding, metadata)
                VALUES
                    (:document_id, :tenant_id, :chunk_index, :content, :token_count, NULL, CAST(:metadata AS jsonb))
                RETURNING id
            """)
            params = {
                "document_id": str(document_id),
                "tenant_id": str(tenant_id),
                "chunk_index": chunk_index,
                "content": content,
                "token_count": token_count,
                "metadata": json.dumps(metadata),
            }

        async with get_db_session() as session:
            result = await session.execute(sql, params)
            row = result.fetchone()
        return uuid.UUID(str(row[0]))

    async def update_document_status(
        self,
        document_id: uuid.UUID,
        tenant_id: uuid.UUID,
        status: str,
        chunk_count: int = 0,
        error_message: Optional[str] = None,
        embedding_pending: bool = False,
    ) -> None:
        sql = text("""
            UPDATE ai_documents
            SET status = :status,
                chunk_count = :chunk_count,
                error_message = :error_message,
                embedding_pending = :embedding_pending,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = :document_id AND tenant_id = :tenant_id
        """)
        async with get_db_session() as session:
            await session.execute(
                sql,
                {
                    "status": status,
                    "chunk_count": chunk_count,
                    "error_message": error_message,
                    "embedding_pending": embedding_pending,
                    "document_id": str(document_id),
                    "tenant_id": str(tenant_id),
                },
            )

    async def fulltext_search(
        self,
        query: str,
        tenant_id: uuid.UUID,
        scope: str = "ALL",
        category: str = "ALL",
        allowed_scopes: Optional[list[str]] = None,
        limit: int = 8,
        *,
        is_platform_admin: bool = False,
        include_global_base: bool = True,
        user_permissions: Optional[Iterable[str]] = None,
        all_projects_allowed: bool = True,
        allowed_project_ids: Optional[Iterable[str]] = None,
        active_project_id: Optional[str] = None,
    ) -> list[dict]:
        """PostgreSQL Full-Text Search (tsvector / BM25) dengan isolasi tenant + PBAC + project_id."""
        safe_query = " ".join(
            w for w in query.split()
            if w.isalnum() or any(c in w for c in "-_./")
        )[:200] or "ftth"

        where_sql, params = _build_access_where_clause(
            tenant_id=tenant_id,
            is_platform_admin=is_platform_admin,
            include_global_base=include_global_base,
            allowed_scopes=allowed_scopes,
            scope=scope,
            category=category,
            user_permissions=user_permissions,
            all_projects_allowed=all_projects_allowed,
            allowed_project_ids=allowed_project_ids,
            active_project_id=active_project_id,
            has_chunk_alias=True,
        )
        params.update({"query": safe_query, "limit": limit})

        sql = text(f"""
            SELECT
                CAST(c.id AS text)                AS chunk_id,
                CAST(c.document_id AS text)       AS document_id,
                d.title                           AS document_title,
                d.category                        AS category,
                d.scope                           AS scope,
                COALESCE(d.source_type, 'MANUAL') AS source_type,
                d.required_permission             AS required_permission,
                CAST(d.project_id AS text)        AS project_id,
                d.deep_link_url                   AS deep_link_url,
                c.chunk_index                     AS chunk_index,
                c.content                         AS content,
                ts_rank_cd(
                    to_tsvector('simple', c.content),
                    plainto_tsquery('simple', :query)
                )                                 AS similarity_score
            FROM ai_document_chunks c
            JOIN ai_documents d ON d.id = c.document_id
            WHERE {where_sql}
              AND to_tsvector('simple', c.content) @@ plainto_tsquery('simple', :query)
            ORDER BY similarity_score DESC
            LIMIT :limit
        """)

        try:
            async with get_db_session() as session:
                result = await session.execute(sql, params)
                rows = result.mappings().fetchall()

            return [
                {
                    "chunk_id": str(r["chunk_id"]),
                    "document_id": str(r["document_id"]),
                    "title": r["document_title"],
                    "category": r["category"],
                    "scope": r.get("scope", "GLOBAL"),
                    "source_type": r.get("source_type", "MANUAL"),
                    "required_permission": r.get("required_permission"),
                    "project_id": r.get("project_id"),
                    "deep_link_url": r.get("deep_link_url"),
                    "chunk_index": r["chunk_index"],
                    "content": r["content"],
                    "similarity_score": float(r["similarity_score"] or 0.0),
                }
                for r in rows
            ]
        except Exception as e:
            logger.warning("fulltext_search on ai_document_chunks failed (%s); falling back to ai_documents.raw_content FTS", e)
            try:
                fb_where, fb_params = _build_access_where_clause(
                    tenant_id=tenant_id,
                    is_platform_admin=is_platform_admin,
                    include_global_base=include_global_base,
                    allowed_scopes=allowed_scopes,
                    scope=scope,
                    category=category,
                    user_permissions=user_permissions,
                    all_projects_allowed=all_projects_allowed,
                    allowed_project_ids=allowed_project_ids,
                    active_project_id=active_project_id,
                    has_chunk_alias=False,
                )
                fb_params.update({"query": safe_query, "limit": limit})
                fallback_sql = text(f"""
                    SELECT
                        CAST(d.id AS text)                AS chunk_id,
                        CAST(d.id AS text)                AS document_id,
                        d.title                           AS document_title,
                        d.category                        AS category,
                        d.scope                           AS scope,
                        COALESCE(d.source_type, 'MANUAL') AS source_type,
                        d.required_permission             AS required_permission,
                        CAST(d.project_id AS text)        AS project_id,
                        d.deep_link_url                   AS deep_link_url,
                        0                                 AS chunk_index,
                        LEFT(COALESCE(d.raw_content, ''), 2000) AS content,
                        ts_rank_cd(
                            to_tsvector('simple', COALESCE(d.title, '') || ' ' || COALESCE(d.raw_content, '')),
                            plainto_tsquery('simple', :query)
                        ) AS similarity_score
                    FROM ai_documents d
                    WHERE {fb_where}
                      AND to_tsvector('simple', COALESCE(d.title, '') || ' ' || COALESCE(d.raw_content, '')) @@ plainto_tsquery('simple', :query)
                    ORDER BY similarity_score DESC
                    LIMIT :limit
                """)
                async with get_db_session() as session:
                    fb_res = await session.execute(fallback_sql, fb_params)
                    fb_rows = fb_res.mappings().fetchall()
                return [
                    {
                        "chunk_id": str(r["chunk_id"]),
                        "document_id": str(r["document_id"]),
                        "title": r["document_title"],
                        "category": r["category"],
                        "scope": r.get("scope", "GLOBAL"),
                        "source_type": r.get("source_type", "MANUAL"),
                        "required_permission": r.get("required_permission"),
                        "project_id": r.get("project_id"),
                        "deep_link_url": r.get("deep_link_url"),
                        "chunk_index": 0,
                        "content": r["content"],
                        "similarity_score": float(r["similarity_score"] or 0.0),
                    }
                    for r in fb_rows
                ]
            except Exception as fb_err:
                logger.warning("fulltext_search fallback on ai_documents also failed: %s", fb_err)
                return []


vector_store = VectorStore()
