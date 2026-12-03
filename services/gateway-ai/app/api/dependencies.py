"""
K2NET FTTH AI Gateway — FastAPI Dependencies
Multi-Tenant ABAC: Validasi X-Gateway-Token (fail-closed, constant-time) + Ekstraksi X-Tenant-ID
"""
from fastapi import Header, HTTPException, status
from typing import NamedTuple, Optional
import hmac
import uuid

from app.core.security import is_platform_admin_identity

PLATFORM_GLOBAL_TENANT_UUID = uuid.UUID("00000000-0000-0000-0000-000000000000")


class TenantContext(NamedTuple):
    tenant_id: uuid.UUID
    actor_id: Optional[str]
    actor_role: Optional[str]
    tenant_realm: Optional[str] = None
    is_platform_admin: bool = False


async def verify_gateway_and_tenant(
    x_gateway_token: Optional[str] = Header(None, alias="X-Gateway-Token"),
    x_tenant_id: Optional[str] = Header(None, alias="X-Tenant-ID"),
    x_actor_id: Optional[str] = Header(None, alias="X-Actor-ID"),
    x_actor_role: Optional[str] = Header(None, alias="X-Actor-Role"),
    x_tenant_realm: Optional[str] = Header(None, alias="X-Tenant-Realm"),
) -> TenantContext:
    """
    Dependency utama untuk semua endpoint terproteksi.
    Kong API Gateway meng-inject header ini setelah memvalidasi JWT Keycloak.

    Alur Validasi (Fase 5 Hardened — Fail-Closed):
    1. Cek X-Gateway-Token dengan constant-time compare (wajib jika token terkonfigurasi; tolak mismatch).
    2. Tentukan status is_platform_admin HANYA dari header terverifikasi Kong (X-Tenant-Realm / X-Actor-Role).
    3. Validasi X-Tenant-ID sebagai UUID valid; fallback ke Global Platform UUID HANYA untuk platform admin terverifikasi.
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

    if not x_tenant_id or x_tenant_id.strip() == "" or x_tenant_id.strip().lower() == "null":
        if platform_admin:
            tenant_uuid = PLATFORM_GLOBAL_TENANT_UUID
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Bad Request: Missing required X-Tenant-ID header",
            )
    else:
        try:
            tenant_uuid = uuid.UUID(x_tenant_id.strip())
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Bad Request: Malformed X-Tenant-ID — not a valid UUID: '{x_tenant_id}'",
            )
        if tenant_uuid == PLATFORM_GLOBAL_TENANT_UUID and not platform_admin:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Global platform knowledge base requires platform administrator scope",
            )

    return TenantContext(
        tenant_id=tenant_uuid,
        actor_id=x_actor_id,
        actor_role=x_actor_role,
        tenant_realm=x_tenant_realm,
        is_platform_admin=platform_admin,
    )


def require_platform_admin(ctx: TenantContext) -> TenantContext:
    """Enforces platform-plane administrator identity (Scope Air-Gap)."""
    if not ctx.is_platform_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Endpoint ini hanya tersedia untuk Platform Administrator.",
        )
    return ctx
