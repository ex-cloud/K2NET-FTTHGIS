-- ============================================================================
-- V99: Fase 3 — Fondasi BSS Global: ISP Broadband Service Plans,
-- Subscriber Commercial Lifecycle Subscriptions, PBAC & Marketplace SKUs
-- Authority: ADR-0038, RFC-004, SPEC-FTTH-TELECOM-HULU-HILIR-V1
-- ============================================================================

-- 1. ISP Broadband Service Plans Catalog (isp_service_plans + Envers _aud)
CREATE TABLE IF NOT EXISTS isp_service_plans (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code VARCHAR(64) NOT NULL,
    name VARCHAR(150) NOT NULL,
    description TEXT,
    plan_type VARCHAR(32) NOT NULL DEFAULT 'RESIDENTIAL',
    download_mbps INTEGER NOT NULL DEFAULT 20,
    upload_mbps INTEGER NOT NULL DEFAULT 10,
    burst_download_mbps INTEGER,
    burst_upload_mbps INTEGER,
    fup_quota_gb INTEGER,
    monthly_price NUMERIC(15, 2) NOT NULL DEFAULT 0,
    currency VARCHAR(8) NOT NULL DEFAULT 'IDR',
    billing_cycle VARCHAR(24) NOT NULL DEFAULT 'MONTHLY',
    grace_days INTEGER NOT NULL DEFAULT 7,
    radius_profile_name VARCHAR(128),
    isolation_profile_name VARCHAR(128),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    deleted_at TIMESTAMP,
    deleted_by VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_isp_service_plans_org_code
    ON isp_service_plans (organization_id, code)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_isp_service_plans_org
    ON isp_service_plans (organization_id, is_active);

CREATE TABLE IF NOT EXISTS isp_service_plans_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    code VARCHAR(64),
    name VARCHAR(150),
    description TEXT,
    plan_type VARCHAR(32),
    download_mbps INTEGER,
    upload_mbps INTEGER,
    burst_download_mbps INTEGER,
    burst_upload_mbps INTEGER,
    fup_quota_gb INTEGER,
    monthly_price NUMERIC(15, 2),
    currency VARCHAR(8),
    billing_cycle VARCHAR(24),
    grace_days INTEGER,
    radius_profile_name VARCHAR(128),
    isolation_profile_name VARCHAR(128),
    is_active BOOLEAN,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 2. Subscriber Commercial Lifecycle & PPPoE/ONT Subscriptions (subscriber_subscriptions + Envers _aud)
CREATE TABLE IF NOT EXISTS subscriber_subscriptions (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    plan_id UUID NOT NULL REFERENCES isp_service_plans(id) ON DELETE RESTRICT,
    contract_number VARCHAR(64) NOT NULL,
    pppoe_username VARCHAR(128),
    pppoe_password_enc TEXT,
    ont_serial_number VARCHAR(64),
    vlan_id INTEGER,
    static_ip VARCHAR(64),
    monthly_price_override NUMERIC(15, 2),
    billing_day INTEGER NOT NULL DEFAULT 1,
    activated_at TIMESTAMP,
    next_billing_date DATE,
    isolated_at TIMESTAMP,
    terminated_at TIMESTAMP,
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING_INSTALL',
    notes TEXT,
    deleted_at TIMESTAMP,
    deleted_by VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT chk_sub_status CHECK (status IN ('PENDING_INSTALL', 'ACTIVE', 'ISOLATED', 'SUSPENDED', 'TERMINATED')),
    CONSTRAINT chk_sub_billing_day CHECK (billing_day BETWEEN 1 AND 28)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_sub_org_contract
    ON subscriber_subscriptions (organization_id, contract_number)
    WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_sub_org_active_customer
    ON subscriber_subscriptions (organization_id, customer_id)
    WHERE deleted_at IS NULL AND status <> 'TERMINATED';

CREATE UNIQUE INDEX IF NOT EXISTS uq_sub_org_pppoe_username
    ON subscriber_subscriptions (organization_id, LOWER(pppoe_username))
    WHERE deleted_at IS NULL AND pppoe_username IS NOT NULL AND pppoe_username <> '';

CREATE INDEX IF NOT EXISTS idx_sub_org_project_status
    ON subscriber_subscriptions (organization_id, project_id, status);

CREATE INDEX IF NOT EXISTS idx_sub_plan_id
    ON subscriber_subscriptions (plan_id);

CREATE TABLE IF NOT EXISTS subscriber_subscriptions_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    customer_id UUID,
    plan_id UUID,
    contract_number VARCHAR(64),
    pppoe_username VARCHAR(128),
    pppoe_password_enc TEXT,
    ont_serial_number VARCHAR(64),
    vlan_id INTEGER,
    static_ip VARCHAR(64),
    monthly_price_override NUMERIC(15, 2),
    billing_day INTEGER,
    activated_at TIMESTAMP,
    next_billing_date DATE,
    isolated_at TIMESTAMP,
    terminated_at TIMESTAMP,
    status VARCHAR(32),
    notes TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 3. Register Granular TENANT PBAC Permissions (Strict Scope Air-Gap)
INSERT INTO permissions (code, name, module, scope)
VALUES
    ('subscribers.billing.view',   'View ISP Broadband Service Plans & Subscriber Subscriptions',   'billing', 'TENANT'),
    ('subscribers.billing.manage', 'Manage ISP Service Plans, Subscriptions & Lifecycle Isolir',    'billing', 'TENANT')
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    module = EXCLUDED.module,
    scope = EXCLUDED.scope;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('subscribers.billing.view', 'subscribers.billing.manage')
WHERE r.name IN ('admin', 'noc') AND r.scope = 'TENANT' AND r.is_system_role = true
ON CONFLICT DO NOTHING;

-- 4. Register Fase 3 Commercial Marketplace SKUs (Idempotent)
INSERT INTO platform_packages (
    id, code, name, category, billing_type, price_monthly, min_plan_tier,
    prerequisite_codes, conflict_codes, feature_key, quota_delta_json, metadata_json,
    is_published, icon_name, badge_label, sort_order, lifecycle_status, included_in_tiers,
    created_by, updated_by
)
VALUES
    (
        gen_random_uuid(),
        'PKG_BOOSTER_CUSTOMERS_1000',
        'Subscriber Capacity Booster (+1,000 Customers)',
        'CAPACITY_BOOSTER',
        'RECURRING_MONTHLY',
        350000.00,
        'FREE',
        '[]'::jsonb,
        '[]'::jsonb,
        NULL,
        '{"deltaCustomers": 1000}'::jsonb,
        '{"description": "Instantly expand your organization subscriber capacity by +1,000 active FTTH customers (and +5,000 fair-use homepasses) without upgrading your base plan tier."}'::jsonb,
        true,
        'Users',
        'POPULAR',
        4,
        'PUBLISHED',
        '[]'::jsonb,
        'SYSTEM_MIGRATION_V99',
        'SYSTEM_MIGRATION_V99'
    ),
    (
        gen_random_uuid(),
        'PKG_ISP_BILLING_SUITE',
        'ISP Customer Billing & Service Plans Suite',
        'BILLING_FINANCE',
        'RECURRING_MONTHLY',
        750000.00,
        'STARTER',
        '[]'::jsonb,
        '[]'::jsonb,
        'feature.bss.customer_billing',
        '{}'::jsonb,
        '{"description": "Unlock ISP Broadband Service Plans catalog, subscriber commercial contract lifecycle, PPPoE/ONT provisioning metadata, automated monthly billing & BYO payment gateway suite."}'::jsonb,
        true,
        'Receipt',
        'BSS CORE',
        12,
        'PUBLISHED',
        '["PRO", "ENTERPRISE"]'::jsonb,
        'SYSTEM_MIGRATION_V99',
        'SYSTEM_MIGRATION_V99'
    )
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    category = EXCLUDED.category,
    price_monthly = EXCLUDED.price_monthly,
    min_plan_tier = EXCLUDED.min_plan_tier,
    feature_key = EXCLUDED.feature_key,
    quota_delta_json = EXCLUDED.quota_delta_json,
    metadata_json = EXCLUDED.metadata_json,
    is_published = EXCLUDED.is_published,
    lifecycle_status = EXCLUDED.lifecycle_status,
    included_in_tiers = EXCLUDED.included_in_tiers,
    updated_at = NOW(),
    updated_by = 'SYSTEM_MIGRATION_V99';
