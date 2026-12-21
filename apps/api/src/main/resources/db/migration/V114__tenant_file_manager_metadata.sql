-- ============================================================================
-- V114: Tenant File Manager — MinIO S3 Vault Metadata, Envers Audit & PBAC
-- Plan: PLAN-2026-12-21-AGENT1-TENANT-FILE-MANAGER
-- ============================================================================

CREATE TABLE IF NOT EXISTS tenant_file_metadata (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
    object_key VARCHAR(512) NOT NULL,
    bucket VARCHAR(64) NOT NULL DEFAULT 'tenant-assets',
    folder VARCHAR(120) NOT NULL DEFAULT 'documents/technical',
    display_name VARCHAR(255) NOT NULL,
    description TEXT,
    tags_json TEXT NOT NULL DEFAULT '[]',
    content_type VARCHAR(128) NOT NULL DEFAULT 'application/octet-stream',
    size_bytes BIGINT NOT NULL DEFAULT 0,
    sha256_checksum VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by VARCHAR(255),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by VARCHAR(255),
    deleted_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_tenant_file_metadata_org_key
    ON tenant_file_metadata (organization_id, object_key)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_tenant_file_metadata_org_folder
    ON tenant_file_metadata (organization_id, folder, created_at DESC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_tenant_file_metadata_org_project
    ON tenant_file_metadata (organization_id, project_id)
    WHERE deleted_at IS NULL AND project_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS tenant_file_metadata_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    object_key VARCHAR(512),
    bucket VARCHAR(64),
    folder VARCHAR(120),
    display_name VARCHAR(255),
    description TEXT,
    tags_json TEXT,
    content_type VARCHAR(128),
    size_bytes BIGINT,
    sha256_checksum VARCHAR(64),
    created_at TIMESTAMPTZ,
    created_by VARCHAR(255),
    updated_at TIMESTAMPTZ,
    updated_by VARCHAR(255),
    deleted_at TIMESTAMPTZ,
    PRIMARY KEY (id, rev)
);

-- Register TENANT-scope PBAC permissions (idempotent; permissions.id is BIGSERIAL)
INSERT INTO permissions (code, name, module, scope, created_at, updated_at)
VALUES
    ('storage.files.view',   'View & Download Tenant Vault Files',              'storage', 'TENANT', NOW(), NOW()),
    ('storage.files.upload', 'Upload & Update Metadata of Tenant Vault Files',  'storage', 'TENANT', NOW(), NOW()),
    ('storage.files.delete', 'Delete & Purge Tenant Vault Files',               'storage', 'TENANT', NOW(), NOW())
ON CONFLICT (code) DO NOTHING;
