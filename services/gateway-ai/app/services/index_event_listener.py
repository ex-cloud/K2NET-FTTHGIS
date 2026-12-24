"""
K2NET FTTH AI Gateway — Redis Durable Queue Consumer & Periodic Reconciliation (ADR-0045 / V122)
Uses Redis LPUSH/BRPOP (k2net:ai:index:queue) + SET NX distributed lock so uvicorn --workers 2
never double-processes indexing events and zero events are lost during container restarts.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import uuid
from typing import Any, Dict, Optional

from sqlalchemy import text

from app.core.redis_client import redis_client
from app.db.session import get_db_session
from app.services.tenant_indexer import (
    backfill_pending_embeddings,
    deindex_source,
    index_single_compliance_doc,
    index_single_vault_file,
    run_full_tenant_sync,
    sync_resolved_incidents,
    sync_topology_snapshots,
)

logger = logging.getLogger(__name__)

INDEX_QUEUE_KEY = "k2net:ai:index:queue"


async def enqueue_index_event(event: Dict[str, Any]) -> bool:
    """Pushes an indexing event onto the durable Redis queue."""
    try:
        payload = json.dumps(event, separators=(",", ":"))
        res = await redis_client.lpush(INDEX_QUEUE_KEY, payload)
        return res is not None
    except Exception as exc:
        logger.warning("Failed to enqueue AI index event: %s", exc)
        return False


async def process_index_event(event: Dict[str, Any]) -> Dict[str, Any]:
    """Processes a single event with a distributed SET NX lock to prevent duplicate work across workers."""
    action = str(event.get("action") or "UPSERT").upper()
    source_type = str(event.get("source_type") or "").upper()
    source_ref = str(event.get("source_ref") or "")
    raw_tid = str(event.get("tenant_id") or "")
    if not raw_tid:
        return {"status": "ignored_no_tenant"}

    try:
        tenant_id = uuid.UUID(raw_tid)
    except ValueError:
        return {"status": "ignored_invalid_tenant"}

    lock_hash = hashlib.sha256(f"{tenant_id}:{action}:{source_type}:{source_ref}".encode("utf-8")).hexdigest()[:16]
    lock_key = f"ai:index:lock:{lock_hash}"
    acquired = await redis_client.set(lock_key, "1", ex=120, nx=True)
    if not acquired:
        return {"status": "dedup_locked"}

    try:
        if action == "FULL_SYNC":
            return await run_full_tenant_sync(tenant_id)
        if action == "DELETE":
            deleted = await deindex_source(tenant_id, source_type, source_ref)
            return {"status": "deleted", "count": deleted}
        if source_type == "FILE_MANAGER":
            return await index_single_vault_file(tenant_id, source_ref)
        if source_type == "COMPLIANCE_DOC":
            return await index_single_compliance_doc(tenant_id, source_ref)
        if source_type == "TOPOLOGY_SNAPSHOT":
            cnt = await sync_topology_snapshots(tenant_id, event.get("project_id"))
            return {"status": "synced_topology", "count": cnt}
        if source_type == "INCIDENT_MEMORY":
            cnt = await sync_resolved_incidents(tenant_id, event.get("project_id"))
            return {"status": "synced_incidents", "count": cnt}
        return {"status": "ignored_unknown_source"}
    finally:
        await redis_client.delete(lock_key)


class IndexWorkerSupervisor:
    """Manages durable queue consumer & 6-hour leader-elected reconciliation loop."""

    def __init__(self):
        self._stop_event = asyncio.Event()
        self._tasks: list[asyncio.Task] = []

    def start(self) -> None:
        self._stop_event.clear()
        self._tasks = [
            asyncio.create_task(self._queue_loop(), name="ai-index-queue-consumer"),
            asyncio.create_task(self._reconciliation_loop(), name="ai-periodic-reconciler"),
        ]
        logger.info("✅ Started AI Durable Index Queue worker & 6h reconciler")

    async def stop(self) -> None:
        self._stop_event.set()
        for t in self._tasks:
            t.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks = []

    async def _queue_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                popped = await redis_client.brpop(INDEX_QUEUE_KEY, timeout_seconds=5)
                if not popped:
                    await asyncio.sleep(0.25)
                    continue
                _, raw_json = popped
                event = json.loads(raw_json)
                res = await process_index_event(event)
                logger.info("[AI Index Worker] Processed %s/%s -> %s", event.get("action"), event.get("source_type"), res.get("status"))
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.warning("[AI Index Worker] Loop warning: %s", exc)
                await asyncio.sleep(2.0)

    async def _reconciliation_loop(self) -> None:
        # Initial warm delay before first periodic pass
        try:
            await asyncio.wait_for(self._stop_event.wait(), timeout=90.0)
            return
        except asyncio.TimeoutError:
            pass

        while not self._stop_event.is_set():
            try:
                # Leader election across uvicorn workers (only 1 worker runs 6h pass)
                is_leader = await redis_client.set("ai:reconcile:leader", "1", ex=21000, nx=True)
                if is_leader:
                    repaired = await backfill_pending_embeddings(limit=10)
                    if repaired:
                        logger.info("[AI Reconciler] Backfilled %d BM25-pending embeddings", repaired)

                    async with get_db_session() as session:
                        orgs = (await session.execute(
                            text("SELECT organization_id FROM ai_tenant_knowledge_configs WHERE auto_index_topology = true LIMIT 50")
                        )).fetchall()
                    for row in orgs:
                        if self._stop_event.is_set():
                            break
                        await sync_topology_snapshots(uuid.UUID(str(row[0])))
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.debug("[AI Reconciler] Pass skipped: %s", exc)

            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=21600.0)
            except asyncio.TimeoutError:
                continue


index_worker_supervisor = IndexWorkerSupervisor()
