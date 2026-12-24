"""
K2NET FTTH AI Gateway — Native Async Redis Semantic Cache (ADR-0045 / V122)
Uses dynamic REDIS_ADDR via app.core.redis_client and supports PBAC-scoped cache keys
plus instant tenant-level cache invalidation on vault/knowledge mutations.
"""
from __future__ import annotations

import json
import logging
import math
import time
from typing import Any, Dict, List, Optional

from app.core.redis_client import redis_client

logger = logging.getLogger(__name__)


def _cosine_similarity(vec1: List[float], vec2: List[float]) -> float:
    if not vec1 or not vec2 or len(vec1) != len(vec2):
        return 0.0
    dot_product = sum(a * b for a, b in zip(vec1, vec2))
    norm_a = math.sqrt(sum(a * a for a in vec1))
    norm_b = math.sqrt(sum(b * b for b in vec2))
    if norm_a == 0 or norm_b == 0:
        return 0.0
    return dot_product / (norm_a * norm_b)


def _sanitize_scope_key(scope_key: str) -> str:
    return "".join(c if c.isalnum() or c in "_:-" else "_" for c in (scope_key or "TENANT:GENERAL"))[:120]


class SemanticCacheManager:
    """Manajer Semantic Caching mandiri terhubung ke Redis via dynamic REDIS_ADDR."""

    def __init__(self, default_ttl: int = 86400):
        self.default_ttl = default_ttl
        self.enabled = True

    async def ping(self) -> bool:
        if not self.enabled:
            return False
        return await redis_client.ping()

    async def get_cached_answer(
        self,
        query_embedding: List[float],
        tenant_id: str,
        scope_key: str = "TENANT:GENERAL",
        threshold: float = 0.96,
    ) -> Optional[Dict[str, Any]]:
        """
        Mencari cache jawaban dengan Cosine Similarity >= threshold.
        Terkunci mutlak per (tenant_id, scope_key) — scope_key WAJIB menyertakan
        pbac_fingerprint dan project_id agar tidak ada kebocoran antar-role di dalam tenant.
        """
        if not self.enabled or not query_embedding:
            return None

        safe_scope = _sanitize_scope_key(scope_key)
        pattern = f"ai:semcache:{tenant_id}:{safe_scope}:*"
        keys = await redis_client.scan_keys(pattern, max_keys=25)
        if not keys:
            return None

        best_match: Optional[Dict[str, Any]] = None
        highest_sim = 0.0

        for k in keys[:25]:
            raw_val = await redis_client.get(k)
            if not raw_val:
                continue
            try:
                data = json.loads(raw_val)
                cached_vec = data.get("embedding")
                if not cached_vec:
                    continue
                sim = _cosine_similarity(query_embedding, cached_vec)
                if sim > highest_sim and sim >= threshold:
                    highest_sim = sim
                    best_match = {
                        "content": data.get("response", ""),
                        "sources": data.get("sources", []),
                        "similarity": sim,
                        "cached_at": data.get("cached_at", time.time()),
                        "tokens": data.get("tokens", 0),
                    }
            except Exception:
                continue

        if best_match:
            logger.info(
                "[SemanticCache HIT] similarity=%.4f tenant=%s scope=%s",
                highest_sim,
                tenant_id,
                safe_scope,
            )
        return best_match

    async def store_answer(
        self,
        query: str,
        query_embedding: List[float],
        response: str,
        sources: List[Dict[str, Any]],
        tenant_id: str,
        scope_key: str = "TENANT:GENERAL",
        tokens: int = 0,
        ttl: Optional[int] = None,
    ) -> bool:
        if not self.enabled or not query or not query_embedding or not response:
            return False

        cache_ttl = ttl or self.default_ttl
        safe_scope = _sanitize_scope_key(scope_key)
        key_id = f"{int(time.time())}_{abs(hash(query)) % 1000000}"
        key = f"ai:semcache:{tenant_id}:{safe_scope}:{key_id}"

        payload = json.dumps({
            "query": query,
            "embedding": query_embedding,
            "response": response,
            "sources": sources,
            "tokens": tokens,
            "cached_at": time.time(),
        })
        return await redis_client.set(key, payload, ex=cache_ttl)

    async def invalidate_tenant(self, tenant_id: str) -> int:
        """Menghapus cache semantik milik tenant saat dokumen di-upsert/de-index."""
        if not self.enabled or not tenant_id:
            return 0
        deleted = await redis_client.delete_by_pattern(f"ai:semcache:{tenant_id}:*", max_keys=250)
        if deleted > 0:
            logger.info("[SemanticCache] Invalidated %d cached entries for tenant=%s", deleted, tenant_id)
        return deleted


semantic_cache = SemanticCacheManager()
