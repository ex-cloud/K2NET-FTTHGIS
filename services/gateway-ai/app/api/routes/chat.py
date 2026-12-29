"""
K2NET FTTH AI Gateway — Chat SSE Streaming Route
POST /api/v1/ai/chat/stream — Server-Sent Events real-time token streaming
Fitur: Redis Semantic Cache (< 10ms) + Hybrid Search RAG (pgvector + BM25 RRF) + Agent Thinking Events
"""
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from app.api.dependencies import (
    verify_gateway_and_tenant,
    require_tenant_permission,
    TenantContext,
)
from app.core.config import settings
from app.core.dlp_redactor import redact_sensitive_text
from app.core.quota_meter import (
    check_and_consume_daily_quota,
    default_daily_limit_for_tier,
)
from app.models.schemas import ChatStreamRequest, SopGenerateRequest, ChatFeedbackRequest
from app.services.llm_engine import LLMEngine
from app.services.live_tools import route_and_execute_live_tools
from app.services.rag_retriever import RAGRetriever
from app.services.semantic_cache import semantic_cache
from app.services.audit_client import audit_client
from app.services.tenant_indexer import get_or_create_tenant_knowledge_config
from sqlalchemy import text
import asyncio
import json
import logging
import time
import uuid

router = APIRouter(prefix="/api/v1/ai", tags=["AI Chat"])
logger = logging.getLogger(__name__)


@router.post("/chat/stream")
async def stream_chat_response(
    payload: ChatStreamRequest,
    ctx: TenantContext = Depends(verify_gateway_and_tenant),
):
    """
    SSE Streaming endpoint — mengalirkan token LLM kata-demi-kata ke browser.
    Pipeline:
      1. Redis Semantic Cache check (< 10ms jika cache HIT)
      2. Hybrid RAG Retrieval: pgvector Cosine + PostgreSQL BM25 FTS via RRF
      3. Agent Thinking Status Events (searching → retrieved → reasoning)
      4. LLM Token Streaming (Gemini / OpenAI / Local Ollama)
      5. Background: Store ke Semantic Cache + DB Session Log
    """
    start_time = time.time()

    # Enforce PBAC for tenant callers
    if not ctx.is_platform_admin:
        require_tenant_permission(ctx, "ai.copilot.use")

    # Resolve active project from explicit project_id OR @project mention
    active_project_id = payload.project_id
    if not active_project_id and payload.mentioned_resources:
        for mr in payload.mentioned_resources:
            if mr.type == "project" and mr.id:
                active_project_id = mr.id
                break
            if mr.project_id:
                active_project_id = mr.project_id
                break

    if active_project_id and not ctx.can_access_project(active_project_id):
        raise HTTPException(
            status_code=403,
            detail="Forbidden: Anda tidak memiliki akses ke proyek ini (Strict Project Isolation).",
        )

    # Load tenant knowledge config & check Daily AI Query Quota (ADR-0045)
    tenant_cfg: dict = {}
    if not ctx.is_platform_admin:
        try:
            tenant_cfg = await get_or_create_tenant_knowledge_config(ctx.tenant_id)
        except Exception as cfg_err:
            logger.debug("Fallback default tenant AI config: %s", cfg_err)

    daily_limit = int(tenant_cfg.get("daily_query_limit") or default_daily_limit_for_tier(ctx.plan_tier))
    quota_allowed, quota_info = await check_and_consume_daily_quota(
        ctx.tenant_id,
        daily_limit,
        is_platform_admin=ctx.is_platform_admin,
    )
    if not quota_allowed:
        raise HTTPException(
            status_code=429,
            detail=(
                f"Kuota pertanyaan AI harian tenant telah tercapai "
                f"({quota_info['used_today']}/{quota_info['daily_limit']} hari ini). "
                "Kuota akan direset otomatis pukul 00:00 UTC atau tingkatkan paket di Marketplace."
            ),
        )

    # Extract slash command from message prefix if not sent explicitly
    effective_slash = (payload.slash_command or "").strip().lower().lstrip("/") or None
    raw_user_message = payload.message.strip()
    if not effective_slash and raw_user_message.startswith("/"):
        first_tok = raw_user_message.split(None, 1)[0].lstrip("/").lower()
        if first_tok in ("outage", "odp-full", "odp", "tickets", "ticket", "billing", "sop", "briefing"):
            effective_slash = first_tok

    # DLP / PII & Secret Redaction on outbound prompt & ephemeral attachments
    enable_dlp = bool(tenant_cfg.get("enable_dlp_redaction", True))
    sanitized_message, msg_redactions = redact_sensitive_text(raw_user_message) if enable_dlp else (raw_user_message, 0)
    total_dlp_redactions = msg_redactions

    attachment_blocks: list[str] = []
    for att in payload.ephemeral_attachments:
        att_text, att_red = redact_sensitive_text(att.extracted_text) if enable_dlp else (att.extracted_text, 0)
        total_dlp_redactions += att_red
        attachment_blocks.append(f"[EPHEMERAL ATTACHMENT: {att.file_name}]\n{att_text[:8000]}")

    # Log audit event (fire-and-forget)
    audit_client.log(
        tenant_id=ctx.tenant_id,
        actor_id=ctx.actor_id,
        action="AI_CHAT_QUERY",
        resource_type="AI_ASSISTANT",
        resource_id=str(payload.session_id) if payload.session_id else None,
        log_group="OPERATIONS",
        metadata={
            "scope": payload.scope,
            "project_id": active_project_id,
            "slash_command": effective_slash,
            "attachments_count": len(attachment_blocks),
            "dlp_redactions": total_dlp_redactions,
            "model": payload.model or "default",
        },
    )

    # Tentukan model override jika ada
    provider = None
    model_override = payload.model or None
    if model_override:
        m_lower = model_override.lower()
        if "gemini" in m_lower:
            provider = "gemini"
        elif "llama" in m_lower or "deepseek" in m_lower or "ollama" in m_lower or "qwen" in m_lower:
            provider = "ollama"
        elif "gpt" in m_lower or "openai" in m_lower or "o1" in m_lower or "o3" in m_lower:
            provider = "openai"
        else:
            provider = "ollama"

    async def event_generator():
        total_tokens = 0
        accumulated_content = ""
        query_embedding = None

        try:
            # ── 0. Emit Live Agent Trace: Scope & DLP Verification ─────────────
            scope_detail = (
                "Platform Admin Scope"
                if ctx.is_platform_admin
                else f"Tenant '{ctx.tenant_slug or str(ctx.tenant_id)[:8]}' · Role {ctx.actor_role or 'member'}"
                + (f" · Project {active_project_id[:8]}" if active_project_id else "")
                + (" · Strict Project Isolation" if ctx.strict_project_isolation else "")
            )
            yield f"data: {json.dumps({'type': 'trace', 'step': 'scope', 'status': 'done', 'label': 'Verified PBAC & Tenant Isolation', 'detail': scope_detail})}\n\n"
            yield f"data: {json.dumps({'type': 'trace', 'step': 'dlp', 'status': 'done', 'label': 'DLP Secret & PII Guardrail', 'detail': f'{total_dlp_redactions} sensitive token(s) redacted' if total_dlp_redactions else 'Clean — 0 secrets exposed'})}\n\n"
            yield f"data: {json.dumps({'type': 'quota', 'quota': quota_info})}\n\n"

            # ── 1. Lapisan 3: Whitelisted Live Read-Only Tools (non-platform or tenant scope) ──
            live_tool_results: list[dict] = []
            safe_actions: list[dict] = []
            follow_ups: list[str] = []
            enable_live_tools = ctx.is_platform_admin or bool(tenant_cfg.get("enable_live_tools", True))

            if not ctx.is_platform_admin and enable_live_tools:
                yield f"data: {json.dumps({'type': 'status', 'stage': 'tool_lookup', 'message': 'Memeriksa data operasional real-time (Live Tools)...'})}\n\n"
                live_tool_results, safe_actions, follow_ups = await route_and_execute_live_tools(
                    ctx,
                    sanitized_message,
                    active_project_id=active_project_id,
                    slash_command=effective_slash,
                    mentioned_resources=[m.model_dump() for m in payload.mentioned_resources],
                )
                if live_tool_results:
                    ok_tools = [t["tool"] for t in live_tool_results if t.get("status") == "OK"]
                    blocked_tools = [t["tool"] for t in live_tool_results if t.get("status") == "FORBIDDEN_BY_PBAC"]
                    tool_detail = (
                        f"Executed: {', '.join(ok_tools)}" if ok_tools else ""
                    ) + (f" | Blocked by PBAC: {', '.join(blocked_tools)}" if blocked_tools else "")
                    yield f"data: {json.dumps({'type': 'trace', 'step': 'live_tools', 'status': 'done', 'label': 'Executed Read-Only Live DB Tools', 'detail': tool_detail.strip(' |')})}\n\n"

            # ── 2. Status: Generating embedding untuk cache check & RAG ────────
            yield f"data: {json.dumps({'type': 'status', 'stage': 'searching', 'message': 'Memindai 3-Layer Knowledge Base & Redis cache...'})}\n\n"

            engine = LLMEngine(provider=provider, model=model_override)
            try:
                query_embedding = await engine.generate_embedding(sanitized_message)
            except Exception as emb_err:
                logger.warning(f"Embedding generation failed (BM25-First fallback active): {emb_err}")

            # ── 3. Cek Redis Semantic Cache (dikunci per tenant + pbac_fingerprint + project_id) ──
            # Bypass cache jika ada Live Tools, ephemeral attachments, atau slash command real-time!
            bypass_cache = bool(live_tool_results) or bool(attachment_blocks) or bool(effective_slash and effective_slash != "sop")
            effective_user_scope = "PLATFORM_INTERNAL" if ctx.is_platform_admin else "TENANT"
            effective_access_tier = payload.access_tier if ctx.is_platform_admin else "PBAC_ENFORCED"
            allowed_doc_scopes = None if ctx.is_platform_admin else ["GLOBAL", "TENANT_INTERNAL"]
            cache_scope_key = (
                f"{effective_user_scope}:{ctx.pbac_fingerprint}:"
                f"{active_project_id or 'all'}:{(payload.scope or 'GENERAL').upper()}"
            )

            if query_embedding and not bypass_cache:
                cached = await semantic_cache.get_cached_answer(
                    query_embedding=query_embedding,
                    tenant_id=str(ctx.tenant_id),
                    scope_key=cache_scope_key,
                    threshold=0.96,
                )
                if cached:
                    cached_content = cached["content"]
                    cached_sources = cached.get("sources", [])
                    similarity_pct = round(cached["similarity"] * 100, 1)
                    cache_age_s = int(time.time() - cached.get("cached_at", time.time()))

                    yield f"data: {json.dumps({'type': 'trace', 'step': 'cache', 'status': 'done', 'label': 'PBAC-Scoped Semantic Cache HIT', 'detail': f'Similarity {similarity_pct}% · Age {cache_age_s}s'})}\n\n"
                    if cached_sources:
                        yield f"data: {json.dumps({'type': 'sources', 'sources': cached_sources, 'stage': 'cache_hit', 'message': f'Cache HIT ⚡ (similarity={similarity_pct}%)'})}\n\n"
                    yield f"data: {json.dumps({'type': 'status', 'stage': 'cached', 'message': f'Jawaban ditemukan di Redis Cache ⚡ (kesamaan={similarity_pct}%, usia={cache_age_s}s)'})}\n\n"

                    words = cached_content.split(" ")
                    for i, word in enumerate(words):
                        token = word + (" " if i < len(words) - 1 else "")
                        yield f"data: {json.dumps({'type': 'token', 'content': token, 'cached': True})}\n\n"
                        accumulated_content += token
                        if i % 8 == 0:
                            await asyncio.sleep(0.003)

                    latency_ms = int((time.time() - start_time) * 1000)
                    yield f"data: {json.dumps({'type': 'usage', 'tokens': cached.get('tokens', 0), 'latency_ms': latency_ms, 'cache_hit': True})}\n\n"
                    yield f"data: {json.dumps({'type': 'done'})}\n\n"
                    return

            # ── 4. Hybrid RAG Retrieval (Lapisan 1 GLOBAL + Lapisan 2 TENANT PBAC/Project) ─
            retriever = RAGRetriever(
                tenant_id=ctx.tenant_id,
                provider=provider,
                is_platform_admin=ctx.is_platform_admin,
                user_permissions=ctx.permissions,
                all_projects_allowed=ctx.all_projects_allowed,
                allowed_project_ids=ctx.allowed_project_ids,
                active_project_id=active_project_id,
                include_global_base=not ctx.is_platform_admin,
            )

            mention_boost = " ".join(m.label for m in payload.mentioned_resources)
            rag_query = f"{sanitized_message} {mention_boost}".strip()

            if query_embedding:
                contexts, sources, query_embedding = await retriever.retrieve_context_with_embedding(
                    query=rag_query,
                    query_embedding=query_embedding,
                    limit=settings.RAG_RETRIEVAL_LIMIT,
                    scope=payload.scope,
                    allowed_scopes=allowed_doc_scopes,
                    min_similarity=settings.RAG_MIN_SIMILARITY,
                )
            else:
                contexts, sources = await retriever.retrieve_context(
                    query=rag_query,
                    limit=settings.RAG_RETRIEVAL_LIMIT,
                    scope=payload.scope,
                    allowed_scopes=allowed_doc_scopes,
                    min_similarity=settings.RAG_MIN_SIMILARITY,
                    skip_embedding=True,
                )

            # Merge Live Tool contexts & citations + Ephemeral Attachments
            for lt in live_tool_results:
                if lt.get("status") == "OK":
                    contexts.insert(0, f"[LIVE DATABASE TELEMETRY — {lt['title']}]\n{lt['summary_text']}")
                    sources.insert(0, {
                        "document_id": f"live-tool:{lt['tool']}",
                        "title": lt["title"],
                        "category": "LIVE_TELEMETRY",
                        "scope": "TENANT_INTERNAL",
                        "source_type": "LIVE_TOOL",
                        "deep_link_url": lt.get("deep_link_url"),
                        "chunk_index": 0,
                        "similarity_score": 1.0,
                        "content_preview": lt["summary_text"][:140],
                        "search_method": "live_tool",
                    })
                elif lt.get("status") == "FORBIDDEN_BY_PBAC":
                    contexts.insert(
                        0,
                        f"[PBAC ACCESS NOTICE] Pengguna ini tidak memiliki izin '{lt.get('required_permission')}' "
                        f"untuk mengakses data {lt['tool']}. Tolak permintaan data sensitif tersebut dengan sopan tanpa mengarang angka.",
                    )

            if attachment_blocks:
                contexts = attachment_blocks + contexts

            # Deduplicate citation badges by (source_type, document_id/title) so the same SOP isn't shown 4x
            deduped_sources: list[dict] = []
            seen_source_keys: set[tuple[str, str]] = set()
            for src in sources:
                s_type = str(src.get("source_type") or "KB")
                s_key = str(src.get("document_id") or src.get("title") or "")
                if (s_type, s_key) in seen_source_keys:
                    continue
                seen_source_keys.add((s_type, s_key))
                deduped_sources.append(src)
            sources = deduped_sources

            # ── 5. Kirim trace, sources, actions & follow-ups ──────────────────
            if sources:
                methods = {s.get("search_method", "vector") for s in sources}
                method_label = "Live + Hybrid RRF" if "live_tool" in methods else ("Hybrid RRF" if "hybrid" in methods else ("BM25" if "keyword" in methods else "pgvector"))
                yield f"data: {json.dumps({'type': 'trace', 'step': 'rag', 'status': 'done', 'label': f'Retrieved {len(sources)} Grounded Source(s)', 'detail': f'Engine: {method_label}'})}\n\n"
                yield f"data: {json.dumps({'type': 'sources', 'sources': sources, 'stage': 'retrieved', 'message': f'Ditemukan {len(sources)} referensi terverifikasi [{method_label}]'})}\n\n"
            else:
                yield f"data: {json.dumps({'type': 'trace', 'step': 'rag', 'status': 'done', 'label': 'Knowledge Grounding', 'detail': 'No local chunks matched; using FTTH domain reasoning'})}\n\n"
                yield f"data: {json.dumps({'type': 'sources', 'sources': [], 'stage': 'general', 'message': 'Menggunakan penalaran teknis FTTH'})}\n\n"

            # ── 5.5. Injeksi Guardrail Keamanan & Isolasi Scope (Server-Authoritative) ──
            from app.services.llm_engine import KTFTH_SYSTEM_PROMPT
            active_system_prompt = (
                payload.system_prompt
                if (ctx.is_platform_admin and payload.system_prompt)
                else KTFTH_SYSTEM_PROMPT
            )
            if effective_user_scope == "TENANT":
                active_system_prompt += (
                    "\n\n[ATURAN ISOLASI TENANT, PBAC & ANTI-HALUSINASI]\n"
                    "Anda adalah K2 Agent untuk Partner Tenant ISP. Anda DILARANG KERAS mengungkapkan informasi infrastruktur internal server platform K2NET "
                    "(seperti topologi Docker container, konfigurasi Kong API Gateway, MinIO S3 credentials, port internal 5001-5016, direktori server /opt/project5, atau root credentials) "
                    "maupun data milik tenant lain.\n"
                    "- Jika konteks mengandung [LIVE DATABASE TELEMETRY], gunakan angka eksak tersebut dan JANGAN mengarang angka sendiri.\n"
                    "- Jika konteks mengandung [PBAC ACCESS NOTICE], jelaskan dengan sopan bahwa role pengguna saat ini belum memiliki izin tersebut.\n"
                    "- FORMAT JAWABAN: Gunakan Markdown rapi (tabel GFM dengan garis pemisah standar `| Col | Col |`) dan tuliskan rumus teknis dengan notasi Unicode/teks biasa yang mudah dibaca (contoh: `Total Loss (dB) = α_fiber × L + N_splice × 0.05 dB`). DILARANG menulis sintaks LaTeX mentah (`$...$`, `$$...$$`, `\\text{}`, `\\mathbf{}`)."
                )
                if payload.page_context:
                    active_system_prompt += f"\n- Pengguna sedang berada di halaman aplikasi: {payload.page_context}."
                if payload.mentioned_resources:
                    m_str = ", ".join(f"@{m.type}:{m.label}" for m in payload.mentioned_resources)
                    active_system_prompt += f"\n- Pengguna secara spesifik menandai resource berikut: {m_str}."

            # ── 6. Stream token dari LLM ───────────────────────────────────────
            yield f"data: {json.dumps({'type': 'trace', 'step': 'synthesize', 'status': 'running', 'label': 'Synthesizing Answer', 'detail': model_override or settings.GEMINI_CHAT_MODEL})}\n\n"
            async for token in engine.stream_chat(
                user_message=sanitized_message,
                history=[msg.model_dump() for msg in payload.history],
                contexts=contexts,
                system_prompt=active_system_prompt if active_system_prompt else None,
            ):
                accumulated_content += token
                total_tokens += len(token.split())
                yield f"data: {json.dumps({'type': 'token', 'content': token})}\n\n"

            yield f"data: {json.dumps({'type': 'trace', 'step': 'synthesize', 'status': 'done', 'label': 'Response Synthesized', 'detail': f'{total_tokens} words streamed'})}\n\n"

            if safe_actions:
                yield f"data: {json.dumps({'type': 'actions', 'actions': safe_actions})}\n\n"
            if follow_ups:
                yield f"data: {json.dumps({'type': 'follow_ups', 'suggestions': follow_ups})}\n\n"

            # ── 7. Kirim usage metrics ─────────────────────────────────────────
            latency_ms = int((time.time() - start_time) * 1000)
            yield f"data: {json.dumps({'type': 'usage', 'tokens': total_tokens, 'latency_ms': latency_ms, 'cache_hit': False})}\n\n"

            # ── 8. Background: Simpan ke Redis Semantic Cache (hanya jika tidak bypass) + DB session log ──
            if accumulated_content and query_embedding and not bypass_cache:
                asyncio.create_task(semantic_cache.store_answer(
                    query=sanitized_message,
                    query_embedding=query_embedding,
                    response=accumulated_content,
                    sources=sources,
                    tenant_id=str(ctx.tenant_id),
                    scope_key=cache_scope_key,
                    tokens=total_tokens,
                ))

            await _save_messages(
                session_id=payload.session_id or str(uuid.uuid4()),
                tenant_id=ctx.tenant_id,
                actor_id=ctx.actor_id,
                user_message=sanitized_message,
                assistant_message=accumulated_content,
                sources=sources,
                tokens_used=total_tokens,
                latency_ms=latency_ms,
                model_used=payload.model or settings.GEMINI_CHAT_MODEL,
                scope=payload.scope or "GENERAL",
            )

        except Exception as e:
            logger.error(f"SSE stream error for tenant={ctx.tenant_id}: {e}")
            yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"
        finally:
            yield f"data: {json.dumps({'type': 'done'})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


async def _save_messages(
    session_id,
    tenant_id,
    user_message: str,
    assistant_message: str,
    sources: list,
    tokens_used: int,
    latency_ms: int,
    model_used: str = "gemini-2.5-flash",
    scope: str = "GENERAL",
    actor_id: str | None = None,
) -> None:
    """Simpan pasangan pesan user + assistant dan log ke analitik secara async."""
    from app.db.session import get_db_session
    import uuid as _uuid

    try:
        try:
            target_sid = _uuid.UUID(str(session_id))
        except Exception:
            target_sid = _uuid.uuid5(_uuid.NAMESPACE_DNS, str(session_id))

        try:
            target_uid = _uuid.UUID(str(actor_id)) if actor_id else _uuid.UUID("00000000-0000-0000-0000-000000000000")
        except Exception:
            target_uid = _uuid.uuid5(_uuid.NAMESPACE_DNS, str(actor_id))

        # Deteksi kategori query otomatis untuk trending analytics
        cat = scope if scope and scope != "GENERAL" else "GENERAL"
        msg_lower = user_message.lower()
        if "olt" in msg_lower or "gpon" in msg_lower or "zte" in msg_lower or "huawei" in msg_lower or "redaman" in msg_lower or "los" in msg_lower:
            cat = "OLT_TROUBLESHOOTING"
        elif "gis" in msg_lower or "odp" in msg_lower or "odc" in msg_lower or "postgis" in msg_lower or "kabel" in msg_lower or "splicing" in msg_lower:
            cat = "GIS_SPATIAL"
        elif "backup" in msg_lower or "restore" in msg_lower or "minio" in msg_lower or "nextcloud" in msg_lower or "disaster" in msg_lower:
            cat = "BACKUP_RECOVERY"
        elif "rbac" in msg_lower or "keycloak" in msg_lower or "role" in msg_lower or "tenant" in msg_lower:
            cat = "RBAC_SECURITY"
        elif "microservice" in msg_lower or "gateway" in msg_lower or "docker" in msg_lower or "kong" in msg_lower or "traefik" in msg_lower or "devops" in msg_lower:
            cat = "DEVOPS_INFRA"

        import json as _json
        async with get_db_session() as session:
            # Pastikan parent session ada dan milik (tenant_id, user_id) yang sah (Anti-IDOR Session Hijack)
            existing_s = (await session.execute(
                text("SELECT tenant_id, user_id FROM ai_chat_sessions WHERE id = :sid LIMIT 1"),
                {"sid": str(target_sid)},
            )).mappings().fetchone()
            if existing_s and (str(existing_s["tenant_id"]) != str(tenant_id) or str(existing_s["user_id"]) != str(target_uid)):
                logger.warning("Blocked cross-tenant/cross-user session write attempt sid=%s", target_sid)
                return

            await session.execute(
                text("""
                    INSERT INTO ai_chat_sessions (id, tenant_id, user_id, title, created_at, updated_at)
                    VALUES (:sid, :tid, :uid, :title, NOW(), NOW())
                    ON CONFLICT (id) DO UPDATE SET updated_at = NOW()
                    WHERE ai_chat_sessions.tenant_id = :tid AND ai_chat_sessions.user_id = :uid
                """),
                {
                    "sid": str(target_sid),
                    "tid": str(tenant_id),
                    "uid": str(target_uid),
                    "title": user_message[:50],
                }
            )

            await session.execute(
                text("""
                    INSERT INTO ai_chat_messages
                        (id, session_id, tenant_id, role, content, sources, tokens_used, latency_ms)
                    VALUES
                        (:id1, :session_id, :tenant_id, 'user',      :user_msg,   CAST('[]' AS jsonb),     0,       0),
                        (:id2, :session_id, :tenant_id, 'assistant', :assist_msg, CAST(:sources AS jsonb), :tokens, :latency)
                """),
                {
                    "id1": str(_uuid.uuid4()),
                    "id2": str(_uuid.uuid4()),
                    "session_id": str(target_sid),
                    "tenant_id": str(tenant_id),
                    "user_msg": user_message,
                    "assist_msg": assistant_message,
                    "sources": _json.dumps(sources),
                    "tokens": tokens_used,
                    "latency": latency_ms,
                },
            )

            # Log to ai_query_analytics for Trending Topics aggregation
            normalized = user_message.strip()[:100]
            analytics_sql = text("""
                INSERT INTO ai_query_analytics 
                    (id, tenant_id, query_text, normalized_topic, category_detected, model_used, response_time_ms, created_at)
                VALUES 
                    (:aid, :tenant_id, :query, :topic, :cat, :model, :resp_time, NOW())
            """)
            await session.execute(
                analytics_sql,
                {
                    "aid": str(_uuid.uuid4()),
                    "tenant_id": str(tenant_id) if tenant_id else None,
                    "query": user_message,
                    "topic": normalized,
                    "cat": cat,
                    "model": model_used,
                    "resp_time": latency_ms,
                }
            )
    except Exception as e:
        logger.warning(f"Failed to save chat messages or analytics to DB (non-critical): {e}")


# ─── Domain Knowledge Context Guidelines ───────────────────────────────────────
CATEGORY_DOMAIN_CONTEXTS: dict[str, str] = {
    "GIS_MANUAL": (
        "STANDAR BAKU PEMETAAN FTTH & GIS (K2NET):\n"
        "- Konvensi Penamaan Aset (Naming Convention):\n"
        "  * OLT: OLT-<KODE_KOTA>-<SITE_NOC>-<NO_RACK> (Contoh: OLT-JKT-SBY01-01)\n"
        "  * ODC / FDT: ODC-<KAPASITAS_CORE>-<AREA_KODE>-<NO_URUT> (Contoh: ODC-144-KLG-001)\n"
        "  * ODP: ODP-<TIPE_SPLITTER>-<PARENT_ODC>-<NO_ODP> (Contoh: ODP-SOLID-KLG01-08)\n"
        "  * Joint Closure (FJC): FJC-<CORE>-<RUTE>-<NO_CLOSURE> (Contoh: FJC-24-RUT01-002)\n"
        "  * Drop Cable: DC-<PARENT_ODP>-<PORT_NO>-<ID_PELANGGAN>\n"
        "  * Tiang / Pole: POL-<PROVIDER>-<AREA>-<NO_TIANG>\n"
        "- Geospasial: Proyeksi EPSG:4326 (WGS84 Lat/Long), toleransi deviasi GPS < 3 meter.\n"
        "- Evidence & QA: Foto open-box splitter, closed-box, tagging label QR fisik, dan tracing jalur kabel optik."
    ),
    "TROUBLESHOOTING": (
        "STANDAR OPTIK & TROUBLESHOOTING GPON (ITU-T G.984):\n"
        "- Link Budget GPON:\n"
        "  * Transmit Power OLT (Class B+/C+): +1.5 dBm s/d +7.0 dBm\n"
        "  * Receiver Sensitivity ONT: -8.0 dBm s/d -28.0 dBm\n"
        "  * Redaman Ideal Operasional (Drop to ONT): -15.0 dBm s/d -22.0 dBm\n"
        "  * Batas Kritis / Redaman Drop: Maksimal -27.0 dBm (Redaman > -27 dBm = Wajib Perbaikan)\n"
        "  * Standar Redaman Splitter: 1:2 (~3.5 dB), 1:4 (~7.2 dB), 1:8 (~10.5 dB), 1:16 (~13.8 dB), 1:32 (~17.0 dB), 1:64 (~20.5 dB)\n"
        "  * Redaman Fusion Splicing: Maksimal 0.05 dB per titik sambung.\n"
        "- Alarm Kritis: LOS (Loss of Signal), Dying Gasp (Power Outage ONT), High Optical Power, Rogues ONT."
    ),
    "NETWORK_CONFIG": (
        "STANDAR KONFIGURASI PERANGKAT JARINGAN FTTH:\n"
        "- Vendor OLT: ZTE C300/C320/C600, Huawei MA5608T/MA5800, FiberHome AN5516.\n"
        "- Profiling: VLAN Management, VLAN Internet (PPPoE/IPoE), VLAN IPTV/VoIP, T-CONT & GEM Port, DBA profile, Traffic Table QoS, dan CLI ONT provisioning."
    ),
    "INFRASTRUCTURE": (
        "STANDAR INFRASTRUKTUR & DEVOPS PLATFORM K2NET:\n"
        "- Stack: Docker Compose, Traefik v3 Proxy, Kong API Gateway (DB-less), PostgreSQL 17 + PostGIS + pgvector, MinIO S3, Keycloak 26 IAM, Redis Cache, Go Gateways, Spring Boot.\n"
        "- Backup 3-Layer: Local Storage (/opt/project5/backups), MinIO S3, Offsite Nextcloud WebDAV."
    ),
    "PLANS": (
        "STANDAR PERENCANAAN JARINGAN & ROADMAP:\n"
        "- Feasibility Study, Bill of Quantity (BOQ), penentuan Homepass, rasio utilisasi port ODP, core allocation feeder & distribution, mitigasi perizinan jalur publik."
    ),
    "GENERAL": (
        "STANDAR OPERASIONAL UMUM & TIKET:\n"
        "- Manajemen Tiket Gangguan, SLA Penanganan (Critical < 2 Jam, Major < 4 Jam, Minor < 24 Jam), tata tertib teknisi, administrasi Berita Acara Serah Terima (BAST)."
    ),
}

SCOPE_DOMAIN_CONTEXTS: dict[str, str] = {
    "PLATFORM_INTERNAL": "OTORITAS: Platform Super Admin (Arsitektur platform internal K2NET, orkestrasi server, multi-tenant isolation, database PostGIS, Kong & Keycloak IAM).",
    "TENANT_INTERNAL": "OTORITAS: Mitra ISP / Tenant Internal (Operasional teknis NOC & Teknisi Lapangan ISP: konfigurasi OLT, penataan ODC/ODP, redaman drop, splicing fiber, survey lapangan).",
    "GLOBAL": "OTORITAS: Publik / Global (Panduan operasional umum, tata cara penggunaan sistem GIS, pelaporan tiket gangguan).",
}


# ─── Dedicated SOP Generator Route (RAG + Synthesis) ───────────────────────────
@router.post("/generate-sop/stream")
async def stream_sop_generation(
    payload: SopGenerateRequest,
    ctx: TenantContext = Depends(verify_gateway_and_tenant),
):
    """
    Dedicated SOP Generator Streaming Endpoint:
    1. Melakukan RAG Retrieval dari Knowledge Base server (pgvector + BM25 FTS).
    2. Menggabungkan konteks internal K2NET dengan standar telekomunikasi FTTH internasional (ITU-T G.984/G.987, TIA/EIA-598-C).
    3. Menghilangkan redundansi dan melengkapi kekurangan data teknis.
    4. Mengalirkan draf dokumen Markdown terstruktur 7 bab via SSE real-time.
    """
    start_time = time.time()

    audit_client.log(
        tenant_id=ctx.tenant_id,
        actor_id=ctx.actor_id,
        action="AI_SOP_GENERATE",
        resource_type="AI_KNOWLEDGE_BASE",
        resource_id=payload.title,
        log_group="OPERATIONS",
        metadata={"category": payload.category, "scope": payload.scope},
    )

    provider = None
    model_override = payload.model or None
    if model_override:
        m_lower = model_override.lower()
        if "gemini" in m_lower:
            provider = "gemini"
        elif "gpt" in m_lower or "openai" in m_lower:
            provider = "openai"
        elif "deepseek" in m_lower:
            provider = "deepseek"
        else:
            provider = "ollama"

    async def sop_event_generator():
        total_tokens = 0
        try:
            # ── 1. Status: Memindai Knowledge Base Internal Server K2NET ─────────
            yield f"data: {json.dumps({'type': 'status', 'stage': 'searching', 'message': f'Memindai Knowledge Base server untuk topik: {payload.title}...' })}\n\n"

            # ── 2. Hybrid RAG Retrieval dari database pgvector + BM25 ───────────
            retriever = RAGRetriever(tenant_id=ctx.tenant_id, provider=provider)
            search_query = f"{payload.title} {payload.category} {payload.scope} FTTH GIS K2NET standard operational procedure"
            
            contexts, sources = await retriever.retrieve_context(
                query=search_query,
                limit=6,
                scope=payload.scope if payload.scope != "GLOBAL" else "GENERAL",
                category=payload.category if payload.category != "GENERAL" else "ALL",
            )

            if sources:
                yield f"data: {json.dumps({'type': 'sources', 'sources': sources, 'stage': 'retrieved', 'message': f'Ditemukan {len(sources)} dokumen referensi internal server K2NET' })}\n\n"
            else:
                yield f"data: {json.dumps({'type': 'sources', 'sources': [], 'stage': 'synthesizing', 'message': 'Menghubungkan standar telekomunikasi FTTH internasional...' })}\n\n"

            # ── 3. Susun Konteks Domain & Instruksi Sintesis ─────────────────────
            category_guide = CATEGORY_DOMAIN_CONTEXTS.get(
                payload.category,
                CATEGORY_DOMAIN_CONTEXTS["GENERAL"]
            )
            scope_guide = SCOPE_DOMAIN_CONTEXTS.get(
                payload.scope,
                SCOPE_DOMAIN_CONTEXTS["GLOBAL"]
            )

            system_instruction = (
                "Kamu adalah Senior FTTH Network Architect, GIS Specialist & Chief Technical Documentation Officer K2NET.\n"
                "Tugasmu adalah menghasilkan dokumen SOP (Standard Operating Procedure) resmi yang sangat mendalam, akurat, dan komprehensif untuk ekosistem FTTH GIS K2NET.\n\n"
                "PRINSIP SINTESIS PENGETAHUAN:\n"
                "1. Gabungkan informasi dari Knowledge Base internal server K2NET (jika ada) dengan standar telekomunikasi FTTH internasional (ITU-T G.984 GPON, ITU-T G.987 XGS-PON, IEEE 802.3ah, TIA/EIA-598-C).\n"
                "2. Lengkapi setiap bagian yang belum ada di server dengan best practice industri telekomunikasi riil sehingga dokumen menjadi utuh, solutif, dan siap pakai.\n"
                "3. Jangan membuat data duplikat yang bertentangan dengan standar baku FTTH.\n"
                "4. JANGAN gunakan placeholder generik seperti '[isi di sini]', '...', atau kalimat mengambang. Berikan data teknis, format kode penamaan aset nyata, nilai angka threshold dBm riil, perintah CLI/sintaks konfigurasi nyata, dan alur langkah kerja konkret.\n"
                "5. DILARANG KERAS menyapa atau berbasa-basi di awal (seperti 'Berikut adalah draf...') dan dilarang menulis penutup obrolan.\n"
                "6. Mulai baris PERTAMA langsung dengan: '# " + payload.title + "'.\n"
                "7. Selesaikan seluruh 7 seksi secara lengkap dan tuntas tanpa terpotong."
            )

            generation_prompt = f"""Hasilkan dokumen SOP teknis resmi yang mendalam dan tuntas untuk:

- **Judul Dokumen**: {payload.title}
- **Kategori Bidang**: {payload.category}
- **Otoritas & Ruang Lingkup**: {payload.scope}

{category_guide}

{scope_guide}

---

SUSUNAN STRUKTUR DOKUMEN WAJIB (Seluruh 7 Seksi Harus Diisi Substansi Teknis Nyata):

# {payload.title}

## 1. Tujuan & Ringkasan Eksekutif
Jelaskan tujuan operasional dokumen ini dibuat, target SLA, dan jaminan mutu teknis yang ingin dicapai bagi jaringan K2NET.

## 2. Ruang Lingkup & Otoritas Akses
- Cakupan wilayah dan infrastruktur yang terdampak.
- Matriks peran & tanggung jawab pelaksana ({payload.scope}): RACI (Responsible, Accountable, Consulted, Informed).

## 3. Prasyarat & Alat Kerja Lapangan (Prerequisites)
- Peralatan Hardware / Instrumen Ukur Lapangan (sertakan tipe spesifik seperti OPM, OTDR, Fusion Splicer, VFL).
- Perangkat Lunak / Platform GIS / Akses Kredensial CLI perangkat.
- Standar K3 (Keselamatan dan Kesehatan Kerja) teknisi lapangan & APD wajib.

## 4. Prosedur Kerja Langkah demi Langkah
1. **Tahap 1 — Persiapan & Pra-Verifikasi**: Cek izin kerja, review topologi spasial pada GIS K2NET, dan kalibrasi alat.
2. **Tahap 2 — Eksekusi Teknis Lapangan / Konfigurasi**:
   - Jelaskan langkah teknis mendalam dan terperinci.
   - Sertakan format konvensi penamaan aset / format penomoran / sintaks konfigurasi perangkat yang relevan dengan judul.
   - Prosedur penarikan, penyambungan (splicing), labeling fisik QR code, dan tagging atribut spasial.
3. **Tahap 3 — Pengujian & Validasi Mutu (Quality Assurance)**: Prosedur pengetesan link optik / validasi konektivitas.

## 5. Batas Parameter Teknis & Threshold Kritis
Buat tabel parameter teknis standar, rentang toleransi batas kritis, dan tindakan perbaikan langsung:
| Parameter / Indikator Teknis | Nilai Standar / Ideal | Batas Toleransi Kritis | Tindakan Korektif (Troubleshooting) |
|---|---|---|---|
| (Tuliskan parameter 1 sesuai judul) | ... | ... | ... |
| (Tuliskan parameter 2 sesuai judul) | ... | ... | ... |
| (Tuliskan parameter 3 sesuai judul) | ... | ... | ... |
| (Tuliskan parameter 4 sesuai judul) | ... | ... | ... |

## 6. Penanganan Masalah & Prosedur Eskalasi (Troubleshooting)
- Identifikasi 3-4 skenario kendala/anomali yang paling sering terjadi dan solusi cepat di lapangan.
- Prosedur eskalasi berjenjang (Level 1 Teknisi -> Level 2 NOC -> Level 3 Core / Vendor).

## 7. Checklist Penyelesaian & Berita Acara (Sign-Off)
- [ ] Verifikasi fisik, kerapian instalasi, dan penutupan enclosure (ODC/ODP/FJC).
- [ ] Pengukuran redaman optik end-to-end terverifikasi dalam batas toleransi.
- [ ] Sinkronisasi dan update data atribut aset pada platform K2NET FTTH GIS.
- [ ] Upload foto dokumentasi evidence (Open-box, Closed-box, Label Tag).
- [ ] Penerbitan Berita Acara Serah Terima (BAST) pekerjaan.

Tuliskan dokumen lengkap sekarang secara mendalam:"""

            yield f"data: {json.dumps({'type': 'status', 'stage': 'generating', 'message': 'Menulis dokumen SOP teknis komprehensif...' })}\n\n"

            # ── 4. Streaming Output dari LLM Engine ──────────────────────────────
            engine = LLMEngine(provider=provider, model=model_override)
            async for token in engine.stream_chat(
                user_message=generation_prompt,
                history=[],
                contexts=contexts,
                system_prompt=system_instruction,
            ):
                total_tokens += len(token.split())
                yield f"data: {json.dumps({'type': 'token', 'content': token})}\n\n"

            latency_ms = int((time.time() - start_time) * 1000)
            yield f"data: {json.dumps({'type': 'usage', 'tokens': total_tokens, 'latency_ms': latency_ms, 'sources_count': len(sources)})}\n\n"

        except Exception as e:
            logger.error(f"SOP generation error for tenant={ctx.tenant_id}: {e}")
            yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"
        finally:
            yield f"data: {json.dumps({'type': 'done'})}\n\n"

    return StreamingResponse(
        sop_event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
            "Access-Control-Allow-Origin": "*",
        },
    )


@router.post("/feedback")
async def submit_feedback(
    payload: ChatFeedbackRequest,
    ctx: TenantContext = Depends(verify_gateway_and_tenant),
):
    """
    Simpan rating/feedback pengguna (Like/Dislike) ke database PostgreSQL untuk RLHF.
    """
    from app.db.session import get_db_session
    import uuid as _uuid

    try:
        async with get_db_session() as session:
            await session.execute(
                text("""
                    INSERT INTO ai_chat_feedback
                        (id, tenant_id, session_id, message_id, query_text, response_text, feedback_type, reason, model_used, created_at)
                    VALUES
                        (:id, :tenant_id, :session_id, :message_id, :query_text, :response_text, :feedback_type, :reason, :model_used, NOW())
                """),
                {
                    "id": str(_uuid.uuid4()),
                    "tenant_id": str(ctx.tenant_id) if ctx.tenant_id else None,
                    "session_id": payload.session_id,
                    "message_id": payload.message_id,
                    "query_text": payload.query_text,
                    "response_text": payload.response_text,
                    "feedback_type": payload.feedback_type,
                    "reason": payload.reason,
                    "model_used": payload.model_used or "gemini-2.5-flash",
                },
            )
        return {"status": "success", "message": "Feedback recorded successfully"}
    except Exception as e:
        logger.warning(f"Gagal mencatat AI feedback: {e}")
        return {"status": "error", "message": str(e)}


