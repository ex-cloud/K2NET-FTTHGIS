"""
K2NET FTTH AI Gateway — RAG Retriever (Hybrid Search: pgvector + PostgreSQL BM25 FTS + RRF)
Mendukung 3-Layer Tenant Auto-RAG, PBAC document guard, Strict Project Isolation,
dan metadata Clickable Deep-Link Citations (ADR-0045 / V122).
"""
from __future__ import annotations

import logging
import re
import uuid
from typing import Dict, Iterable, List, Optional

logger = logging.getLogger(__name__)

_RRF_K = 60


def _reciprocal_rank_fusion(
    vector_results: List[Dict],
    keyword_results: List[Dict],
    top_k: int = 4,
) -> List[Dict]:
    scores: Dict[str, float] = {}
    merged: Dict[str, Dict] = {}

    for rank, chunk in enumerate(vector_results):
        cid = chunk["chunk_id"]
        scores[cid] = scores.get(cid, 0.0) + 1.0 / (_RRF_K + rank + 1)
        if cid not in merged:
            merged[cid] = chunk.copy()
            merged[cid]["search_method"] = "vector"

    for rank, chunk in enumerate(keyword_results):
        cid = chunk["chunk_id"]
        scores[cid] = scores.get(cid, 0.0) + 1.0 / (_RRF_K + rank + 1)
        if cid not in merged:
            merged[cid] = chunk.copy()
            merged[cid]["search_method"] = "keyword"
        else:
            merged[cid]["search_method"] = "hybrid"

    sorted_chunks = sorted(scores.items(), key=lambda x: x[1], reverse=True)
    results = []
    for cid, rrf_score in sorted_chunks[:top_k]:
        chunk = merged[cid].copy()
        chunk["similarity_score"] = round(rrf_score * 5, 4)
        results.append(chunk)

    return results


def _format_source_dict(chunk: Dict) -> Dict:
    return {
        "document_id": chunk["document_id"],
        "title": chunk.get("title") or chunk.get("document_title", "Dokumen"),
        "category": chunk.get("category", "GENERAL"),
        "scope": chunk.get("scope", "GLOBAL"),
        "source_type": chunk.get("source_type", "MANUAL"),
        "required_permission": chunk.get("required_permission"),
        "project_id": chunk.get("project_id"),
        "deep_link_url": chunk.get("deep_link_url"),
        "chunk_index": chunk.get("chunk_index", 0),
        "similarity_score": round(float(chunk.get("similarity_score", 0.0)), 4),
        "content_preview": (chunk.get("content") or "")[:140] + "...",
        "search_method": chunk.get("search_method", "vector"),
    }


class RAGRetriever:
    """
    Retriever Dokumen RAG dengan Hybrid Search (Semantik + BM25 Keyword) via RRF.
    SEMUA query WAJIB terisolasi per tenant, PBAC, dan Strict Project Isolation.
    """

    def __init__(
        self,
        tenant_id: uuid.UUID,
        provider: Optional[str] = None,
        *,
        is_platform_admin: bool = False,
        user_permissions: Optional[Iterable[str]] = None,
        all_projects_allowed: bool = True,
        allowed_project_ids: Optional[Iterable[str]] = None,
        active_project_id: Optional[str] = None,
        include_global_base: bool = True,
    ):
        self.tenant_id = tenant_id
        self.provider = provider
        self.is_platform_admin = is_platform_admin
        self.user_permissions = tuple(user_permissions or ())
        self.all_projects_allowed = all_projects_allowed
        self.allowed_project_ids = tuple(allowed_project_ids or ())
        self.active_project_id = active_project_id
        self.include_global_base = include_global_base

    def _access_kwargs(self) -> dict:
        return {
            "is_platform_admin": self.is_platform_admin,
            "include_global_base": self.include_global_base,
            "user_permissions": self.user_permissions,
            "all_projects_allowed": self.all_projects_allowed,
            "allowed_project_ids": self.allowed_project_ids,
            "active_project_id": self.active_project_id,
        }

    async def retrieve_context(
        self,
        query: str,
        limit: int = 4,
        scope: str = "GENERAL",
        category: str = "ALL",
        allowed_scopes: Optional[List[str]] = None,
        min_similarity: float = 0.25,
        skip_embedding: bool = False,
    ) -> tuple[list[str], list[dict]]:
        from app.db.vector_store import vector_store
        from app.services.llm_engine import LLMEngine

        query_embedding = None
        if not skip_embedding:
            engine = LLMEngine(provider=self.provider)
            try:
                query_embedding = await engine.generate_embedding(query)
            except Exception as e:
                logger.warning("Embedding generation failed, falling back to keyword search: %s", e)

        access_kw = self._access_kwargs()

        vector_chunks: List[Dict] = []
        if query_embedding:
            try:
                vector_chunks = await vector_store.similarity_search(
                    query_embedding=query_embedding,
                    tenant_id=self.tenant_id,
                    scope=scope,
                    category=category,
                    allowed_scopes=allowed_scopes,
                    limit=limit * 2,
                    min_similarity=min_similarity,
                    **access_kw,
                )
            except Exception as e:
                logger.warning("pgvector search failed: %s", e)

        keyword_chunks: List[Dict] = []
        try:
            keyword_chunks = await vector_store.fulltext_search(
                query=query,
                tenant_id=self.tenant_id,
                scope=scope,
                category=category,
                allowed_scopes=allowed_scopes,
                limit=limit * 2,
                **access_kw,
            )
        except Exception as e:
            logger.debug("Full-text search skipped: %s", e)

        if vector_chunks and keyword_chunks:
            final_chunks = _reciprocal_rank_fusion(vector_chunks, keyword_chunks, top_k=limit)
        elif vector_chunks:
            final_chunks = vector_chunks[:limit]
        elif keyword_chunks:
            final_chunks = keyword_chunks[:limit]
        else:
            return [], []

        return [c["content"] for c in final_chunks], [_format_source_dict(c) for c in final_chunks]

    async def retrieve_context_with_embedding(
        self,
        query: str,
        query_embedding: List[float],
        limit: int = 4,
        scope: str = "GENERAL",
        category: str = "ALL",
        allowed_scopes: Optional[List[str]] = None,
        min_similarity: float = 0.25,
    ) -> tuple[list[str], list[dict], List[float]]:
        from app.db.vector_store import vector_store

        access_kw = self._access_kwargs()

        vector_chunks = []
        try:
            vector_chunks = await vector_store.similarity_search(
                query_embedding=query_embedding,
                tenant_id=self.tenant_id,
                scope=scope,
                category=category,
                allowed_scopes=allowed_scopes,
                limit=limit * 2,
                min_similarity=min_similarity,
                **access_kw,
            )
        except Exception as e:
            logger.warning("pgvector search (reuse-embedding) failed: %s", e)

        keyword_chunks = []
        try:
            keyword_chunks = await vector_store.fulltext_search(
                query=query,
                tenant_id=self.tenant_id,
                scope=scope,
                category=category,
                allowed_scopes=allowed_scopes,
                limit=limit * 2,
                **access_kw,
            )
        except Exception as e:
            logger.debug("FTS (reuse-embedding) skipped: %s", e)

        if vector_chunks and keyword_chunks:
            final_chunks = _reciprocal_rank_fusion(vector_chunks, keyword_chunks, top_k=limit)
        elif vector_chunks:
            final_chunks = vector_chunks[:limit]
        elif keyword_chunks:
            final_chunks = keyword_chunks[:limit]
        else:
            return [], [], query_embedding

        return (
            [c["content"] for c in final_chunks],
            [_format_source_dict(c) for c in final_chunks],
            query_embedding,
        )


class DocumentChunker:
    """Text splitter berbasis word/token count dengan overlap."""

    def __init__(self, chunk_size: int = 500, overlap: int = 50):
        self.chunk_size = chunk_size
        self.overlap = overlap

    def chunk_text(self, text: str) -> list[str]:
        text = re.sub(r"\s+", " ", text.strip())
        sentences = re.split(r"(?<=[.!?])\s+", text)

        chunks = []
        current_chunk: list[str] = []
        current_size = 0

        for sentence in sentences:
            word_count = len(sentence.split())
            if current_size + word_count > self.chunk_size and current_chunk:
                chunks.append(" ".join(current_chunk))
                overlap_words = " ".join(current_chunk).split()[-self.overlap:]
                current_chunk = overlap_words + sentence.split()
                current_size = len(current_chunk)
            else:
                current_chunk.extend(sentence.split())
                current_size += word_count

        if current_chunk:
            chunks.append(" ".join(current_chunk))

        return chunks

    def count_tokens(self, text: str) -> int:
        try:
            import tiktoken
            enc = tiktoken.get_encoding("cl100k_base")
            return len(enc.encode(text))
        except Exception:
            return int(len(text.split()) * 1.3)
