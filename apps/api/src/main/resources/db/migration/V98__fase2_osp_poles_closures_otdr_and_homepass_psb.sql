-- =============================================================================
-- V98: Fase 2 — Outside Plant (OSP) Lapangan: Network Poles + Utility RoW Permits,
--      Joint Closures + Splice Closure Link, OTDR Fault Traces, Homepasses & PSB,
--      BOQ Pole/Closure Prices, Granular TENANT PBAC Permissions & Package Publishing
--      (ADR-0038 / SPEC-FTTH-TELECOM-HULU-HILIR-V1)
-- =============================================================================

-- 1. Network Poles / Manholes / Ducts (network_poles + Envers _aud)
CREATE TABLE IF NOT EXISTS network_poles (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    code VARCHAR(64) NOT NULL,
    name VARCHAR(150) NOT NULL,
    ownership_type VARCHAR(32) NOT NULL DEFAULT 'OWN',
    structure_type VARCHAR(32) NOT NULL DEFAULT 'STEEL_POLE',
    height_meters DOUBLE PRECISION NOT NULL DEFAULT 7.0,
    monthly_row_fee NUMERIC(15,2) NOT NULL DEFAULT 0,
    address TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    geom geometry(Point, 4326) NOT NULL,
    notes TEXT,
    deleted_at TIMESTAMP,
    deleted_by VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_network_poles_org_project_code
    ON network_poles (organization_id, project_id, code)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_network_poles_org_project
    ON network_poles (organization_id, project_id);

CREATE INDEX IF NOT EXISTS idx_network_poles_geom
    ON network_poles USING GIST (geom);

CREATE TABLE IF NOT EXISTS network_poles_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    code VARCHAR(64),
    name VARCHAR(150),
    ownership_type VARCHAR(32),
    structure_type VARCHAR(32),
    height_meters DOUBLE PRECISION,
    monthly_row_fee NUMERIC(15,2),
    address TEXT,
    status VARCHAR(32),
    geom geometry(Point, 4326),
    notes TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 2. Utility Pole RoW Permits (utility_pole_permits + Envers _aud, gated by PKG_PLN_ROW_PERMIT)
CREATE TABLE IF NOT EXISTS utility_pole_permits (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    pole_id UUID REFERENCES network_poles(id) ON DELETE SET NULL,
    permit_number VARCHAR(100) NOT NULL,
    utility_provider VARCHAR(64) NOT NULL DEFAULT 'PLN',
    pole_count INTEGER NOT NULL DEFAULT 1,
    monthly_fee NUMERIC(15,2) NOT NULL DEFAULT 0,
    issued_date DATE,
    expiry_date DATE NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    document_url TEXT,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_utility_pole_permits_org_number
    ON utility_pole_permits (organization_id, permit_number);

CREATE INDEX IF NOT EXISTS idx_utility_pole_permits_org_project
    ON utility_pole_permits (organization_id, project_id);

CREATE INDEX IF NOT EXISTS idx_utility_pole_permits_expiry
    ON utility_pole_permits (expiry_date);

CREATE TABLE IF NOT EXISTS utility_pole_permits_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    pole_id UUID,
    permit_number VARCHAR(100),
    utility_provider VARCHAR(64),
    pole_count INTEGER,
    monthly_fee NUMERIC(15,2),
    issued_date DATE,
    expiry_date DATE,
    status VARCHAR(32),
    document_url TEXT,
    notes TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 3. Joint Closures / Splice Enclosures (joint_closures + Envers _aud)
CREATE TABLE IF NOT EXISTS joint_closures (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    pole_id UUID REFERENCES network_poles(id) ON DELETE SET NULL,
    code VARCHAR(64) NOT NULL,
    name VARCHAR(150) NOT NULL,
    closure_type VARCHAR(32) NOT NULL DEFAULT 'DOME',
    tray_capacity INTEGER NOT NULL DEFAULT 4,
    core_capacity INTEGER NOT NULL DEFAULT 96,
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    geom geometry(Point, 4326) NOT NULL,
    notes TEXT,
    deleted_at TIMESTAMP,
    deleted_by VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_joint_closures_org_project_code
    ON joint_closures (organization_id, project_id, code)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_joint_closures_org_project
    ON joint_closures (organization_id, project_id);

CREATE INDEX IF NOT EXISTS idx_joint_closures_geom
    ON joint_closures USING GIST (geom);

CREATE TABLE IF NOT EXISTS joint_closures_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    pole_id UUID,
    code VARCHAR(64),
    name VARCHAR(150),
    closure_type VARCHAR(32),
    tray_capacity INTEGER,
    core_capacity INTEGER,
    status VARCHAR(32),
    geom geometry(Point, 4326),
    notes TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- Link existing fiber_splice table to Joint Closure enclosure
ALTER TABLE fiber_splice
    ADD COLUMN IF NOT EXISTS joint_closure_id UUID REFERENCES joint_closures(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_fiber_splice_joint_closure_id ON fiber_splice (joint_closure_id);

-- 4. OTDR Fault Localizer Traces (otdr_fault_traces + Envers _aud, gated by PKG_AI_OTDR)
CREATE TABLE IF NOT EXISTS otdr_fault_traces (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    cable_id UUID NOT NULL REFERENCES network_edges(id) ON DELETE CASCADE,
    source_node_id UUID,
    trace_filename VARCHAR(255),
    sor_format_version VARCHAR(32),
    wavelength_nm INTEGER,
    fault_distance_meters DOUBLE PRECISION NOT NULL,
    cable_length_meters DOUBLE PRECISION,
    total_loss_db DOUBLE PRECISION,
    reflectance_db DOUBLE PRECISION,
    fault_lat DOUBLE PRECISION,
    fault_lng DOUBLE PRECISION,
    fault_geom geometry(Point, 4326),
    nearest_pole_code VARCHAR(64),
    nearest_closure_code VARCHAR(64),
    status VARCHAR(32) NOT NULL DEFAULT 'DETECTED',
    linked_task_id UUID,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255)
);

CREATE INDEX IF NOT EXISTS idx_otdr_fault_traces_org_project
    ON otdr_fault_traces (organization_id, project_id);

CREATE INDEX IF NOT EXISTS idx_otdr_fault_traces_cable
    ON otdr_fault_traces (cable_id);

CREATE TABLE IF NOT EXISTS otdr_fault_traces_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    cable_id UUID,
    source_node_id UUID,
    trace_filename VARCHAR(255),
    sor_format_version VARCHAR(32),
    wavelength_nm INTEGER,
    fault_distance_meters DOUBLE PRECISION,
    cable_length_meters DOUBLE PRECISION,
    total_loss_db DOUBLE PRECISION,
    reflectance_db DOUBLE PRECISION,
    fault_lat DOUBLE PRECISION,
    fault_lng DOUBLE PRECISION,
    fault_geom geometry(Point, 4326),
    nearest_pole_code VARCHAR(64),
    nearest_closure_code VARCHAR(64),
    status VARCHAR(32),
    linked_task_id UUID,
    notes TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 5. Homepasses & PSB Leads (homepasses + Envers _aud)
CREATE TABLE IF NOT EXISTS homepasses (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    code VARCHAR(64) NOT NULL,
    name VARCHAR(150),
    address TEXT NOT NULL,
    building_type VARCHAR(32) NOT NULL DEFAULT 'RESIDENTIAL',
    status VARCHAR(32) NOT NULL DEFAULT 'COVERED',
    nearest_odp_id UUID REFERENCES network_nodes(id) ON DELETE SET NULL,
    converted_customer_id UUID REFERENCES network_nodes(id) ON DELETE SET NULL,
    estimated_drop_meters DOUBLE PRECISION,
    estimated_rx_dbm DOUBLE PRECISION,
    lead_name VARCHAR(150),
    lead_phone VARCHAR(32),
    geom geometry(Point, 4326) NOT NULL,
    notes TEXT,
    deleted_at TIMESTAMP,
    deleted_by VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_homepasses_org_project_code
    ON homepasses (organization_id, project_id, code)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_homepasses_org_project
    ON homepasses (organization_id, project_id);

CREATE INDEX IF NOT EXISTS idx_homepasses_geom
    ON homepasses USING GIST (geom);

CREATE TABLE IF NOT EXISTS homepasses_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    code VARCHAR(64),
    name VARCHAR(150),
    address TEXT,
    building_type VARCHAR(32),
    status VARCHAR(32),
    nearest_odp_id UUID,
    converted_customer_id UUID,
    estimated_drop_meters DOUBLE PRECISION,
    estimated_rx_dbm DOUBLE PRECISION,
    lead_name VARCHAR(150),
    lead_phone VARCHAR(32),
    geom geometry(Point, 4326),
    notes TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 6. Register Granular TENANT PBAC Permissions (Strict Scope Air-Gap)
INSERT INTO permissions (code, name, module, scope)
VALUES
    ('network.osp.manage',      'Manage OSP Poles, Closures & Homepasses',     'network',  'TENANT'),
    ('network.otdr.analyze',    'Run OTDR Fault Trace & Splicing Matrix',      'network',  'TENANT'),
    ('sales.feasibility.check', 'Check Coverage Feasibility & Issue PSB Survey', 'coverage', 'TENANT')
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    module = EXCLUDED.module,
    scope = EXCLUDED.scope;

-- Baseline TENANT roles mapping matching PermissionSeeder
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('network.osp.manage', 'network.otdr.analyze', 'sales.feasibility.check')
WHERE r.name IN ('admin', 'noc') AND r.scope = 'TENANT' AND r.is_system_role = true
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'sales.feasibility.check'
WHERE r.name = 'technician' AND r.scope = 'TENANT' AND r.is_system_role = true
ON CONFLICT DO NOTHING;

-- 7. Seed Default BOQ Material Prices for Poles & Joint Closures (Zero Hardcode)
INSERT INTO material_prices (id, material_name, category, unit, price, description)
SELECT gen_random_uuid(), v.material_name, v.category, v.unit, v.price, v.description
FROM (VALUES
    ('Pole Standard',          'HARDWARE', 'UNIT', 1650000.0, '7m / 9m Galvanized Steel Utility Pole + Accessories'),
    ('Joint Closure Standard', 'HARDWARE', 'UNIT',  425000.0, '96-Core Dome / Inline Optical Joint Closure Enclosure')
) AS v(material_name, category, unit, price, description)
WHERE NOT EXISTS (
    SELECT 1 FROM material_prices mp WHERE LOWER(mp.material_name) = LOWER(v.material_name)
);

-- 8. Publish Fase 2 Marketplace Add-on Packages Now That Engines Are Live
UPDATE platform_packages
SET lifecycle_status = 'PUBLISHED',
    is_published = true,
    updated_at = NOW(),
    updated_by = 'SYSTEM_MIGRATION_V98'
WHERE code IN ('PKG_PLN_ROW_PERMIT', 'PKG_AI_OTDR');
