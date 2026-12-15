-- ==============================================================================
-- V103: Fase 6 — Real-Time Outage Impact Radar, Corporate SLA & Planned Maintenance
--       + Warehouse Material Stock & ONT/CPE Serial Number Lifecycle
-- Reference: ADR-0038 · RFC-004 · PLAN-2026-12-09 Fase 6
-- ==============================================================================

-- 1. Extend isp_service_plans with real SLA target uptime percentage (Corporate / Dedicated SLA)
ALTER TABLE isp_service_plans
    ADD COLUMN IF NOT EXISTS sla_target_percent NUMERIC(5, 2) NOT NULL DEFAULT 99.00;

ALTER TABLE isp_service_plans_aud
    ADD COLUMN IF NOT EXISTS sla_target_percent NUMERIC(5, 2);

UPDATE isp_service_plans
SET sla_target_percent = CASE
    WHEN UPPER(plan_type) = 'DEDICATED' THEN 99.90
    WHEN UPPER(plan_type) IN ('BUSINESS', 'CORPORATE') THEN 99.50
    ELSE 99.00
END
WHERE sla_target_percent = 99.00;

-- 2. Network Outages & Impact Radar Incidents
CREATE TABLE IF NOT EXISTS network_outages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    root_asset_type VARCHAR(24) NOT NULL, -- POP | OLT | PON_PORT | ODC | ODP
    root_asset_id UUID NOT NULL,
    root_asset_code VARCHAR(120) NOT NULL,
    root_asset_name VARCHAR(200),
    title VARCHAR(220) NOT NULL,
    description TEXT,
    severity VARCHAR(24) NOT NULL DEFAULT 'MAJOR', -- CRITICAL | MAJOR | MINOR
    status VARCHAR(24) NOT NULL DEFAULT 'INVESTIGATING', -- INVESTIGATING | IDENTIFIED | MONITORING | RESOLVED
    affected_customers_count INTEGER NOT NULL DEFAULT 0,
    affected_corporate_count INTEGER NOT NULL DEFAULT 0,
    affected_customer_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    wa_broadcast_status VARCHAR(32) NOT NULL DEFAULT 'NOT_SENT', -- NOT_SENT | QUEUED | SKIPPED_UNCONFIGURED | NO_ENTITLEMENT | FAILED
    wa_broadcast_count INTEGER NOT NULL DEFAULT 0,
    wa_broadcast_at TIMESTAMP,
    linked_task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
    started_at TIMESTAMP NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMP,
    duration_minutes INTEGER NOT NULL DEFAULT 0,
    root_cause_summary TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT chk_network_outage_asset_type CHECK (root_asset_type IN ('POP', 'OLT', 'PON_PORT', 'ODC', 'ODP')),
    CONSTRAINT chk_network_outage_severity CHECK (severity IN ('CRITICAL', 'MAJOR', 'MINOR')),
    CONSTRAINT chk_network_outage_status CHECK (status IN ('INVESTIGATING', 'IDENTIFIED', 'MONITORING', 'RESOLVED'))
);

CREATE INDEX IF NOT EXISTS idx_network_outages_org_proj_status
    ON network_outages (organization_id, project_id, status, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_network_outages_org_started
    ON network_outages (organization_id, started_at DESC);

CREATE TABLE IF NOT EXISTS network_outages_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    root_asset_type VARCHAR(24),
    root_asset_id UUID,
    root_asset_code VARCHAR(120),
    root_asset_name VARCHAR(200),
    title VARCHAR(220),
    description TEXT,
    severity VARCHAR(24),
    status VARCHAR(24),
    affected_customers_count INTEGER,
    affected_corporate_count INTEGER,
    affected_customer_ids_json JSONB,
    wa_broadcast_status VARCHAR(32),
    wa_broadcast_count INTEGER,
    wa_broadcast_at TIMESTAMP,
    linked_task_id UUID,
    started_at TIMESTAMP,
    resolved_at TIMESTAMP,
    duration_minutes INTEGER,
    root_cause_summary TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 3. Planned Maintenance Windows
CREATE TABLE IF NOT EXISTS planned_maintenances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    target_asset_type VARCHAR(24) NOT NULL, -- POP | OLT | PON_PORT | ODC | ODP
    target_asset_id UUID,
    target_asset_code VARCHAR(120) NOT NULL,
    title VARCHAR(220) NOT NULL,
    description TEXT,
    scheduled_start TIMESTAMP NOT NULL,
    scheduled_end TIMESTAMP NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'SCHEDULED', -- SCHEDULED | IN_PROGRESS | COMPLETED | CANCELLED
    notify_subscribers BOOLEAN NOT NULL DEFAULT TRUE,
    estimated_affected_count INTEGER NOT NULL DEFAULT 0,
    wa_notified_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT chk_planned_maint_asset_type CHECK (target_asset_type IN ('POP', 'OLT', 'PON_PORT', 'ODC', 'ODP')),
    CONSTRAINT chk_planned_maint_status CHECK (status IN ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
    CONSTRAINT chk_planned_maint_window CHECK (scheduled_end > scheduled_start)
);

CREATE INDEX IF NOT EXISTS idx_planned_maint_org_proj_start
    ON planned_maintenances (organization_id, project_id, scheduled_start DESC);

CREATE TABLE IF NOT EXISTS planned_maintenances_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    target_asset_type VARCHAR(24),
    target_asset_id UUID,
    target_asset_code VARCHAR(120),
    title VARCHAR(220),
    description TEXT,
    scheduled_start TIMESTAMP,
    scheduled_end TIMESTAMP,
    status VARCHAR(24),
    notify_subscribers BOOLEAN,
    estimated_affected_count INTEGER,
    wa_notified_at TIMESTAMP,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 4. Warehouse Material Stock (Passive & Active FTTH Materials)
CREATE TABLE IF NOT EXISTS warehouse_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
    sku VARCHAR(64) NOT NULL,
    name VARCHAR(180) NOT NULL,
    category VARCHAR(32) NOT NULL DEFAULT 'OTHER', -- ONT_CPE | SPLITTER | ODP_BOX | DROP_CABLE | PATCHCORD | CONNECTOR | POLE | CLOSURE | OTHER
    unit VARCHAR(24) NOT NULL DEFAULT 'PCS', -- PCS | METER | ROLL | BOX | SET
    quantity_on_hand INTEGER NOT NULL DEFAULT 0,
    min_stock_threshold INTEGER NOT NULL DEFAULT 10,
    unit_cost_idr NUMERIC(15, 2) NOT NULL DEFAULT 0,
    warehouse_location VARCHAR(150),
    notes TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT uq_warehouse_items_org_sku UNIQUE (organization_id, sku),
    CONSTRAINT chk_warehouse_item_qty CHECK (quantity_on_hand >= 0),
    CONSTRAINT chk_warehouse_item_min CHECK (min_stock_threshold >= 0),
    CONSTRAINT chk_warehouse_item_cat CHECK (category IN ('ONT_CPE', 'SPLITTER', 'ODP_BOX', 'DROP_CABLE', 'PATCHCORD', 'CONNECTOR', 'POLE', 'CLOSURE', 'OTHER'))
);

CREATE INDEX IF NOT EXISTS idx_warehouse_items_org_cat
    ON warehouse_items (organization_id, category);

CREATE TABLE IF NOT EXISTS warehouse_items_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    sku VARCHAR(64),
    name VARCHAR(180),
    category VARCHAR(32),
    unit VARCHAR(24),
    quantity_on_hand INTEGER,
    min_stock_threshold INTEGER,
    unit_cost_idr NUMERIC(15, 2),
    warehouse_location VARCHAR(150),
    notes TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 5. CPE / ONT Serial Number Lifecycle Tracking
CREATE TABLE IF NOT EXISTS cpe_ont_assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    item_id UUID REFERENCES warehouse_items(id) ON DELETE SET NULL,
    project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
    customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    subscription_id UUID REFERENCES subscriber_subscriptions(id) ON DELETE SET NULL,
    serial_number VARCHAR(64) NOT NULL,
    mac_address VARCHAR(32),
    vendor VARCHAR(64) NOT NULL DEFAULT 'HUAWEI',
    model VARCHAR(120) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'IN_WAREHOUSE', -- IN_WAREHOUSE | ASSIGNED_TECH | INSTALLED_SUBSCRIBER | RMA | RETIRED
    assigned_technician VARCHAR(150),
    warehouse_location VARCHAR(150),
    purchase_date DATE,
    warranty_until DATE,
    notes TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT uq_cpe_ont_assets_org_sn UNIQUE (organization_id, serial_number),
    CONSTRAINT chk_cpe_ont_status CHECK (status IN ('IN_WAREHOUSE', 'ASSIGNED_TECH', 'INSTALLED_SUBSCRIBER', 'RMA', 'RETIRED'))
);

CREATE INDEX IF NOT EXISTS idx_cpe_ont_assets_org_status
    ON cpe_ont_assets (organization_id, status);

CREATE INDEX IF NOT EXISTS idx_cpe_ont_assets_org_sub
    ON cpe_ont_assets (organization_id, subscription_id);

CREATE TABLE IF NOT EXISTS cpe_ont_assets_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    item_id UUID,
    project_id UUID,
    customer_id UUID,
    subscription_id UUID,
    serial_number VARCHAR(64),
    mac_address VARCHAR(32),
    vendor VARCHAR(64),
    model VARCHAR(120),
    status VARCHAR(32),
    assigned_technician VARCHAR(150),
    warehouse_location VARCHAR(150),
    purchase_date DATE,
    warranty_until DATE,
    notes TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 6. Immutable Warehouse & ONT Stock Movement Ledger
CREATE TABLE IF NOT EXISTS cpe_stock_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
    item_id UUID REFERENCES warehouse_items(id) ON DELETE SET NULL,
    ont_asset_id UUID REFERENCES cpe_ont_assets(id) ON DELETE SET NULL,
    movement_type VARCHAR(32) NOT NULL, -- STOCK_IN | STOCK_OUT | ONT_INBOUND | ASSIGN_TECH | INSTALL_SUBSCRIBER | RETURN_WAREHOUSE | RMA | RETIRE
    quantity_delta INTEGER NOT NULL DEFAULT 0,
    from_status VARCHAR(32),
    to_status VARCHAR(32),
    reference_code VARCHAR(120),
    actor_name VARCHAR(150),
    notes TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_cpe_movement_type CHECK (movement_type IN ('STOCK_IN', 'STOCK_OUT', 'ONT_INBOUND', 'ASSIGN_TECH', 'INSTALL_SUBSCRIBER', 'RETURN_WAREHOUSE', 'RMA', 'RETIRE'))
);

CREATE INDEX IF NOT EXISTS idx_cpe_stock_movements_org_created
    ON cpe_stock_movements (organization_id, created_at DESC);

-- 7. Register Granular TENANT PBAC Permissions (Strict Scope Air-Gap — ZERO SYSTEM leakage)
INSERT INTO permissions (code, name, module, scope)
VALUES
    ('outage.view',       'View Network Outage Radar, Corporate SLA & Planned Maintenance', 'network', 'TENANT'),
    ('outage.manage',     'Create, Update & Resolve Network Outages & Planned Maintenance', 'network', 'TENANT'),
    ('outage.broadcast',  'Dispatch Automated WhatsApp Outage Broadcasts to Subscribers',   'network', 'TENANT'),
    ('warehouse.view',    'View Warehouse Material Inventory, ONT Serials & Stock Ledger',  'inventory', 'TENANT'),
    ('warehouse.manage',  'Manage Warehouse Stock Adjustments & ONT/CPE Asset Lifecycle',   'inventory', 'TENANT')
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    module = EXCLUDED.module,
    scope = EXCLUDED.scope;

-- Map to Core Locked TENANT roles: admin + noc get full outage & warehouse control; technician gets outage.view + warehouse.view/manage; viewer gets view only
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('outage.view', 'outage.manage', 'outage.broadcast', 'warehouse.view', 'warehouse.manage')
WHERE r.name IN ('admin', 'noc') AND r.scope = 'TENANT' AND r.is_system_role = true
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('outage.view', 'warehouse.view', 'warehouse.manage')
WHERE r.name = 'technician' AND r.scope = 'TENANT' AND r.is_system_role = true
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('outage.view', 'warehouse.view')
WHERE r.name = 'viewer' AND r.scope = 'TENANT' AND r.is_system_role = true
ON CONFLICT DO NOTHING;

-- 8. Register Marketplace SKU: PKG_WAREHOUSE_ONT_LIFECYCLE (Warehouse & ONT Serial Lifecycle)
INSERT INTO platform_packages (
    id, code, name, category, billing_type, price_monthly, min_plan_tier,
    prerequisite_codes, conflict_codes, feature_key, quota_delta_json, metadata_json,
    is_published, icon_name, badge_label, sort_order, lifecycle_status, included_in_tiers,
    created_by, updated_by
)
VALUES (
    gen_random_uuid(),
    'PKG_WAREHOUSE_ONT_LIFECYCLE',
    'Warehouse Stock & ONT/CPE Serial Number Lifecycle',
    'FIELD_OPS',
    'RECURRING_MONTHLY',
    550000.00,
    'STARTER',
    '[]'::jsonb,
    '[]'::jsonb,
    'feature.inventory.warehouse_ont',
    '{}'::jsonb,
    '{"description": "End-to-end FTTH material inventory (ODP, splitter, drop cable, patchcord) with low-stock thresholds, unit-level ONT/CPE serial number custody tracking (Warehouse -> Technician -> Subscriber -> Churn Return/RMA), and immutable stock movement ledger."}'::jsonb,
    true,
    'Boxes',
    'ASSET OPS',
    14,
    'PUBLISHED',
    '["ENTERPRISE"]'::jsonb,
    'SYSTEM_MIGRATION_V103',
    'SYSTEM_MIGRATION_V103'
)
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    category = EXCLUDED.category,
    price_monthly = EXCLUDED.price_monthly,
    min_plan_tier = EXCLUDED.min_plan_tier,
    feature_key = EXCLUDED.feature_key,
    metadata_json = EXCLUDED.metadata_json,
    is_published = EXCLUDED.is_published,
    lifecycle_status = EXCLUDED.lifecycle_status,
    included_in_tiers = EXCLUDED.included_in_tiers,
    updated_at = NOW(),
    updated_by = 'SYSTEM_MIGRATION_V103';
