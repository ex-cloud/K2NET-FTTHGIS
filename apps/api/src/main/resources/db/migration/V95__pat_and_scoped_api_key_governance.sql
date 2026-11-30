-- ==============================================================================
-- K2NET FTTH GIS — V95: Personal Access Tokens (PAT) & Scoped Service Account
-- API Key Governance (ADR-0033 / Fase 7.19)
-- ==============================================================================

-- 1. Widen key_prefix to accommodate k2net_pat_<slug4> & add PAT/governance columns
ALTER TABLE tenant_api_keys
    ALTER COLUMN key_prefix TYPE VARCHAR(32);

ALTER TABLE tenant_api_keys
    ADD COLUMN IF NOT EXISTS token_type VARCHAR(24) NOT NULL DEFAULT 'SERVICE_ACCOUNT',
    ADD COLUMN IF NOT EXISTS owner_user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS token_last4 VARCHAR(8),
    ADD COLUMN IF NOT EXISTS allowed_cidrs TEXT,
    ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS revoked_by VARCHAR(255),
    ADD COLUMN IF NOT EXISTS revoke_reason VARCHAR(255),
    ADD COLUMN IF NOT EXISTS expiry_reminder_stage VARCHAR(16),
    ADD COLUMN IF NOT EXISTS last_used_ip VARCHAR(45);

UPDATE tenant_api_keys
   SET expires_at = NOW() + INTERVAL '90 days'
 WHERE expires_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_tenant_api_keys_owner
    ON tenant_api_keys(owner_user_id, is_active);

CREATE INDEX IF NOT EXISTS idx_tenant_api_keys_type_active
    ON tenant_api_keys(organization_id, token_type, is_active);

CREATE INDEX IF NOT EXISTS idx_tenant_api_keys_expires
    ON tenant_api_keys(is_active, expires_at);

COMMENT ON COLUMN tenant_api_keys.token_type IS 'SERVICE_ACCOUNT (org M2M) or PAT (user-bound personal access token)';
COMMENT ON COLUMN tenant_api_keys.owner_user_id IS 'User owner for PAT tokens (revoked automatically upon offboarding/suspend)';
COMMENT ON COLUMN tenant_api_keys.allowed_cidrs IS 'Optional comma-separated IPv4/IPv6 CIDRs restricting token usage';

-- 2. Symmetric Hibernate Envers audit columns on tenant_api_keys_aud
ALTER TABLE tenant_api_keys_aud
    ALTER COLUMN key_prefix TYPE VARCHAR(32);

ALTER TABLE tenant_api_keys_aud
    ADD COLUMN IF NOT EXISTS token_type VARCHAR(24),
    ADD COLUMN IF NOT EXISTS owner_user_id UUID,
    ADD COLUMN IF NOT EXISTS token_last4 VARCHAR(8),
    ADD COLUMN IF NOT EXISTS allowed_cidrs TEXT,
    ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS revoked_by VARCHAR(255),
    ADD COLUMN IF NOT EXISTS revoke_reason VARCHAR(255),
    ADD COLUMN IF NOT EXISTS expiry_reminder_stage VARCHAR(16),
    ADD COLUMN IF NOT EXISTS last_used_ip VARCHAR(45);

-- 3. Create missing Hibernate Envers audit table for tenant_api_tokens (BUG-PAT-04)
CREATE TABLE IF NOT EXISTS tenant_api_tokens_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    name VARCHAR(100),
    token_hash VARCHAR(64),
    token_prefix VARCHAR(32),
    token_last4 VARCHAR(8),
    scopes JSONB,
    expires_at TIMESTAMP WITH TIME ZONE,
    last_used_at TIMESTAMP WITH TIME ZONE,
    is_revoked BOOLEAN,
    created_at TIMESTAMP WITH TIME ZONE,
    updated_at TIMESTAMP WITH TIME ZONE,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (rev, id)
);
