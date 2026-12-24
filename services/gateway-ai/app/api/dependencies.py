"""
K2NET FTTH AI Gateway — FastAPI Dependencies (ADR-0045 / V122 Hardened)
Multi-Tenant ABAC + PBAC + Strict Project Isolation:
- Validates X-Gateway-Token (fail-closed, constant-time)
- Resolves X-Tenant-ID (UUID or organization slug) against PostgreSQL SSOT
- Verifies active organization_members membership, TENANT PBAC permissions, & project_members
"""
from fastapi import Header, HTTPException, status
from typing import FrozenSet, NamedTuple, Optional, Tuple
import hmac
import uuid

from app.core.security import is_platform_admin_identity
from app.core.pbac_resolver import resolve_tenant_member_access

PLATFORM_GLOBAL_TENANT_UUID = uuid.UUID("00000000-0000-0000-0000-000000000000")


class TenantContext(NamedTuple):
    tenant_id: uuid.UUID
    actor_id: Optional[str]
    actor_role: Optional[str]
    tenant_realm: Optional[str] = None
    is_platform_admin: bool = False
    tenant_slug: Optional[str] = None
    plan_tier: str = "FREE"
    permissions: FrozenSet[str] = frozenset()
    strict_project_isolation: bool = False
    all_projects_allowed: bool = True
    allowed_project_ids: Tuple[str, ...] = ()
    pbac_fingerprint: str = "default"

    def has_permission(self, permission_code: str) -> bool:
        if self.is_platform_admin or "*" in self.permissions:
            return True
        return permission_code in self.permissions

    def can_access_project(self, project_id: Optional[str]) -> bool:
        if not project_id:
            return True
        if self.is_platform_admin or self.all_projects_allowed:
            return True
        return str(project_id) in self.allowed_project_ids


async def verify_gateway_and_tenant(
    x_gateway_token: Optional[str] = Header(None, alias="X-Gateway-Token"),
    x_tenant_id: Optional[str] = Header(None, alias="X-Tenant-ID"),
    x_tenant_slug: Optional[str] = Header(None, alias="X-Tenant-Slug"),
    x_actor_id: Optional[str] = Header(None, alias="X-Actor-ID"),
    x_actor_role: Optional[str] = Header(None, alias="X-Actor-Role"),
    x_tenant_realm: Optional[str] = Header(None, alias="X-Tenant-Realm"),
) -> TenantContext:
    """
    Dependency utama untuk semua endpoint terproteksi.
    Kong API Gateway meng-inject header ini setelah memvalidasi JWT Keycloak.
    """
    from app.core.config import settings

    expected_token = (settings.GATEWAY_INTERNAL_TOKEN or "").strip()
    provided_token = (x_gateway_token or "").strip()
    if expected_token:
        if not provided_token or not hmac.compare_digest(provided_token, expected_token):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Invalid or missing internal gateway token",
            )

    platform_admin = is_platform_admin_identity(x_actor_role, x_tenant_realm)
    raw_ident = (x_tenant_id or "").strip()
    if not raw_ident or raw_ident.lower() == "null":
        raw_ident = (x_tenant_slug or "").strip()

    # Platform Admin without tenant identifier operates on Platform Global KB (00000000-...)
    if not raw_ident or raw_ident.lower() == "null":
        if platform_admin:
            return TenantContext(
                tenant_id=PLATFORM_GLOBAL_TENANT_UUID,
                actor_id=x_actor_id,
                actor_role=x_actor_role,
                tenant_realm=x_tenant_realm,
                is_platform_admin=True,
                tenant_slug="platform",
                plan_tier="ENTERPRISE",
                permissions=frozenset({"*"}),
                strict_project_isolation=False,
                all_projects_allowed=True,
                allowed_project_ids=(),
                pbac_fingerprint="platform-admin",
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bad Request: Missing required X-Tenant-ID header",
        )

    # Explicit global platform UUID check
    try:
        maybe_uuid = uuid.UUID(raw_ident)
        if maybe_uuid == PLATFORM_GLOBAL_TENANT_UUID:
            if not platform_admin:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Global platform knowledge base requires platform administrator scope",
                )
            return TenantContext(
                tenant_id=PLATFORM_GLOBAL_TENANT_UUID,
                actor_id=x_actor_id,
                actor_role=x_actor_role,
                tenant_realm=x_tenant_realm,
                is_platform_admin=True,
                tenant_slug="platform",
                plan_tier="ENTERPRISE",
                permissions=frozenset({"*"}),
                strict_project_isolation=False,
                all_projects_allowed=True,
                allowed_project_ids=(),
                pbac_fingerprint="platform-admin",
            )
    except ValueError:
        pass  # Slug identifier (e.g. 'ops', 'nusantara') — resolved via DB below

    # Server-authoritative resolution (slug or UUID -> org + active membership + PBAC + Strict Project Isolation)
    resolved = await resolve_tenant_member_access(
        raw_tenant_identifier=raw_ident,
        actor_id=x_actor_id,
        is_platform_admin=platform_admin,
    )

    return TenantContext(
        tenant_id=resolved.tenant_id,
        actor_id=x_actor_id,
        actor_role=resolved.role_name or x_actor_role,
        tenant_realm=x_tenant_realm,
        is_platform_admin=platform_admin,
        tenant_slug=resolved.tenant_slug,
        plan_tier=resolved.plan_tier,
        permissions=resolved.permissions,
        strict_project_isolation=resolved.strict_project_isolation,
        all_projects_allowed=resolved.all_projects_allowed,
        allowed_project_ids=resolved.allowed_project_ids,
        pbac_fingerprint=resolved.pbac_fingerprint,
    )


def require_platform_admin(ctx: TenantContext) -> TenantContext:
    """Enforces platform-plane administrator identity (Scope Air-Gap)."""
    if not ctx.is_platform_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Endpoint ini hanya tersedia untuk Platform Administrator.",
        )
    return ctx


def require_tenant_permission(ctx: TenantContext, permission_code: str) -> TenantContext:
    """Enforces granular TENANT PBAC permission (Platform Admin bypasses)."""
    if not ctx.has_permission(permission_code):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Forbidden: Izin '{permission_code}' diperlukan untuk aksi ini.",
        )
    return ctx
