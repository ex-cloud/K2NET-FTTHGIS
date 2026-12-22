-- ============================================================================
-- V116: Tenant Vault Recycle Bin, S3 .trash/ Quarantine & Tiered Retention
-- Plan : PLAN-2026-12-22-AGENT1-TENANT-RECYCLE-BIN
-- ADR  : ADR-0041
-- ============================================================================

-- 1. Tenant Vault Recycle Bin Ledger (with @Version optimistic locking + Envers _aud)
CREATE TABLE IF NOT EXISTS tenant_file_trash (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    version BIGINT NOT NULL DEFAULT 0,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    trash_batch_id UUID,
    batch_root_folder VARCHAR(255),
    item_type VARCHAR(24) NOT NULL DEFAULT 'FILE',
    original_object_key VARCHAR(1024) NOT NULL,
    trash_object_key VARCHAR(1024) NOT NULL,
    original_folder VARCHAR(255) NOT NULL,
    display_name VARCHAR(255) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    category VARCHAR(32) NOT NULL DEFAULT 'OTHER',
    content_type VARCHAR(128) NOT NULL DEFAULT 'application/octet-stream',
    size_bytes BIGINT NOT NULL DEFAULT 0,
    sha256_checksum VARCHAR(64),
    tags_json TEXT,
    description TEXT,
    project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
    deleted_by VARCHAR(255) NOT NULL,
    deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    delete_reason VARCHAR(255),
    retention_days INT NOT NULL DEFAULT 30,
    purge_after_at TIMESTAMPTZ NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'IN_TRASH',
    restored_by VARCHAR(255),
    restored_at TIMESTAMPTZ,
    restored_object_key VARCHAR(1024),
    purged_by VARCHAR(255),
    purged_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_tenant_file_trash_item_type
        CHECK (item_type IN ('FILE', 'FOLDER_ITEM')),
    CONSTRAINT chk_tenant_file_trash_status
        CHECK (status IN ('IN_TRASH', 'RESTORED', 'PURGED')),
    CONSTRAINT chk_tenant_file_trash_retention_days
        CHECK (retention_days >= 1 AND retention_days <= 3650)
);

CREATE INDEX IF NOT EXISTS idx_tenant_file_trash_org_status
    ON tenant_file_trash (organization_id, status, deleted_at DESC);

CREATE INDEX IF NOT EXISTS idx_tenant_file_trash_batch
    ON tenant_file_trash (organization_id, trash_batch_id)
    WHERE status = 'IN_TRASH' AND trash_batch_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tenant_file_trash_purge_due
    ON tenant_file_trash (purge_after_at ASC)
    WHERE status = 'IN_TRASH';

-- Hibernate Envers audit table for tenant_file_trash
CREATE TABLE IF NOT EXISTS tenant_file_trash_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    version BIGINT,
    organization_id UUID,
    trash_batch_id UUID,
    batch_root_folder VARCHAR(255),
    item_type VARCHAR(24),
    original_object_key VARCHAR(1024),
    trash_object_key VARCHAR(1024),
    original_folder VARCHAR(255),
    display_name VARCHAR(255),
    file_name VARCHAR(255),
    category VARCHAR(32),
    content_type VARCHAR(128),
    size_bytes BIGINT,
    sha256_checksum VARCHAR(64),
    tags_json TEXT,
    description TEXT,
    project_id UUID,
    deleted_by VARCHAR(255),
    deleted_at TIMESTAMPTZ,
    delete_reason VARCHAR(255),
    retention_days INT,
    purge_after_at TIMESTAMPTZ,
    status VARCHAR(24),
    restored_by VARCHAR(255),
    restored_at TIMESTAMPTZ,
    restored_object_key VARCHAR(1024),
    purged_by VARCHAR(255),
    purged_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ,
    PRIMARY KEY (id, rev)
);

-- 2. Tenant Vault Tiered Retention Policy Table (+ Envers _aud)
CREATE TABLE IF NOT EXISTS tenant_vault_retention_policies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    version BIGINT NOT NULL DEFAULT 0,
    organization_id UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
    legal_compliance_days INT NOT NULL DEFAULT 90,
    technical_billing_days INT NOT NULL DEFAULT 30,
    media_exports_days INT NOT NULL DEFAULT 14,
    updated_by VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_vault_retention_legal_days
        CHECK (legal_compliance_days >= 30 AND legal_compliance_days <= 365),
    CONSTRAINT chk_vault_retention_tech_days
        CHECK (technical_billing_days >= 14 AND technical_billing_days <= 180),
    CONSTRAINT chk_vault_retention_media_days
        CHECK (media_exports_days >= 7 AND media_exports_days <= 90)
);

CREATE TABLE IF NOT EXISTS tenant_vault_retention_policies_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    version BIGINT,
    organization_id UUID,
    legal_compliance_days INT,
    technical_billing_days INT,
    media_exports_days INT,
    updated_by VARCHAR(255),
    created_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ,
    PRIMARY KEY (id, rev)
);

-- Seed default tiered retention policy for all active organizations (idempotent)
INSERT INTO tenant_vault_retention_policies (
    organization_id, legal_compliance_days, technical_billing_days, media_exports_days, updated_by
)
SELECT o.id, 90, 30, 14, 'system-v116-seed'
FROM organizations o
WHERE o.deleted_at IS NULL
ON CONFLICT (organization_id) DO NOTHING;
