"""
K2NET FTTH AI Gateway — Server-Authoritative Tenant Identity, PBAC & Strict Project Isolation Resolver
Reference: ADR-0016, ADR-0044, ADR-0045 (V122)

Responsibilities:
1. Resolve X-Tenant-ID (UUID or organization slug) -> (tenant_uuid, slug, plan_tier, is_platform_root).
2. Enforce active membership in organization_members (fail-close 403 for non-members).
3. Load TENANT-scoped effective permissions from role_permissions -> permissions (blocks all SYSTEM prefixes).
4. Enforce Strict Project Isolation SSOT (organization_configs.config_key = 'strict_project_isolation' + project_members).
5. Cache resolved context in Redis (TTL 60s) and compute deterministic pbac_fingerprint for Semantic Cache isolation.
"""
from __future__ import annotations

import hashlib
import json
import logging
import uuid
from dataclasses import dataclass
from typing import FrozenSet, Optional, Tuple

from fastapi import HTTPException, status
from sqlalchemy import text

from app.core.redis_client import redis_client
from app.db.session import get_db_session

logger = logging.getLogger(__name__)

# Double-defense Scope Air-Gap: SYSTEM prefixes NEVER allowed for k2net-tenants
_FORBIDDEN_SYSTEM_PREFIXES: Tuple[str, ...] = (
    "system.",
    "platform.",
    "support.",
    "catalog.",
    "licensing.",
    "orgs.",
    "billing.subscriptions.",
    "billing.invoices.",
)
_FORBIDDEN_SYSTEM_EXACT: FrozenSet[str] = frozenset({"billing.read"})


@dataclass(frozen=True)
class ResolvedTenantAccess:
    tenant_id: uuid.UUID
    tenant_slug: str
    plan_tier: str
    is_platform_root: bool
    role_name: str
    permissions: FrozenSet[str]
    strict_project_isolation: bool
    all_projects_allowed: bool
    allowed_project_ids: Tuple[str, ...]
    pbac_fingerprint: str


def _is_forbidden_system_perm(code: str) -> bool:
    c = (code or "").strip().lower()
    if c in _FORBIDDEN_SYSTEM_EXACT:
        return True
    return any(c.startswith(prefix) for prefix in _FORBIDDEN_SYSTEM_PREFIXES)


def compute_pbac_fingerprint(
    permissions: FrozenSet[str],
    all_projects_allowed: bool,
    allowed_project_ids: Tuple[str, ...],
) -> str:
    payload = json.dumps(
        {
            "p": sorted(permissions),
            "all": all_projects_allowed,
            "proj": sorted(allowed_project_ids) if not all_projects_allowed else ["*"],
        },
        separators=(",", ":"),
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


async def resolve_organization(raw_tenant_identifier: str) -> Tuple[uuid.UUID, str, str, bool]:
    """
    Resolves an organization by UUID or slug.
    Returns (org_id, slug, plan_tier, is_platform_root).
    """
    ident = (raw_tenant_identifier or "").strip()
    if not ident:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bad Request: Missing required X-Tenant-ID header",
        )

    is_uuid = False
    try:
        parsed_uuid = uuid.UUID(ident)
        is_uuid = True
    except ValueError:
        parsed_uuid = None

    async with get_db_session() as session:
        if is_uuid:
            sql = text("""
                SELECT o.id, o.slug, COALESCE(o.is_platform_root, false) AS is_platform_root,
                       UPPER(COALESCE(sp.name, 'FREE')) AS plan_tier
                FROM organizations o
                LEFT JOIN subscription_plans sp ON sp.id = o.plan_id
                WHERE o.id = :org_id
                LIMIT 1
            """)
            res = await session.execute(sql, {"org_id": str(parsed_uuid)})
        else:
            sql = text("""
                SELECT o.id, o.slug, COALESCE(o.is_platform_root, false) AS is_platform_root,
                       UPPER(COALESCE(sp.name, 'FREE')) AS plan_tier
                FROM organizations o
                LEFT JOIN subscription_plans sp ON sp.id = o.plan_id
                WHERE LOWER(o.slug) = LOWER(:slug)
                LIMIT 1
            """)
            res = await session.execute(sql, {"slug": ident})
        row = res.mappings().fetchone()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Tenant organization not found for identifier '{ident}'",
        )

    is_root = bool(row["is_platform_root"])
    plan_tier = "ENTERPRISE" if is_root else str(row["plan_tier"] or "FREE").upper()
    return uuid.UUID(str(row["id"])), str(row["slug"]), plan_tier, is_root


async def resolve_tenant_member_access(
    raw_tenant_identifier: str,
    actor_id: Optional[str],
    *,
    is_platform_admin: bool = False,
) -> ResolvedTenantAccess:
    """
    Resolves tenant identity + active membership + effective TENANT PBAC + Strict Project Isolation.
    Cached in Redis for 60s keyed by (identifier, actor_id).
    """
    cache_key = f"ai:pbac:{(raw_tenant_identifier or '').strip().lower()}:{(actor_id or 'anon').strip().lower()}:{int(is_platform_admin)}"
    cached_raw = await redis_client.get(cache_key)
    if cached_raw:
        try:
            d = json.loads(cached_raw)
            return ResolvedTenantAccess(
                tenant_id=uuid.UUID(d["tenant_id"]),
                tenant_slug=d["tenant_slug"],
                plan_tier=d["plan_tier"],
                is_platform_root=bool(d["is_platform_root"]),
                role_name=d["role_name"],
                permissions=frozenset(d["permissions"]),
                strict_project_isolation=bool(d["strict_project_isolation"]),
                all_projects_allowed=bool(d["all_projects_allowed"]),
                allowed_project_ids=tuple(d["allowed_project_ids"]),
                pbac_fingerprint=d["pbac_fingerprint"],
            )
        except Exception:
            pass

    org_id, org_slug, plan_tier, is_root = await resolve_organization(raw_tenant_identifier)

    # Platform admin operating against a tenant or platform plane gets full read visibility
    if is_platform_admin:
        perms: FrozenSet[str] = frozenset({"*"})
        fp = compute_pbac_fingerprint(perms, True, ())
        result = ResolvedTenantAccess(
            tenant_id=org_id,
            tenant_slug=org_slug,
            plan_tier="ENTERPRISE",
            is_platform_root=is_root,
            role_name="super_admin",
            permissions=perms,
            strict_project_isolation=False,
            all_projects_allowed=True,
            allowed_project_ids=(),
            pbac_fingerprint=fp,
        )
        await _cache_resolved(cache_key, result)
        return result

    if not actor_id or not actor_id.strip():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Missing verified actor identity (X-Actor-ID)",
        )

    actor_str = actor_id.strip()

    async with get_db_session() as session:
        # Resolve user via users.id (Keycloak sub UUID) or email fallback
        member_sql = text("""
            SELECT
                u.id AS user_uuid,
                COALESCE(om.role_id, u.role_id) AS role_id,
                LOWER(COALESCE(r.name, om.role_name, '')) AS role_name,
                UPPER(COALESCE(om.status, '')) AS member_status
            FROM organization_members om
            JOIN users u ON u.id = om.user_id
            LEFT JOIN roles r ON r.id = COALESCE(om.role_id, u.role_id)
            WHERE om.organization_id = :org_id
              AND (CAST(u.id AS text) = :actor_id OR LOWER(COALESCE(u.email, '')) = LOWER(:actor_id))
            LIMIT 1
        """)
        m_res = await session.execute(member_sql, {"org_id": str(org_id), "actor_id": actor_str})
        member = m_res.mappings().fetchone()

        if not member or member["member_status"] != "ACTIVE":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Active membership in this tenant organization is required.",
            )

        user_uuid = str(member["user_uuid"])
        role_id = member["role_id"]
        role_name = str(member["role_name"] or "")

        # Load TENANT-scoped effective permissions (Scope Air-Gap enforced!)
        perm_sql = text("""
            SELECT p.code
            FROM role_permissions rp
            JOIN permissions p ON p.id = rp.permission_id
            WHERE rp.role_id = :role_id
              AND UPPER(COALESCE(p.scope, '')) = 'TENANT'
        """)
        p_res = await session.execute(perm_sql, {"role_id": role_id})
        raw_perms = [str(r[0]) for r in p_res.fetchall() if r[0]]
        safe_perms = frozenset(p for p in raw_perms if not _is_forbidden_system_perm(p))

        # Check Strict Project Isolation SSOT in organization_configs
        cfg_sql = text("""
            SELECT LOWER(COALESCE(config_value, 'false')) AS val
            FROM organization_configs
            WHERE organization_id = :org_id
              AND config_key = 'strict_project_isolation'
              AND is_active = TRUE
            LIMIT 1
        """)
        cfg_res = await session.execute(cfg_sql, {"org_id": str(org_id)})
        cfg_row = cfg_res.fetchone()
        strict_mode = bool(cfg_row and cfg_row[0] == "true")

        has_all_projects = (
            (not strict_mode)
            or role_name == "admin"
            or ("network.manage.all-projects" in safe_perms)
        )

        allowed_proj_ids: Tuple[str, ...] = ()
        if not has_all_projects:
            pm_sql = text("""
                SELECT CAST(pm.project_id AS text)
                FROM project_members pm
                JOIN projects pr ON pr.id = pm.project_id
                WHERE pm.user_id = CAST(:user_id AS uuid)
                  AND pr.organization_id = :org_id
            """)
            pm_res = await session.execute(pm_sql, {"user_id": user_uuid, "org_id": str(org_id)})
            allowed_proj_ids = tuple(sorted(str(r[0]) for r in pm_res.fetchall() if r[0]))

    fp = compute_pbac_fingerprint(safe_perms, has_all_projects, allowed_proj_ids)
    result = ResolvedTenantAccess(
        tenant_id=org_id,
        tenant_slug=org_slug,
        plan_tier=plan_tier,
        is_platform_root=is_root,
        role_name=role_name,
        permissions=safe_perms,
        strict_project_isolation=strict_mode,
        all_projects_allowed=has_all_projects,
        allowed_project_ids=allowed_proj_ids,
        pbac_fingerprint=fp,
    )
    await _cache_resolved(cache_key, result)
    return result


async def _cache_resolved(cache_key: str, res: ResolvedTenantAccess) -> None:
    try:
        payload = json.dumps({
            "tenant_id": str(res.tenant_id),
            "tenant_slug": res.tenant_slug,
            "plan_tier": res.plan_tier,
            "is_platform_root": res.is_platform_root,
            "role_name": res.role_name,
            "permissions": sorted(res.permissions),
            "strict_project_isolation": res.strict_project_isolation,
            "all_projects_allowed": res.all_projects_allowed,
            "allowed_project_ids": list(res.allowed_project_ids),
            "pbac_fingerprint": res.pbac_fingerprint,
        })
        await redis_client.set(cache_key, payload, ex=60)
    except Exception:
        pass
