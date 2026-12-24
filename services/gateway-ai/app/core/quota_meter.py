"""
K2NET FTTH AI Gateway — Tenant AI Daily Quota & Anti-Abuse Metering (ADR-0045 / V122)
Enforces fair daily AI query quotas per tenant tier via Redis atomic counters.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Dict, Any
import logging
import uuid

from app.core.redis_client import redis_client

logger = logging.getLogger(__name__)

TIER_DAILY_QUERY_LIMITS: Dict[str, int] = {
    "FREE": 30,
    "STARTER": 100,
    "PRO": 500,
    "ENTERPRISE": 3000,
}

TIER_MAX_INDEXED_DOCS: Dict[str, int] = {
    "FREE": 25,
    "STARTER": 25,
    "PRO": 250,
    "ENTERPRISE": 2000,
}


def default_daily_limit_for_tier(plan_tier: str) -> int:
    return TIER_DAILY_QUERY_LIMITS.get((plan_tier or "FREE").upper(), 30)


def default_max_docs_for_tier(plan_tier: str) -> int:
    return TIER_MAX_INDEXED_DOCS.get((plan_tier or "FREE").upper(), 25)


def _today_key(tenant_id: uuid.UUID) -> tuple[str, str]:
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return f"ai:quota:daily:{tenant_id}:{day}", day


async def get_daily_quota_status(
    tenant_id: uuid.UUID,
    daily_limit: int,
) -> Dict[str, Any]:
    key, day = _today_key(tenant_id)
    raw = await redis_client.get(key)
    used = int(raw) if raw and raw.isdigit() else 0
    remaining = max(0, daily_limit - used)
    return {
        "date_utc": day,
        "used_today": used,
        "daily_limit": daily_limit,
        "remaining": remaining,
        "usage_percent": round(min(100.0, (used / daily_limit) * 100.0), 1) if daily_limit > 0 else 0.0,
    }


async def check_and_consume_daily_quota(
    tenant_id: uuid.UUID,
    daily_limit: int,
    *,
    is_platform_admin: bool = False,
) -> tuple[bool, Dict[str, Any]]:
    """
    Atomically increments daily query counter for tenant.
    Platform admin is exempt from tenant quota cap.
    If Redis is temporarily unreachable, fails open with logged warning to prevent total outage.
    """
    if is_platform_admin:
        return True, {
            "date_utc": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
            "used_today": 0,
            "daily_limit": 999999,
            "remaining": 999999,
            "usage_percent": 0.0,
        }

    key, day = _today_key(tenant_id)
    current = await redis_client.incr_with_ttl(key, ttl_seconds=90000)
    if current is None:
        logger.warning("Redis unavailable for daily AI quota check (tenant=%s); allowing request.", tenant_id)
        return True, {
            "date_utc": day,
            "used_today": 0,
            "daily_limit": daily_limit,
            "remaining": daily_limit,
            "usage_percent": 0.0,
        }

    allowed = current <= daily_limit
    used_effective = min(current, daily_limit) if not allowed else current
    return allowed, {
        "date_utc": day,
        "used_today": used_effective,
        "daily_limit": daily_limit,
        "remaining": max(0, daily_limit - used_effective),
        "usage_percent": round(min(100.0, (used_effective / daily_limit) * 100.0), 1) if daily_limit > 0 else 100.0,
    }
