-- =============================================================================
-- V97: Fase 1 — Physical POP Sites, OLT Card/Slot -> PON Port Hierarchy,
--      Parent Topology FKs (OLT->POP, ODC->PON Port, Customer->Splitter Port)
--      and Granular TENANT PBAC Permissions (ADR-0038 / SPEC-FTTH-TELECOM-HULU-HILIR-V1)
-- =============================================================================

-- 1. Physical POP / Shelter / Data Center Sites (network_pops + Envers _aud)
CREATE TABLE IF NOT EXISTS network_pops (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    code VARCHAR(64) NOT NULL,
    name VARCHAR(150) NOT NULL,
    site_type VARCHAR(32) NOT NULL DEFAULT 'POP',
    address TEXT,
    rack_count INTEGER NOT NULL DEFAULT 1,
    odf_port_capacity INTEGER NOT NULL DEFAULT 144,
    power_source VARCHAR(64) NOT NULL DEFAULT 'PLN + Battery',
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    geom geometry(Point, 4326),
    notes TEXT,
    deleted_at TIMESTAMP,
    deleted_by VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_network_pops_org_project_code
    ON network_pops (organization_id, project_id, code)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_network_pops_org_project
    ON network_pops (organization_id, project_id);

CREATE INDEX IF NOT EXISTS idx_network_pops_geom
    ON network_pops USING GIST (geom);

CREATE TABLE IF NOT EXISTS network_pops_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(rev),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    code VARCHAR(64),
    name VARCHAR(150),
    site_type VARCHAR(32),
    address TEXT,
    rack_count INTEGER,
    odf_port_capacity INTEGER,
    power_source VARCHAR(64),
    status VARCHAR(32),
    geom geometry(Point, 4326),
    notes TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 2. OLT Hardware Line Cards / Slots (olt_cards + Envers _aud)
CREATE TABLE IF NOT EXISTS olt_cards (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    olt_id UUID NOT NULL REFERENCES olt(id) ON DELETE CASCADE,
    slot_number INTEGER NOT NULL,
    card_model VARCHAR(100),
    pon_technology VARCHAR(32) NOT NULL DEFAULT 'GPON',
    port_count INTEGER NOT NULL DEFAULT 16,
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_olt_cards_olt_slot
    ON olt_cards (olt_id, slot_number);

CREATE INDEX IF NOT EXISTS idx_olt_cards_org_project
    ON olt_cards (organization_id, project_id);

CREATE TABLE IF NOT EXISTS olt_cards_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(rev),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    olt_id UUID,
    slot_number INTEGER,
    card_model VARCHAR(100),
    pon_technology VARCHAR(32),
    port_count INTEGER,
    status VARCHAR(32),
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 3. OLT PON Ports (0/slot/port) (olt_pon_ports + Envers _aud)
CREATE TABLE IF NOT EXISTS olt_pon_ports (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    olt_id UUID NOT NULL REFERENCES olt(id) ON DELETE CASCADE,
    card_id UUID NOT NULL REFERENCES olt_cards(id) ON DELETE CASCADE,
    port_index VARCHAR(32) NOT NULL,
    port_number INTEGER NOT NULL,
    max_ont_capacity INTEGER NOT NULL DEFAULT 64,
    active_ont_count INTEGER NOT NULL DEFAULT 0,
    tx_power_dbm DOUBLE PRECISION,
    vlan_tag INTEGER,
    description VARCHAR(255),
    status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_olt_pon_ports_olt_index
    ON olt_pon_ports (olt_id, port_index);

CREATE INDEX IF NOT EXISTS idx_olt_pon_ports_card
    ON olt_pon_ports (card_id);

CREATE INDEX IF NOT EXISTS idx_olt_pon_ports_org_project
    ON olt_pon_ports (organization_id, project_id);

CREATE TABLE IF NOT EXISTS olt_pon_ports_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(rev),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    olt_id UUID,
    card_id UUID,
    port_index VARCHAR(32),
    port_number INTEGER,
    max_ont_capacity INTEGER,
    active_ont_count INTEGER,
    tx_power_dbm DOUBLE PRECISION,
    vlan_tag INTEGER,
    description VARCHAR(255),
    status VARCHAR(32),
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 4. Parent Topology Foreign Keys on Existing Tables (+ Envers _aud)
ALTER TABLE olt ADD COLUMN IF NOT EXISTS pop_id UUID REFERENCES network_pops(id) ON DELETE SET NULL;
ALTER TABLE olt_aud ADD COLUMN IF NOT EXISTS pop_id UUID;
CREATE INDEX IF NOT EXISTS idx_olt_pop_id ON olt (pop_id);

ALTER TABLE odc ADD COLUMN IF NOT EXISTS pon_port_id UUID REFERENCES olt_pon_ports(id) ON DELETE SET NULL;
ALTER TABLE odc_aud ADD COLUMN IF NOT EXISTS pon_port_id UUID;
CREATE INDEX IF NOT EXISTS idx_odc_pon_port_id ON odc (pon_port_id);

ALTER TABLE customers ADD COLUMN IF NOT EXISTS splitter_port_number INTEGER;
ALTER TABLE customers_aud ADD COLUMN IF NOT EXISTS splitter_port_number INTEGER;

-- 5. Register Granular TENANT PBAC Permissions (Strict Scope Air-Gap)
INSERT INTO permissions (code, name, module, scope)
VALUES
    ('network.pop.manage',     'Manage POP Sites & OLT PON Ports', 'network',  'TENANT'),
    ('project.members.manage', 'Manage Project Members & Access',  'projects', 'TENANT')
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    module = EXCLUDED.module,
    scope = EXCLUDED.scope;

-- Map new TENANT permissions to baseline TENANT roles (admin gets both; noc gets network.pop.manage)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('network.pop.manage', 'project.members.manage')
WHERE r.name = 'admin' AND r.scope = 'TENANT' AND r.is_system_role = true
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'network.pop.manage'
WHERE r.name = 'noc' AND r.scope = 'TENANT' AND r.is_system_role = true
ON CONFLICT DO NOTHING;

-- 6. Seed Default Telecom BOQ Material Catalog into material_prices (Idempotent, Zero Hardcode in UI/Service)
INSERT INTO material_prices (id, material_name, category, unit, price, description)
SELECT gen_random_uuid(), v.material_name, v.category, v.unit, v.price, v.description
FROM (VALUES
    ('Fiber Cable Feeder',       'CABLE',    'METER', 22000.0, '48-Core Single-Mode Feeder Optical Cable (G.652D)'),
    ('Fiber Cable Distribution', 'CABLE',    'METER', 15000.0, '24-Core Single-Mode Distribution Optical Cable'),
    ('Fiber Cable Drop',         'CABLE',    'METER',  4500.0, '2/4-Core FTTH Drop Cable (G.657A1)'),
    ('Fiber Cable Standard',     'CABLE',    'METER', 15000.0, 'Standard Single-Mode FTTH Fiber Optic Cable'),
    ('POP Standard',             'HARDWARE', 'UNIT', 25000000.0, 'Physical POP Shelter / Rack / ODF & Power Rectifier Baseline'),
    ('OLT Standard',             'HARDWARE', 'UNIT', 18000000.0, 'GPON/XGS-PON OLT Chassis + Control & Power Module'),
    ('ODC Standard',             'HARDWARE', 'UNIT',  3500000.0, 'Optical Distribution Cabinet (ODC) + Primary Splitter'),
    ('ODP Standard',             'HARDWARE', 'UNIT',   450000.0, 'Optical Distribution Point (ODP/FAT) 16-Port + Splitter')
) AS v(material_name, category, unit, price, description)
WHERE NOT EXISTS (
    SELECT 1 FROM material_prices mp WHERE LOWER(mp.material_name) = LOWER(v.material_name)
);
