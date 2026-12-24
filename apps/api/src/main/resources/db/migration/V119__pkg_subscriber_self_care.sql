-- ============================================================================
-- V119: Wave 7 Marketplace V2 — PKG_SUBSCRIBER_SELF_CARE
-- Customer Self-Care Portal (Zero-Trust Magic-Link & WA OTP) & Interactive WA Bot
-- ADR-0043: 3 Envers-Audited Tables + TENANT PBAC + SKU #31 Registration
-- ============================================================================

-- 1. Tenant Self-Care Portal & WhatsApp Bot Configuration
CREATE TABLE IF NOT EXISTS tenant_self_care_configs (
    id                            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id               UUID         NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
    portal_enabled                BOOLEAN      NOT NULL DEFAULT TRUE,
    wa_bot_enabled                BOOLEAN      NOT NULL DEFAULT TRUE,
    allow_self_ticket             BOOLEAN      NOT NULL DEFAULT TRUE,
    allow_outage_radar            BOOLEAN      NOT NULL DEFAULT TRUE,
    allow_online_payment          BOOLEAN      NOT NULL DEFAULT TRUE,
    max_open_tickets_per_customer INTEGER      NOT NULL DEFAULT 3,
    session_ttl_hours             INTEGER      NOT NULL DEFAULT 24,
    magic_link_ttl_hours          INTEGER      NOT NULL DEFAULT 168,
    welcome_message               TEXT,
    support_hotline               VARCHAR(64),
    custom_portal_banner          VARCHAR(280),
    wa_bot_commands_json          JSONB        NOT NULL DEFAULT '["MENU","TAGIHAN","BAYAR","GANGGUAN","TIKET","STATUS"]'::jsonb,
    version                       BIGINT       NOT NULL DEFAULT 0,
    created_by                    VARCHAR(120),
    updated_by                    VARCHAR(120),
    created_at                    TIMESTAMP    NOT NULL DEFAULT NOW(),
    updated_at                    TIMESTAMP    NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tenant_self_care_configs_aud (
    id                            UUID    NOT NULL,
    rev                           INTEGER NOT NULL REFERENCES revinfo(id),
    revtype                       SMALLINT,
    organization_id               UUID,
    portal_enabled                BOOLEAN,
    wa_bot_enabled                BOOLEAN,
    allow_self_ticket             BOOLEAN,
    allow_outage_radar            BOOLEAN,
    allow_online_payment          BOOLEAN,
    max_open_tickets_per_customer INTEGER,
    session_ttl_hours             INTEGER,
    magic_link_ttl_hours          INTEGER,
    welcome_message               TEXT,
    support_hotline               VARCHAR(64),
    custom_portal_banner          VARCHAR(280),
    wa_bot_commands_json          JSONB,
    version                       BIGINT,
    created_by                    VARCHAR(120),
    updated_by                    VARCHAR(120),
    created_at                    TIMESTAMP,
    updated_at                    TIMESTAMP,
    PRIMARY KEY (id, rev)
);

-- 2. Subscriber Self-Care Portal Sessions & Magic Links (SHA-256 Token Hash Only)
CREATE TABLE IF NOT EXISTS subscriber_portal_sessions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    customer_id     UUID         NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    token_hash      VARCHAR(128) NOT NULL UNIQUE,
    token_prefix    VARCHAR(24)  NOT NULL,
    auth_method     VARCHAR(32)  NOT NULL DEFAULT 'MAGIC_LINK',
    issued_by       VARCHAR(120),
    client_ip       VARCHAR(64),
    user_agent      VARCHAR(255),
    expires_at      TIMESTAMP    NOT NULL,
    revoked_at      TIMESTAMP,
    revoked_by      VARCHAR(120),
    last_seen_at    TIMESTAMP,
    version         BIGINT       NOT NULL DEFAULT 0,
    created_at      TIMESTAMP    NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMP    NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sub_portal_sessions_org_cust
    ON subscriber_portal_sessions (organization_id, customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sub_portal_sessions_org_active
    ON subscriber_portal_sessions (organization_id, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS subscriber_portal_sessions_aud (
    id              UUID    NOT NULL,
    rev             INTEGER NOT NULL REFERENCES revinfo(id),
    revtype         SMALLINT,
    organization_id UUID,
    customer_id     UUID,
    token_hash      VARCHAR(128),
    token_prefix    VARCHAR(24),
    auth_method     VARCHAR(32),
    issued_by       VARCHAR(120),
    client_ip       VARCHAR(64),
    user_agent      VARCHAR(255),
    expires_at      TIMESTAMP,
    revoked_at      TIMESTAMP,
    revoked_by      VARCHAR(120),
    last_seen_at    TIMESTAMP,
    version         BIGINT,
    created_at      TIMESTAMP,
    updated_at      TIMESTAMP,
    PRIMARY KEY (id, rev)
);

-- 3. WhatsApp Interactive Bot Interaction Logs (Audit + wamid Idempotency)
CREATE TABLE IF NOT EXISTS wa_bot_interaction_logs (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id     UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    customer_id         UUID         REFERENCES customers(id) ON DELETE SET NULL,
    wa_message_id       VARCHAR(160),
    direction           VARCHAR(16)  NOT NULL DEFAULT 'INBOUND',
    channel             VARCHAR(24)  NOT NULL DEFAULT 'WHATSAPP',
    sender_phone_masked VARCHAR(64)  NOT NULL,
    command_key         VARCHAR(32)  NOT NULL,
    inbound_preview     VARCHAR(500),
    reply_preview       TEXT,
    linked_task_id      UUID         REFERENCES tasks(id) ON DELETE SET NULL,
    processing_ms       INTEGER      NOT NULL DEFAULT 0,
    status              VARCHAR(32)  NOT NULL DEFAULT 'REPLIED',
    error_message       TEXT,
    created_at          TIMESTAMP    NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMP    NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_wa_bot_logs_org_wamid
    ON wa_bot_interaction_logs (organization_id, wa_message_id)
    WHERE wa_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_wa_bot_logs_org_created
    ON wa_bot_interaction_logs (organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS wa_bot_interaction_logs_aud (
    id                  UUID    NOT NULL,
    rev                 INTEGER NOT NULL REFERENCES revinfo(id),
    revtype             SMALLINT,
    organization_id     UUID,
    customer_id         UUID,
    wa_message_id       VARCHAR(160),
    direction           VARCHAR(16),
    channel             VARCHAR(24),
    sender_phone_masked VARCHAR(64),
    command_key         VARCHAR(32),
    inbound_preview     VARCHAR(500),
    reply_preview       TEXT,
    linked_task_id      UUID,
    processing_ms       INTEGER,
    status              VARCHAR(32),
    error_message       TEXT,
    created_at          TIMESTAMP,
    updated_at          TIMESTAMP,
    PRIMARY KEY (id, rev)
);

-- 4. Granular PBAC Permissions (Strictly TENANT Scope — Scope Air-Gap Compliant)
INSERT INTO permissions (code, name, module, scope)
VALUES
    ('selfcare.view',   'View Subscriber Self-Care Portal, Sessions & WhatsApp Bot Logs',        'billing', 'TENANT'),
    ('selfcare.manage', 'Manage Subscriber Self-Care Portal, Issue Magic Links & WA Bot Config', 'billing', 'TENANT')
ON CONFLICT (code) DO UPDATE
SET name   = EXCLUDED.name,
    module = EXCLUDED.module,
    scope  = EXCLUDED.scope;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('selfcare.view', 'selfcare.manage')
WHERE r.scope = 'TENANT'
  AND LOWER(r.name) IN ('admin', 'noc')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'selfcare.view'
WHERE r.scope = 'TENANT'
  AND LOWER(r.name) IN ('technician', 'viewer')
ON CONFLICT DO NOTHING;

-- 5. Commercial Marketplace Catalog Registration (SKU #31: PKG_SUBSCRIBER_SELF_CARE)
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
    'PKG_SUBSCRIBER_SELF_CARE',
    'Customer Self-Care Portal & WhatsApp Bot',
    'BILLING_FINANCE',
    'RECURRING_MONTHLY',
    850000.00,
    'PRO',
    '[]'::jsonb,
    '[]'::jsonb,
    'feature.bss.subscriber_self_care',
    '{}'::jsonb,
    '{"description": "White-label subscriber self-care web portal (/portal/<slug>) and interactive WhatsApp Cloud API bot (MENU, TAGIHAN, BAYAR, GANGGUAN, TIKET, STATUS) with zero-trust magic links, OTP login, online checkout, live Outage Radar, and automated NOC trouble ticket creation."}'::jsonb,
    TRUE,
    'MessageSquare',
    'SELF-CARE BOT',
    18,
    'PUBLISHED',
    '["ENTERPRISE"]'::jsonb,
    'SYSTEM_MIGRATION_V119',
    'SYSTEM_MIGRATION_V119'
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
    updated_by         = 'SYSTEM_MIGRATION_V119';
