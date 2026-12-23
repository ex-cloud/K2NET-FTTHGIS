-- ============================================================================
-- V118: Wave 6 Marketplace V2 — PKG_HYBRID_EDGE_AGENT
-- On-Premise Edge Poller & WireGuard Tunnel Agent (Dual-Mode HTTPS + WG 10.201/16)
-- ADR-0042: Zero-Trust SHA-256 X-Edge-Token + FOR UPDATE SKIP LOCKED Job Queue
-- ============================================================================

-- 1. Hybrid Edge Agents Registry (Tenant-Scoped On-Premise Daemons)
CREATE TABLE IF NOT EXISTS hybrid_edge_agents (
    id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id           UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id                UUID         REFERENCES projects(id) ON DELETE SET NULL,
    pop_id                    UUID         REFERENCES network_pops(id) ON DELETE SET NULL,
    name                      VARCHAR(140) NOT NULL,
    agent_code                VARCHAR(64)  NOT NULL,
    deployment_mode           VARCHAR(32)  NOT NULL DEFAULT 'HYBRID',
    status                    VARCHAR(32)  NOT NULL DEFAULT 'PENDING_ENROLLMENT',
    token_hash                VARCHAR(128) NOT NULL UNIQUE,
    token_prefix              VARCHAR(24)  NOT NULL,
    wireguard_ip              VARCHAR(64)  NOT NULL UNIQUE,
    wireguard_public_key      VARCHAR(128),
    wireguard_private_key_enc TEXT,
    wireguard_server_pubkey   VARCHAR(128),
    wireguard_endpoint        VARCHAR(160),
    allowed_local_cidrs       VARCHAR(512) NOT NULL DEFAULT '10.0.0.0/8,172.16.0.0/12,192.168.0.0/16',
    agent_version             VARCHAR(48),
    host_os                   VARCHAR(48),
    host_arch                 VARCHAR(32),
    local_ip                  VARCHAR(64),
    cpu_percent               DOUBLE PRECISION,
    memory_mb                 INTEGER,
    reachable_olts_count      INTEGER      NOT NULL DEFAULT 0,
    tunnel_latency_ms         INTEGER,
    last_heartbeat_at         TIMESTAMP,
    notes                     TEXT,
    version                   BIGINT       NOT NULL DEFAULT 0,
    created_by                VARCHAR(120),
    updated_by                VARCHAR(120),
    created_at                TIMESTAMP    NOT NULL DEFAULT NOW(),
    updated_at                TIMESTAMP    NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_hybrid_edge_agents_org_code UNIQUE (organization_id, agent_code)
);

CREATE INDEX IF NOT EXISTS idx_hybrid_edge_agents_org_status
    ON hybrid_edge_agents (organization_id, status);
CREATE INDEX IF NOT EXISTS idx_hybrid_edge_agents_org_project
    ON hybrid_edge_agents (organization_id, project_id);

-- Hibernate Envers Audit Table for hybrid_edge_agents
CREATE TABLE IF NOT EXISTS hybrid_edge_agents_aud (
    id                        UUID    NOT NULL,
    rev                       INTEGER NOT NULL REFERENCES revinfo(id),
    revtype                   SMALLINT,
    organization_id           UUID,
    project_id                UUID,
    pop_id                    UUID,
    name                      VARCHAR(140),
    agent_code                VARCHAR(64),
    deployment_mode           VARCHAR(32),
    status                    VARCHAR(32),
    token_hash                VARCHAR(128),
    token_prefix              VARCHAR(24),
    wireguard_ip              VARCHAR(64),
    wireguard_public_key      VARCHAR(128),
    wireguard_private_key_enc TEXT,
    wireguard_server_pubkey   VARCHAR(128),
    wireguard_endpoint        VARCHAR(160),
    allowed_local_cidrs       VARCHAR(512),
    agent_version             VARCHAR(48),
    host_os                   VARCHAR(48),
    host_arch                 VARCHAR(32),
    local_ip                  VARCHAR(64),
    cpu_percent               DOUBLE PRECISION,
    memory_mb                 INTEGER,
    reachable_olts_count      INTEGER,
    tunnel_latency_ms         INTEGER,
    last_heartbeat_at         TIMESTAMP,
    notes                     TEXT,
    version                   BIGINT,
    created_by                VARCHAR(120),
    updated_by                VARCHAR(120),
    created_at                TIMESTAMP,
    updated_at                TIMESTAMP,
    PRIMARY KEY (id, rev)
);

-- 2. Remote Diagnostic & Telemetry Job Queue for Edge Agents (Anti-Race Condition)
CREATE TABLE IF NOT EXISTS edge_agent_jobs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    agent_id        UUID         NOT NULL REFERENCES hybrid_edge_agents(id) ON DELETE CASCADE,
    project_id      UUID         REFERENCES projects(id) ON DELETE SET NULL,
    job_type        VARCHAR(48)  NOT NULL,
    target_host     VARCHAR(160),
    target_port     INTEGER,
    payload_json    TEXT,
    status          VARCHAR(32)  NOT NULL DEFAULT 'QUEUED',
    result_json     TEXT,
    error_message   TEXT,
    latency_ms      INTEGER,
    requested_by    VARCHAR(120),
    claimed_at      TIMESTAMP,
    completed_at    TIMESTAMP,
    expires_at      TIMESTAMP    NOT NULL DEFAULT (NOW() + INTERVAL '15 minutes'),
    version         BIGINT       NOT NULL DEFAULT 0,
    created_at      TIMESTAMP    NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMP    NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_edge_agent_jobs_agent_status
    ON edge_agent_jobs (agent_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_edge_agent_jobs_org_created
    ON edge_agent_jobs (organization_id, created_at DESC);

-- Hibernate Envers Audit Table for edge_agent_jobs
CREATE TABLE IF NOT EXISTS edge_agent_jobs_aud (
    id              UUID    NOT NULL,
    rev             INTEGER NOT NULL REFERENCES revinfo(id),
    revtype         SMALLINT,
    organization_id UUID,
    agent_id        UUID,
    project_id      UUID,
    job_type        VARCHAR(48),
    target_host     VARCHAR(160),
    target_port     INTEGER,
    payload_json    TEXT,
    status          VARCHAR(32),
    result_json     TEXT,
    error_message   TEXT,
    latency_ms      INTEGER,
    requested_by    VARCHAR(120),
    claimed_at      TIMESTAMP,
    completed_at    TIMESTAMP,
    expires_at      TIMESTAMP,
    version         BIGINT,
    created_at      TIMESTAMP,
    updated_at      TIMESTAMP,
    PRIMARY KEY (id, rev)
);

-- 3. Granular PBAC Permissions (Strictly TENANT Scope — Scope Air-Gap Compliant)
INSERT INTO permissions (code, name, module, scope)
VALUES
    ('edge.agent.view',   'View Hybrid Edge Agents, Tunnel Health & Remote Jobs',      'network', 'TENANT'),
    ('edge.agent.manage', 'Enroll, Rotate Token, Revoke & Dispatch Edge Agent Jobs',   'network', 'TENANT')
ON CONFLICT (code) DO UPDATE
SET name   = EXCLUDED.name,
    module = EXCLUDED.module,
    scope  = EXCLUDED.scope;

-- Map permissions to core TENANT roles (strictly scope = 'TENANT', zero SYSTEM leakage)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('edge.agent.view', 'edge.agent.manage')
WHERE r.scope = 'TENANT'
  AND LOWER(r.name) IN ('admin', 'noc')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'edge.agent.view'
WHERE r.scope = 'TENANT'
  AND LOWER(r.name) IN ('technician', 'viewer')
ON CONFLICT DO NOTHING;

-- 4. Commercial Marketplace Catalog Registration (SKU #30: PKG_HYBRID_EDGE_AGENT)
INSERT INTO platform_packages (
    id,
    code,
    name,
    category,
    billing_type,
    price_monthly,
    min_plan_tier,
    prerequisite_codes,
    conflict_codes,
    feature_key,
    quota_delta_json,
    metadata_json,
    is_published,
    icon_name,
    badge_label,
    sort_order,
    lifecycle_status,
    included_in_tiers,
    created_by,
    updated_by
)
VALUES (
    gen_random_uuid(),
    'PKG_HYBRID_EDGE_AGENT',
    'On-Premise Edge Poller & WireGuard Tunnel Agent',
    'TELEMETRY',
    'RECURRING_MONTHLY',
    900000.00,
    'STARTER',
    '[]'::jsonb,
    '[]'::jsonb,
    'feature.network.edge_agent',
    '{}'::jsonb,
    '{"description": "Deploy lightweight Go on-premise edge agents inside ISP POP networks behind NAT/CGNAT without public IPs. Supports outbound HTTPS SNMP OLT polling, local TCP/RADIUS CoA bridging, and 1-click Curve25519 WireGuard tunnels."}'::jsonb,
    TRUE,
    'Cpu',
    'HYBRID EDGE',
    17,
    'PUBLISHED',
    '["ENTERPRISE"]'::jsonb,
    'SYSTEM_MIGRATION_V118',
    'SYSTEM_MIGRATION_V118'
)
ON CONFLICT (code) DO UPDATE
SET name               = EXCLUDED.name,
    category           = EXCLUDED.category,
    billing_type       = EXCLUDED.billing_type,
    price_monthly      = EXCLUDED.price_monthly,
    min_plan_tier      = EXCLUDED.min_plan_tier,
    prerequisite_codes = EXCLUDED.prerequisite_codes,
    conflict_codes     = EXCLUDED.conflict_codes,
    feature_key        = EXCLUDED.feature_key,
    quota_delta_json   = EXCLUDED.quota_delta_json,
    metadata_json      = EXCLUDED.metadata_json,
    is_published       = EXCLUDED.is_published,
    icon_name          = EXCLUDED.icon_name,
    badge_label        = EXCLUDED.badge_label,
    sort_order         = EXCLUDED.sort_order,
    lifecycle_status   = EXCLUDED.lifecycle_status,
    included_in_tiers  = EXCLUDED.included_in_tiers,
    updated_at         = NOW(),
    updated_by         = 'SYSTEM_MIGRATION_V118';
