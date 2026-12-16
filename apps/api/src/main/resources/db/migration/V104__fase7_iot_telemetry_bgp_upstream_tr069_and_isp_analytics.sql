-- ============================================================================
-- Flyway V104: Fase 7 — POP Power/Rectifier & Smart ODC IoT Telemetry,
--              Upstream Transit / BGP Peering Monitor, BYO GenieACS TR-069,
--              & Executive ISP Intelligence (ADR-0038 / RFC-004)
-- ============================================================================

-- 1. IoT Telemetry Devices (POP Power/Rectifier/UPS/Genset & ODC Door/Flood Sensors)
CREATE TABLE IF NOT EXISTS iot_telemetry_devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    asset_type VARCHAR(16) NOT NULL, -- POP | ODC
    asset_id UUID NOT NULL,
    asset_code VARCHAR(120) NOT NULL,
    device_code VARCHAR(80) NOT NULL,
    name VARCHAR(160) NOT NULL,
    sensor_kind VARCHAR(32) NOT NULL DEFAULT 'POP_POWER_RECTIFIER', -- POP_POWER_RECTIFIER | ODC_DOOR_FLOOD | RACK_ENVIRONMENT
    ingest_token_hash VARCHAR(64) NOT NULL,
    ingest_token_prefix VARCHAR(16) NOT NULL,
    snmp_host VARCHAR(120),
    snmp_port INTEGER NOT NULL DEFAULT 161,
    snmp_community_enc TEXT,
    status VARCHAR(24) NOT NULL DEFAULT 'UNPOLLED', -- ONLINE | ALARM | OFFLINE | UNPOLLED
    ac_power_present BOOLEAN,
    dc_voltage_v NUMERIC(6, 2),
    battery_soc_pct NUMERIC(5, 2),
    genset_running BOOLEAN,
    temperature_c NUMERIC(5, 2),
    humidity_pct NUMERIC(5, 2),
    door_open BOOLEAN,
    water_flood_detected BOOLEAN,
    last_alarm_message TEXT,
    last_seen_at TIMESTAMP,
    notes TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT uq_iot_device_org_code UNIQUE (organization_id, device_code),
    CONSTRAINT uq_iot_device_token_hash UNIQUE (ingest_token_hash),
    CONSTRAINT chk_iot_asset_type CHECK (asset_type IN ('POP', 'ODC')),
    CONSTRAINT chk_iot_sensor_kind CHECK (sensor_kind IN ('POP_POWER_RECTIFIER', 'ODC_DOOR_FLOOD', 'RACK_ENVIRONMENT')),
    CONSTRAINT chk_iot_status CHECK (status IN ('ONLINE', 'ALARM', 'OFFLINE', 'UNPOLLED'))
);

CREATE INDEX IF NOT EXISTS idx_iot_devices_org_proj
    ON iot_telemetry_devices (organization_id, project_id, asset_type);
CREATE INDEX IF NOT EXISTS idx_iot_devices_asset
    ON iot_telemetry_devices (organization_id, asset_type, asset_id);

CREATE TABLE IF NOT EXISTS iot_telemetry_devices_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    asset_type VARCHAR(16),
    asset_id UUID,
    asset_code VARCHAR(120),
    device_code VARCHAR(80),
    name VARCHAR(160),
    sensor_kind VARCHAR(32),
    ingest_token_hash VARCHAR(64),
    ingest_token_prefix VARCHAR(16),
    snmp_host VARCHAR(120),
    snmp_port INTEGER,
    snmp_community_enc TEXT,
    status VARCHAR(24),
    ac_power_present BOOLEAN,
    dc_voltage_v NUMERIC(6, 2),
    battery_soc_pct NUMERIC(5, 2),
    genset_running BOOLEAN,
    temperature_c NUMERIC(5, 2),
    humidity_pct NUMERIC(5, 2),
    door_open BOOLEAN,
    water_flood_detected BOOLEAN,
    last_alarm_message TEXT,
    last_seen_at TIMESTAMP,
    notes TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 2. IoT Telemetry Readings (Immutable Time-Series Log)
CREATE TABLE IF NOT EXISTS iot_telemetry_readings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    device_id UUID NOT NULL REFERENCES iot_telemetry_devices(id) ON DELETE CASCADE,
    source VARCHAR(24) NOT NULL DEFAULT 'WEBHOOK', -- WEBHOOK | SNMP_POLL
    severity VARCHAR(16) NOT NULL DEFAULT 'NORMAL', -- NORMAL | WARNING | CRITICAL
    ac_power_present BOOLEAN,
    dc_voltage_v NUMERIC(6, 2),
    battery_soc_pct NUMERIC(5, 2),
    genset_running BOOLEAN,
    temperature_c NUMERIC(5, 2),
    humidity_pct NUMERIC(5, 2),
    door_open BOOLEAN,
    water_flood_detected BOOLEAN,
    alert_message TEXT,
    recorded_at TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_iot_reading_source CHECK (source IN ('WEBHOOK', 'SNMP_POLL')),
    CONSTRAINT chk_iot_reading_severity CHECK (severity IN ('NORMAL', 'WARNING', 'CRITICAL'))
);

CREATE INDEX IF NOT EXISTS idx_iot_readings_org_dev_time
    ON iot_telemetry_readings (organization_id, device_id, recorded_at DESC);

-- 3. Upstream Transit / BGP Peering Registry & Live Capacity Telemetry
CREATE TABLE IF NOT EXISTS upstream_bgp_peers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    pop_id UUID REFERENCES network_pops(id) ON DELETE SET NULL,
    provider_name VARCHAR(160) NOT NULL,
    peer_type VARCHAR(24) NOT NULL DEFAULT 'IP_TRANSIT', -- IP_TRANSIT | IX_PEERING | PNI | CDN_CACHE
    local_asn INTEGER NOT NULL,
    remote_asn INTEGER NOT NULL,
    peer_ip VARCHAR(64) NOT NULL,
    router_ip VARCHAR(64),
    snmp_port INTEGER NOT NULL DEFAULT 161,
    snmp_community_enc TEXT,
    interface_index INTEGER,
    committed_capacity_mbps INTEGER NOT NULL DEFAULT 1000,
    burst_capacity_mbps INTEGER,
    monthly_cost_idr NUMERIC(15, 2) NOT NULL DEFAULT 0,
    sla_target_percent NUMERIC(5, 2) NOT NULL DEFAULT 99.90,
    bgp_state VARCHAR(24) NOT NULL DEFAULT 'UNPOLLED', -- ESTABLISHED | ACTIVE | IDLE | DOWN | UNREACHABLE | UNPOLLED
    rx_mbps NUMERIC(10, 2) NOT NULL DEFAULT 0,
    tx_mbps NUMERIC(10, 2) NOT NULL DEFAULT 0,
    latency_ms NUMERIC(8, 2),
    packet_loss_pct NUMERIC(5, 2),
    prefixes_received INTEGER,
    last_error_message TEXT,
    last_polled_at TIMESTAMP,
    contract_end_date DATE,
    notes TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT uq_upstream_bgp_org_peer_ip UNIQUE (organization_id, peer_ip, remote_asn),
    CONSTRAINT chk_upstream_peer_type CHECK (peer_type IN ('IP_TRANSIT', 'IX_PEERING', 'PNI', 'CDN_CACHE')),
    CONSTRAINT chk_upstream_bgp_state CHECK (bgp_state IN ('ESTABLISHED', 'ACTIVE', 'IDLE', 'DOWN', 'UNREACHABLE', 'UNPOLLED')),
    CONSTRAINT chk_upstream_capacity_pos CHECK (committed_capacity_mbps > 0),
    CONSTRAINT chk_upstream_cost_nonneg CHECK (monthly_cost_idr >= 0)
);

CREATE INDEX IF NOT EXISTS idx_upstream_bgp_org
    ON upstream_bgp_peers (organization_id, peer_type);

CREATE TABLE IF NOT EXISTS upstream_bgp_peers_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    pop_id UUID,
    provider_name VARCHAR(160),
    peer_type VARCHAR(24),
    local_asn INTEGER,
    remote_asn INTEGER,
    peer_ip VARCHAR(64),
    router_ip VARCHAR(64),
    snmp_port INTEGER,
    snmp_community_enc TEXT,
    interface_index INTEGER,
    committed_capacity_mbps INTEGER,
    burst_capacity_mbps INTEGER,
    monthly_cost_idr NUMERIC(15, 2),
    sla_target_percent NUMERIC(5, 2),
    bgp_state VARCHAR(24),
    rx_mbps NUMERIC(10, 2),
    tx_mbps NUMERIC(10, 2),
    latency_ms NUMERIC(8, 2),
    packet_loss_pct NUMERIC(5, 2),
    prefixes_received INTEGER,
    last_error_message TEXT,
    last_polled_at TIMESTAMP,
    contract_end_date DATE,
    notes TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 4. BYO Tenant TR-069 / CWMP (GenieACS) Configuration
CREATE TABLE IF NOT EXISTS tenant_acs_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
    acs_provider VARCHAR(32) NOT NULL DEFAULT 'GENIEACS', -- GENIEACS | GENERIC_CWMP
    nbi_base_url VARCHAR(255),
    cwmp_acs_url VARCHAR(255),
    api_key_enc TEXT,
    conn_req_username VARCHAR(120),
    conn_req_password_enc TEXT,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    last_tested_at TIMESTAMP,
    last_test_status VARCHAR(32),
    last_test_message TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT chk_acs_provider CHECK (acs_provider IN ('GENIEACS', 'GENERIC_CWMP'))
);

CREATE TABLE IF NOT EXISTS tenant_acs_configs_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    acs_provider VARCHAR(32),
    nbi_base_url VARCHAR(255),
    cwmp_acs_url VARCHAR(255),
    api_key_enc TEXT,
    conn_req_username VARCHAR(120),
    conn_req_password_enc TEXT,
    enabled BOOLEAN,
    last_tested_at TIMESTAMP,
    last_test_status VARCHAR(32),
    last_test_message TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 5. Immutable TR-069 / CWMP Remote Command Audit Trail
CREATE TABLE IF NOT EXISTS cpe_acs_command_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    ont_serial_number VARCHAR(120) NOT NULL,
    customer_id UUID,
    subscription_id UUID,
    command_type VARCHAR(32) NOT NULL, -- DIAGNOSTIC_REFRESH | REBOOT_ONT | SET_WIFI | FIRMWARE_UPGRADE | FACTORY_RESET
    status VARCHAR(32) NOT NULL, -- SUCCESS | QUEUED | UNCONFIGURED | FAILED
    request_summary TEXT,
    response_summary TEXT,
    actor_name VARCHAR(255),
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_acs_cmd_type CHECK (command_type IN ('DIAGNOSTIC_REFRESH', 'REBOOT_ONT', 'SET_WIFI', 'FIRMWARE_UPGRADE', 'FACTORY_RESET')),
    CONSTRAINT chk_acs_cmd_status CHECK (status IN ('SUCCESS', 'QUEUED', 'UNCONFIGURED', 'FAILED'))
);

CREATE INDEX IF NOT EXISTS idx_cpe_acs_logs_org_time
    ON cpe_acs_command_logs (organization_id, created_at DESC);

-- 6. Granular TENANT PBAC Permissions (Strict Scope Air-Gap — 0 SYSTEM Leakage)
INSERT INTO permissions (code, name, module, scope)
VALUES
    ('iot.view',                'View POP Power & Smart ODC IoT Telemetry Sensors & Alarms',  'network',   'TENANT'),
    ('iot.manage',              'Register, Poll & Manage POP/ODC IoT Telemetry Sensors',      'network',   'TENANT'),
    ('network.upstream.view',   'View Upstream Transit, BGP Peering & Capacity Telemetry',    'network',   'TENANT'),
    ('network.upstream.manage', 'Manage Upstream Transit / BGP Peers & Trigger SNMP Probes',  'network',   'TENANT'),
    ('cpe.acs.view',            'View TR-069 / GenieACS Configuration & CPE Command Audit',   'network',   'TENANT'),
    ('cpe.acs.execute',         'Configure BYO GenieACS & Execute Remote ONT TR-069 Actions', 'network',   'TENANT'),
    ('analytics.view',          'View Executive ISP Intelligence (MRR, ARPU, Take-Up, SLA)',  'analytics', 'TENANT')
ON CONFLICT (code) DO UPDATE
SET name = EXCLUDED.name,
    module = EXCLUDED.module,
    scope = EXCLUDED.scope;

-- Map to Core Locked TENANT roles: admin + noc get all 7; technician gets view + cpe.acs.execute; viewer gets view-only
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'iot.view', 'iot.manage',
    'network.upstream.view', 'network.upstream.manage',
    'cpe.acs.view', 'cpe.acs.execute',
    'analytics.view'
)
WHERE r.name IN ('admin', 'noc') AND r.scope = 'TENANT' AND r.is_system_role = true
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('iot.view', 'network.upstream.view', 'cpe.acs.view', 'cpe.acs.execute', 'analytics.view')
WHERE r.name = 'technician' AND r.scope = 'TENANT' AND r.is_system_role = true
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('iot.view', 'network.upstream.view', 'cpe.acs.view', 'analytics.view')
WHERE r.name = 'viewer' AND r.scope = 'TENANT' AND r.is_system_role = true
ON CONFLICT DO NOTHING;

-- 7. Promote PKG_IOT_ODC_GUARD (Existing DRAFT -> PUBLISHED) & Register PKG_BGP_UPSTREAM_SLA + PKG_ACS_TR069_REMOTE
UPDATE platform_packages
SET name = 'POP Power/Rectifier & Smart ODC IoT Telemetry Pack',
    metadata_json = '{"description": "Real-time POP power & environment telemetry (PLN AC status, 48V DC rectifier voltage, battery SoC, genset, rack temp) plus ODC door microswitch & flood alerts via Go gateway-iot (Webhook + SNMP)."}'::jsonb,
    is_published = true,
    lifecycle_status = 'PUBLISHED',
    included_in_tiers = '["ENTERPRISE"]'::jsonb,
    updated_at = NOW(),
    updated_by = 'SYSTEM_MIGRATION_V104'
WHERE code = 'PKG_IOT_ODC_GUARD';

INSERT INTO platform_packages (
    id, code, name, category, billing_type, price_monthly, min_plan_tier,
    prerequisite_codes, conflict_codes, feature_key, quota_delta_json, metadata_json,
    is_published, icon_name, badge_label, sort_order, lifecycle_status, included_in_tiers,
    created_by, updated_by
)
VALUES
    (
        gen_random_uuid(),
        'PKG_BGP_UPSTREAM_SLA',
        'Upstream Transit / BGP Peering & Capacity SLA Monitor',
        'TELEMETRY',
        'RECURRING_MONTHLY',
        950000.00,
        'PRO',
        '[]'::jsonb,
        '[]'::jsonb,
        'feature.network.bgp_sla',
        '{}'::jsonb,
        '{"description": "Monitor ISP upstream IP transit, IIX/OpenIXP peering & PNI links with live RFC 4273 BGP4-MIB / IF-MIB SNMP probes, committed vs burst capacity tracking, latency monitoring, and monthly transit cost margin analytics."}'::jsonb,
        true,
        'Globe',
        'BACKBONE SLA',
        15,
        'PUBLISHED',
        '["ENTERPRISE"]'::jsonb,
        'SYSTEM_MIGRATION_V104',
        'SYSTEM_MIGRATION_V104'
    ),
    (
        gen_random_uuid(),
        'PKG_ACS_TR069_REMOTE',
        'TR-069 / CWMP Remote CPE & GenieACS Management Bridge',
        'TELEMETRY',
        'RECURRING_MONTHLY',
        1100000.00,
        'PRO',
        '[]'::jsonb,
        '[]'::jsonb,
        'feature.cpe.tr069_acs',
        '{}'::jsonb,
        '{"description": "Tenant-isolated BYO GenieACS / CWMP bridge for remote ONT diagnostics, Wi-Fi SSID/password updates, remote reboot, and immutable TR-069 command audit logs directly linked to subscriber contracts."}'::jsonb,
        true,
        'Wifi',
        'REMOTE CPE',
        16,
        'PUBLISHED',
        '["ENTERPRISE"]'::jsonb,
        'SYSTEM_MIGRATION_V104',
        'SYSTEM_MIGRATION_V104'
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
    updated_by = 'SYSTEM_MIGRATION_V104';
