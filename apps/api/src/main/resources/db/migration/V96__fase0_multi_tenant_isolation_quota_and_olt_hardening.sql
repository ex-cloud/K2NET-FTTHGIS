-- ==============================================================================
-- K2NET FTTH GIS — V96: Fase 0 Multi-Tenant Isolation, Quota & OLT Hardening
-- ADR-0038 | BUG-TENANT-AUDIT-2026-12-09-AGENT1 (BE-01, BE-05, BE-06, BE-07, BE-08)
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. BE-06: Replace Global UNIQUE(code) with Scoped Multi-Tenant & Project Uniqueness
-- ------------------------------------------------------------------------------
ALTER TABLE network_nodes DROP CONSTRAINT IF EXISTS network_nodes_code_key;
ALTER TABLE network_edges DROP CONSTRAINT IF EXISTS network_edges_code_key;
ALTER TABLE projects DROP CONSTRAINT IF EXISTS uk_clujw4wu21d33ssgde022aymk;
ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_code_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_network_nodes_org_project_code
    ON network_nodes (organization_id, COALESCE(project_id, '00000000-0000-0000-0000-000000000000'::uuid), code)
    WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_network_edges_org_project_code
    ON network_edges (organization_id, COALESCE(project_id, '00000000-0000-0000-0000-000000000000'::uuid), code)
    WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_projects_org_code
    ON projects (organization_id, code)
    WHERE deleted_at IS NULL;

-- ------------------------------------------------------------------------------
-- 2. BE-05: Plan Quotas (max_members, max_pops, max_radius_nas) + License Overrides + Envers _aud
-- ------------------------------------------------------------------------------
ALTER TABLE subscription_plans
    ADD COLUMN IF NOT EXISTS max_members INTEGER DEFAULT 10,
    ADD COLUMN IF NOT EXISTS max_pops INTEGER DEFAULT 3,
    ADD COLUMN IF NOT EXISTS max_radius_nas INTEGER DEFAULT 3;

ALTER TABLE subscription_plans_aud
    ADD COLUMN IF NOT EXISTS max_members INTEGER,
    ADD COLUMN IF NOT EXISTS max_pops INTEGER,
    ADD COLUMN IF NOT EXISTS max_radius_nas INTEGER;

UPDATE subscription_plans SET max_members = 3,   max_pops = 1,   max_radius_nas = 1   WHERE UPPER(name) = 'FREE';
UPDATE subscription_plans SET max_members = 10,  max_pops = 3,   max_radius_nas = 3   WHERE UPPER(name) = 'STARTER';
UPDATE subscription_plans SET max_members = 35,  max_pops = 15,  max_radius_nas = 15  WHERE UPPER(name) = 'PRO';
UPDATE subscription_plans SET max_members = 200, max_pops = 100, max_radius_nas = 100 WHERE UPPER(name) = 'ENTERPRISE';

ALTER TABLE tenant_licenses
    ADD COLUMN IF NOT EXISTS override_max_members INTEGER,
    ADD COLUMN IF NOT EXISTS override_max_pops INTEGER,
    ADD COLUMN IF NOT EXISTS override_max_radius_nas INTEGER;

ALTER TABLE tenant_licenses_aud
    ADD COLUMN IF NOT EXISTS override_max_members INTEGER,
    ADD COLUMN IF NOT EXISTS override_max_pops INTEGER,
    ADD COLUMN IF NOT EXISTS override_max_radius_nas INTEGER;

-- ------------------------------------------------------------------------------
-- 3. BE-07: Dynamic Marketplace Tier Inclusion Metadata (included_in_tiers) + Envers _aud
-- ------------------------------------------------------------------------------
ALTER TABLE platform_packages
    ADD COLUMN IF NOT EXISTS included_in_tiers JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE platform_packages_aud
    ADD COLUMN IF NOT EXISTS included_in_tiers JSONB;

UPDATE platform_packages
SET included_in_tiers = '["ENTERPRISE"]'::jsonb
WHERE code IN (
    'PKG_TENANT_BRANDING',
    'PKG_SIEM_AUDIT',
    'PKG_ADVANCED_RBAC',
    'PKG_SUB_TENANT_HUB',
    'PKG_HA_GEO_REPLICA',
    'PKG_PLN_ROW_PERMIT',
    'PKG_AI_OTDR'
);

UPDATE platform_packages
SET included_in_tiers = '["PRO", "ENTERPRISE"]'::jsonb
WHERE code IN (
    'PKG_OLT_POLLER',
    'PKG_COVERAGE_WIDGET',
    'PKG_ASBUILT_REDLINE',
    'PKG_MOBILE_TECH',
    'PKG_VENDOR_PORTAL',
    'PKG_OPEN_API'
);

-- ------------------------------------------------------------------------------
-- 4. BE-01 & BE-08: Unified OLT Hardware Columns & Encrypted Secrets Support
-- ------------------------------------------------------------------------------
ALTER TABLE olt
    ADD COLUMN IF NOT EXISTS vendor VARCHAR(50) DEFAULT 'HUAWEI',
    ADD COLUMN IF NOT EXISTS snmp_port INTEGER DEFAULT 161,
    ADD COLUMN IF NOT EXISTS snmp_write_community_enc TEXT,
    ADD COLUMN IF NOT EXISTS ssh_username VARCHAR(100),
    ADD COLUMN IF NOT EXISTS ssh_password_enc TEXT;

ALTER TABLE olt_aud
    ADD COLUMN IF NOT EXISTS vendor VARCHAR(50),
    ADD COLUMN IF NOT EXISTS snmp_port INTEGER,
    ADD COLUMN IF NOT EXISTS snmp_write_community_enc TEXT,
    ADD COLUMN IF NOT EXISTS ssh_username VARCHAR(100),
    ADD COLUMN IF NOT EXISTS ssh_password_enc TEXT;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'olts') THEN
        ALTER TABLE olts
            ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
            ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
            ADD COLUMN IF NOT EXISTS credentials_encrypted BOOLEAN NOT NULL DEFAULT FALSE;
    END IF;
END $$;
