-- =============================================================================
-- V112: B2B Dark Fiber & Duct Space Leasing Pack (PKG_WHOLESALE_LEASED)
--       Wave 2B of PLAN-2026-12-05 (Java 21 ACID PESSIMISTIC_WRITE + PostGIS)
--
-- Goals:
--   1. Create wholesale_fiber_leases (+ Envers _aud) for B2B dark fiber / sub-duct contracts.
--   2. Create wholesale_fiber_lease_cores (+ Envers _aud) with partial UNIQUE index
--      (fiber_core_id) WHERE released_at IS NULL to guarantee 0% core double-booking.
--   3. Register TENANT-scope PBAC permissions: wholesale.view & wholesale.manage.
--   4. Publish PKG_WHOLESALE_LEASED in platform_packages (27/28 catalog live).
-- =============================================================================

CREATE TABLE IF NOT EXISTS wholesale_fiber_leases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
    contract_number VARCHAR(64) NOT NULL,
    lessee_company_name VARCHAR(180) NOT NULL,
    lessee_contact_name VARCHAR(120),
    lessee_contact_email VARCHAR(180),
    lessee_contact_phone VARCHAR(40),
    lease_type VARCHAR(24) NOT NULL DEFAULT 'DARK_FIBER',
    duct_space_meters DOUBLE PRECISION,
    a_end_label VARCHAR(180),
    z_end_label VARCHAR(180),
    sla_availability_pct NUMERIC(5, 2) NOT NULL DEFAULT 99.90,
    monthly_recurring_idr NUMERIC(15, 2) NOT NULL DEFAULT 0,
    otc_idr NUMERIC(15, 2) NOT NULL DEFAULT 0,
    start_date DATE NOT NULL,
    end_date DATE,
    status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by VARCHAR(255),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by VARCHAR(255),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT uq_wholesale_lease_org_contract UNIQUE (organization_id, contract_number)
);

CREATE INDEX IF NOT EXISTS idx_wholesale_leases_org_status
    ON wholesale_fiber_leases (organization_id, status)
    WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS wholesale_fiber_leases_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    contract_number VARCHAR(64),
    lessee_company_name VARCHAR(180),
    lessee_contact_name VARCHAR(120),
    lessee_contact_email VARCHAR(180),
    lessee_contact_phone VARCHAR(40),
    lease_type VARCHAR(24),
    duct_space_meters DOUBLE PRECISION,
    a_end_label VARCHAR(180),
    z_end_label VARCHAR(180),
    sla_availability_pct NUMERIC(5, 2),
    monthly_recurring_idr NUMERIC(15, 2),
    otc_idr NUMERIC(15, 2),
    start_date DATE,
    end_date DATE,
    status VARCHAR(24),
    notes TEXT,
    created_at TIMESTAMPTZ,
    created_by VARCHAR(255),
    updated_at TIMESTAMPTZ,
    updated_by VARCHAR(255),
    deleted_at TIMESTAMPTZ,
    PRIMARY KEY (id, rev)
);

CREATE TABLE IF NOT EXISTS wholesale_fiber_lease_cores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    lease_id UUID NOT NULL REFERENCES wholesale_fiber_leases(id) ON DELETE CASCADE,
    cable_id UUID NOT NULL REFERENCES network_edges(id) ON DELETE RESTRICT,
    fiber_core_id UUID NOT NULL REFERENCES fiber_core(id) ON DELETE RESTRICT,
    core_number INTEGER NOT NULL,
    allocated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    allocated_by VARCHAR(255),
    released_at TIMESTAMPTZ,
    release_reason VARCHAR(255)
);

-- ACID Anti-Double-Booking Partial Unique Index:
-- A physical fiber_core can NEVER be simultaneously leased to two active B2B contracts.
CREATE UNIQUE INDEX IF NOT EXISTS uq_wholesale_active_core_lock
    ON wholesale_fiber_lease_cores (fiber_core_id)
    WHERE released_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_wholesale_lease_cores_org_lease
    ON wholesale_fiber_lease_cores (organization_id, lease_id)
    WHERE released_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_wholesale_lease_cores_cable
    ON wholesale_fiber_lease_cores (organization_id, cable_id)
    WHERE released_at IS NULL;

CREATE TABLE IF NOT EXISTS wholesale_fiber_lease_cores_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    lease_id UUID,
    cable_id UUID,
    fiber_core_id UUID,
    core_number INTEGER,
    allocated_at TIMESTAMPTZ,
    allocated_by VARCHAR(255),
    released_at TIMESTAMPTZ,
    release_reason VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- Register TENANT-scope PBAC permissions (idempotent; permissions.id is BIGSERIAL)
INSERT INTO permissions (code, name, module, scope, created_at, updated_at)
VALUES
    ('wholesale.view',   'View B2B Dark Fiber & Duct Space Leases',       'commercial', 'TENANT', NOW(), NOW()),
    ('wholesale.manage', 'Manage B2B Dark Fiber Leases & Core Locks',     'commercial', 'TENANT', NOW(), NOW())
ON CONFLICT (code) DO NOTHING;

-- Publish PKG_WHOLESALE_LEASED in platform_packages catalog
UPDATE platform_packages
SET is_published = true,
    lifecycle_status = 'PUBLISHED',
    min_plan_tier = 'ENTERPRISE',
    feature_key = 'feature.commercial.dark_fiber',
    badge_label = 'B2B Leased',
    updated_at = NOW()
WHERE code = 'PKG_WHOLESALE_LEASED';
