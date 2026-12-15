-- ============================================================================
-- V102: Fase 5 — Multi-Tenant RADIUS / PPPoE (FreeRADIUS-compatible + Go CoA),
-- WireGuard NAS Isolation, IPAM & VLAN Registry, Real ONT Provisioning Jobs,
-- Granular TENANT PBAC & Marketplace SKU PKG_RADIUS_AAA_PRO
-- Authority: ADR-0038, RFC-004, SPEC-FTTH-TELECOM-HULU-HILIR-V1
-- ============================================================================

-- 1. Multi-Tenant RADIUS NAS / BNG Devices + WireGuard Tunnel Isolation (+ Envers _aud)
CREATE TABLE IF NOT EXISTS radius_nas_devices (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    pop_id UUID REFERENCES network_pops(id) ON DELETE SET NULL,
    name VARCHAR(128) NOT NULL,
    nas_identifier VARCHAR(128),
    vendor VARCHAR(32) NOT NULL DEFAULT 'MIKROTIK',
    nas_ip VARCHAR(64),
    wireguard_ip VARCHAR(64) NOT NULL,
    wireguard_public_key VARCHAR(128),
    wireguard_private_key_enc TEXT,
    wireguard_server_pubkey VARCHAR(128),
    wireguard_endpoint VARCHAR(160),
    shared_secret_enc TEXT NOT NULL,
    coa_port INTEGER NOT NULL DEFAULT 3799,
    auth_port INTEGER NOT NULL DEFAULT 1812,
    acct_port INTEGER NOT NULL DEFAULT 1813,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_seen_at TIMESTAMP,
    description TEXT,
    deleted_at TIMESTAMP,
    deleted_by VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT chk_radius_nas_vendor CHECK (vendor IN ('MIKROTIK', 'HUAWEI', 'CISCO', 'JUNIPER', 'OTHER')),
    CONSTRAINT chk_radius_nas_coa_port CHECK (coa_port BETWEEN 1 AND 65535)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_radius_nas_wg_ip_global
    ON radius_nas_devices (wireguard_ip)
    WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_radius_nas_org_name
    ON radius_nas_devices (organization_id, LOWER(name))
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_radius_nas_org_project
    ON radius_nas_devices (organization_id, project_id, is_active)
    WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS radius_nas_devices_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    pop_id UUID,
    name VARCHAR(128),
    nas_identifier VARCHAR(128),
    vendor VARCHAR(32),
    nas_ip VARCHAR(64),
    wireguard_ip VARCHAR(64),
    wireguard_public_key VARCHAR(128),
    wireguard_private_key_enc TEXT,
    wireguard_server_pubkey VARCHAR(128),
    wireguard_endpoint VARCHAR(160),
    shared_secret_enc TEXT,
    coa_port INTEGER,
    auth_port INTEGER,
    acct_port INTEGER,
    is_active BOOLEAN,
    last_seen_at TIMESTAMP,
    description TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 2. FreeRADIUS 3-Compatible Multi-Tenant AAA Tables (Strictly Scoped by organization_id & project_id)
CREATE TABLE IF NOT EXISTS radcheck (
    id BIGSERIAL PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    subscription_id UUID REFERENCES subscriber_subscriptions(id) ON DELETE CASCADE,
    username VARCHAR(128) NOT NULL,
    attribute VARCHAR(64) NOT NULL,
    op VARCHAR(2) NOT NULL DEFAULT ':=',
    value VARCHAR(253) NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_radcheck_org_user_attr
    ON radcheck (organization_id, LOWER(username), attribute);

CREATE INDEX IF NOT EXISTS idx_radcheck_sub_id
    ON radcheck (subscription_id);

CREATE TABLE IF NOT EXISTS radreply (
    id BIGSERIAL PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    subscription_id UUID REFERENCES subscriber_subscriptions(id) ON DELETE CASCADE,
    username VARCHAR(128) NOT NULL,
    attribute VARCHAR(64) NOT NULL,
    op VARCHAR(2) NOT NULL DEFAULT ':=',
    value VARCHAR(253) NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_radreply_org_user_attr
    ON radreply (organization_id, LOWER(username), attribute);

CREATE INDEX IF NOT EXISTS idx_radreply_sub_id
    ON radreply (subscription_id);

CREATE TABLE IF NOT EXISTS radusergroup (
    id BIGSERIAL PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    subscription_id UUID REFERENCES subscriber_subscriptions(id) ON DELETE CASCADE,
    username VARCHAR(128) NOT NULL,
    groupname VARCHAR(128) NOT NULL,
    priority INTEGER NOT NULL DEFAULT 1
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_radusergroup_org_user_group
    ON radusergroup (organization_id, LOWER(username), groupname);

CREATE TABLE IF NOT EXISTS radgroupreply (
    id BIGSERIAL PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    plan_id UUID REFERENCES isp_service_plans(id) ON DELETE CASCADE,
    groupname VARCHAR(128) NOT NULL,
    attribute VARCHAR(64) NOT NULL,
    op VARCHAR(2) NOT NULL DEFAULT ':=',
    value VARCHAR(253) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_radgroupreply_org_group_attr
    ON radgroupreply (organization_id, groupname, attribute);

CREATE TABLE IF NOT EXISTS radacct (
    radacctid BIGSERIAL PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    nas_device_id UUID REFERENCES radius_nas_devices(id) ON DELETE SET NULL,
    acctsessionid VARCHAR(64) NOT NULL,
    acctuniqueid VARCHAR(64) NOT NULL,
    username VARCHAR(128) NOT NULL,
    nasipaddress VARCHAR(64) NOT NULL,
    nasportid VARCHAR(64),
    nasporttype VARCHAR(32),
    acctstarttime TIMESTAMP,
    acctupdatetime TIMESTAMP,
    acctstoptime TIMESTAMP,
    acctsessiontime BIGINT NOT NULL DEFAULT 0,
    acctinputoctets BIGINT NOT NULL DEFAULT 0,
    acctoutputoctets BIGINT NOT NULL DEFAULT 0,
    calledstationid VARCHAR(64),
    callingstationid VARCHAR(64),
    acctterminatecause VARCHAR(64),
    framedipaddress VARCHAR(64),
    framedprotocol VARCHAR(32)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_radacct_org_uniqueid
    ON radacct (organization_id, acctuniqueid);

CREATE INDEX IF NOT EXISTS idx_radacct_org_project_active
    ON radacct (organization_id, project_id, acctstoptime);

CREATE INDEX IF NOT EXISTS idx_radacct_org_username
    ON radacct (organization_id, LOWER(username));

-- 3. Immutable CoA / Disconnect Audit Log
CREATE TABLE IF NOT EXISTS radius_coa_logs (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
    nas_device_id UUID REFERENCES radius_nas_devices(id) ON DELETE SET NULL,
    subscription_id UUID REFERENCES subscriber_subscriptions(id) ON DELETE SET NULL,
    username VARCHAR(128) NOT NULL,
    action_type VARCHAR(32) NOT NULL,
    target_ip VARCHAR(64),
    coa_port INTEGER,
    status VARCHAR(32) NOT NULL,
    response_message TEXT,
    latency_ms INTEGER,
    triggered_by VARCHAR(150),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_radius_coa_logs_org_created
    ON radius_coa_logs (organization_id, created_at DESC);

-- 4. IPAM IP Pools & Static IP Allocations (+ Envers _aud)
CREATE TABLE IF NOT EXISTS ipam_ip_pools (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    pop_id UUID REFERENCES network_pops(id) ON DELETE SET NULL,
    name VARCHAR(128) NOT NULL,
    cidr VARCHAR(64) NOT NULL,
    gateway_ip VARCHAR(64),
    pool_type VARCHAR(32) NOT NULL DEFAULT 'PPPOE_DYNAMIC',
    vlan_id INTEGER,
    dns_primary VARCHAR(64),
    dns_secondary VARCHAR(64),
    total_usable_ips BIGINT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    notes TEXT,
    deleted_at TIMESTAMP,
    deleted_by VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT chk_ipam_pool_type CHECK (pool_type IN ('PPPOE_DYNAMIC', 'STATIC_DEDICATED', 'MANAGEMENT', 'INFRA_LOOPBACK', 'CGNAT')),
    CONSTRAINT chk_ipam_pool_vlan CHECK (vlan_id IS NULL OR (vlan_id BETWEEN 1 AND 4094))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ipam_pools_org_name
    ON ipam_ip_pools (organization_id, LOWER(name))
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ipam_pools_org_project
    ON ipam_ip_pools (organization_id, project_id, is_active)
    WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS ipam_ip_pools_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    pop_id UUID,
    name VARCHAR(128),
    cidr VARCHAR(64),
    gateway_ip VARCHAR(64),
    pool_type VARCHAR(32),
    vlan_id INTEGER,
    dns_primary VARCHAR(64),
    dns_secondary VARCHAR(64),
    total_usable_ips BIGINT,
    is_active BOOLEAN,
    notes TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

CREATE TABLE IF NOT EXISTS ipam_ip_allocations (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
    pool_id UUID NOT NULL REFERENCES ipam_ip_pools(id) ON DELETE CASCADE,
    ip_address VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'ASSIGNED',
    assigned_to_type VARCHAR(32) NOT NULL DEFAULT 'SUBSCRIBER',
    assigned_to_id UUID,
    assigned_label VARCHAR(150),
    notes TEXT,
    deleted_at TIMESTAMP,
    deleted_by VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT chk_ipam_alloc_status CHECK (status IN ('ASSIGNED', 'RESERVED', 'RELEASED')),
    CONSTRAINT chk_ipam_alloc_target CHECK (assigned_to_type IN ('SUBSCRIBER', 'OLT', 'ROUTER', 'NAS', 'SERVER', 'OTHER'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ipam_alloc_pool_ip_active
    ON ipam_ip_allocations (organization_id, pool_id, ip_address)
    WHERE deleted_at IS NULL AND status <> 'RELEASED';

CREATE INDEX IF NOT EXISTS idx_ipam_alloc_org_pool
    ON ipam_ip_allocations (organization_id, pool_id, status)
    WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS ipam_ip_allocations_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    pool_id UUID,
    ip_address VARCHAR(64),
    status VARCHAR(32),
    assigned_to_type VARCHAR(32),
    assigned_to_id UUID,
    assigned_label VARCHAR(150),
    notes TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 5. Anti-Conflict VLAN Registry per POP / Project (+ Envers _aud)
CREATE TABLE IF NOT EXISTS network_vlans (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    pop_id UUID REFERENCES network_pops(id) ON DELETE SET NULL,
    vlan_id INTEGER NOT NULL,
    name VARCHAR(128) NOT NULL,
    purpose VARCHAR(32) NOT NULL DEFAULT 'PPPOE',
    subnet_cidr VARCHAR(64),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    description TEXT,
    deleted_at TIMESTAMP,
    deleted_by VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT chk_network_vlan_range CHECK (vlan_id BETWEEN 1 AND 4094),
    CONSTRAINT chk_network_vlan_purpose CHECK (purpose IN ('PPPOE', 'MGMT_OLT', 'CORPORATE', 'VOIP', 'IPTV', 'ISOLIR', 'TRANSIT'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_network_vlans_org_proj_vid
    ON network_vlans (organization_id, project_id, vlan_id)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_network_vlans_org_proj
    ON network_vlans (organization_id, project_id, purpose)
    WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS network_vlans_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    pop_id UUID,
    vlan_id INTEGER,
    name VARCHAR(128),
    purpose VARCHAR(32),
    subnet_cidr VARCHAR(64),
    is_active BOOLEAN,
    description TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 6. OLT / ONT Real Provisioning & Telemetry Job History (+ Envers _aud)
CREATE TABLE IF NOT EXISTS ont_provisioning_jobs (
    id UUID PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    olt_id UUID NOT NULL REFERENCES olt(id) ON DELETE CASCADE,
    pon_port_id UUID REFERENCES olt_pon_ports(id) ON DELETE SET NULL,
    subscription_id UUID REFERENCES subscriber_subscriptions(id) ON DELETE SET NULL,
    customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    ont_serial VARCHAR(64) NOT NULL,
    pon_port_label VARCHAR(32),
    ont_index INTEGER,
    vlan_id INTEGER,
    line_profile VARCHAR(128),
    service_profile VARCHAR(128),
    action_type VARCHAR(32) NOT NULL DEFAULT 'PROVISION',
    status VARCHAR(32) NOT NULL DEFAULT 'DRY_RUN_GENERATED',
    rx_power_dbm NUMERIC(6, 2),
    tx_power_dbm NUMERIC(6, 2),
    distance_meters INTEGER,
    cli_script TEXT,
    gateway_response TEXT,
    executed_by VARCHAR(150),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT chk_ont_job_action CHECK (action_type IN ('PROVISION', 'REBOOT', 'SIGNAL_CHECK', 'DEPROVISION')),
    CONSTRAINT chk_ont_job_status CHECK (status IN ('SUCCESS', 'UNREACHABLE', 'FAILED', 'DRY_RUN_GENERATED'))
);

CREATE INDEX IF NOT EXISTS idx_ont_jobs_org_proj_created
    ON ont_provisioning_jobs (organization_id, project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ont_jobs_serial
    ON ont_provisioning_jobs (organization_id, ont_serial);

CREATE TABLE IF NOT EXISTS ont_provisioning_jobs_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    olt_id UUID,
    pon_port_id UUID,
    subscription_id UUID,
    customer_id UUID,
    ont_serial VARCHAR(64),
    pon_port_label VARCHAR(32),
    ont_index INTEGER,
    vlan_id INTEGER,
    line_profile VARCHAR(128),
    service_profile VARCHAR(128),
    action_type VARCHAR(32),
    status VARCHAR(32),
    rx_power_dbm NUMERIC(6, 2),
    tx_power_dbm NUMERIC(6, 2),
    distance_meters INTEGER,
    cli_script TEXT,
    gateway_response TEXT,
    executed_by VARCHAR(150),
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 7. Register Granular TENANT PBAC Permissions (Strict Scope Air-Gap — ZERO SYSTEM leakage)
INSERT INTO permissions (code, name, module, scope)
VALUES
    ('radius.view',        'View RADIUS NAS Devices, PPPoE Profiles & Active Sessions', 'network', 'TENANT'),
    ('radius.manage',      'Manage RADIUS NAS Devices, WireGuard Tunnels & Profiles',   'network', 'TENANT'),
    ('radius.coa.execute', 'Execute Live RADIUS CoA & PPPoE Session Disconnect',        'network', 'TENANT'),
    ('ipam.manage',        'Manage IPAM CIDR Pools, Static IP Allocations & VLANs',     'network', 'TENANT'),
    ('olt.provision',      'Provision & Deprovision Subscriber ONT on OLT Hardware',    'network', 'TENANT'),
    ('olt.reboot',         'Execute Remote ONT Reboot & Optical Diagnostics on OLT',    'network', 'TENANT')
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    module = EXCLUDED.module,
    scope = EXCLUDED.scope;

-- Map to Core Locked TENANT roles: admin + noc get full network/RADIUS/OLT control; technician gets view + provision/reboot; viewer gets radius.view
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('radius.view', 'radius.manage', 'radius.coa.execute', 'ipam.manage', 'olt.provision', 'olt.reboot')
WHERE r.name IN ('admin', 'noc') AND r.scope = 'TENANT' AND r.is_system_role = true
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('radius.view', 'olt.provision', 'olt.reboot')
WHERE r.name = 'technician' AND r.scope = 'TENANT' AND r.is_system_role = true
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('radius.view')
WHERE r.name = 'viewer' AND r.scope = 'TENANT' AND r.is_system_role = true
ON CONFLICT DO NOTHING;

-- 8. Register Marketplace SKU: PKG_RADIUS_AAA_PRO (Multi-Tenant RADIUS/PPPoE & CoA Engine)
INSERT INTO platform_packages (
    id, code, name, category, billing_type, price_monthly, min_plan_tier,
    prerequisite_codes, conflict_codes, feature_key, quota_delta_json, metadata_json,
    is_published, icon_name, badge_label, sort_order, lifecycle_status, included_in_tiers,
    created_by, updated_by
)
VALUES (
    gen_random_uuid(),
    'PKG_RADIUS_AAA_PRO',
    'Multi-Tenant RADIUS AAA, PPPoE & Auto-Isolir CoA Engine',
    'TELEMETRY',
    'RECURRING_MONTHLY',
    650000.00,
    'STARTER',
    '[]'::jsonb,
    '[]'::jsonb,
    'feature.network.radius_aaa',
    '{}'::jsonb,
    '{"description": "WireGuard-isolated multi-tenant RFC 2865/2866/5176 RADIUS server, 1-click MikroTik RouterOS v7 BNG script generator, live PPPoE session accounting, and <10s automated CoA isolation/reconnect linked to Customer Billing."}'::jsonb,
    true,
    'Radio',
    'ISP CORE',
    13,
    'PUBLISHED',
    '["PRO", "ENTERPRISE"]'::jsonb,
    'SYSTEM_MIGRATION_V102',
    'SYSTEM_MIGRATION_V102'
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
    updated_by = 'SYSTEM_MIGRATION_V102';
