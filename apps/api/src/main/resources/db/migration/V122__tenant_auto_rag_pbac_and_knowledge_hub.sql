-- ============================================================================
-- V122: 3-Layer Tenant Auto-RAG, PBAC-Aware AI Copilot & Knowledge Hub
-- Reference: RFC-008, ADR-0045, PLAN-2026-12-24-AGENT1-TENANT-AUTO-RAG-COPILOT
-- ============================================================================

-- 1. Extend ai_documents with multi-project, PBAC, auto-indexing, BM25-first & deep-link metadata
ALTER TABLE ai_documents
    ADD COLUMN IF NOT EXISTS project_id          UUID REFERENCES projects(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS required_permission VARCHAR(100),
    ADD COLUMN IF NOT EXISTS source_type         VARCHAR(32) NOT NULL DEFAULT 'MANUAL',
    ADD COLUMN IF NOT EXISTS source_ref          VARCHAR(512),
    ADD COLUMN IF NOT EXISTS content_hash        VARCHAR(64),
    ADD COLUMN IF NOT EXISTS is_auto_indexed     BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS embedding_pending   BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS deep_link_url       VARCHAR(512),
    ADD COLUMN IF NOT EXISTS last_synced_at      TIMESTAMPTZ;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_ai_documents_source_type'
    ) THEN
        ALTER TABLE ai_documents
            ADD CONSTRAINT chk_ai_documents_source_type
            CHECK (source_type IN (
                'MANUAL',
                'BASE_KNOWLEDGE',
                'FILE_MANAGER',
                'COMPLIANCE_DOC',
                'TOPOLOGY_SNAPSHOT',
                'INCIDENT_MEMORY'
            ));
    END IF;
END $$;

-- Mark existing platform GLOBAL knowledge docs cleanly as BASE_KNOWLEDGE
UPDATE ai_documents
SET source_type = 'BASE_KNOWLEDGE'
WHERE tenant_id = '00000000-0000-0000-0000-000000000000'
  AND scope = 'GLOBAL'
  AND source_type = 'MANUAL';

-- Composite & idempotent indexes for fast PBAC + project-scoped retrieval and upsert
CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_documents_tenant_source
    ON ai_documents (tenant_id, source_type, source_ref)
    WHERE source_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ai_documents_tenant_scope_perm_proj
    ON ai_documents (tenant_id, scope, status, required_permission, project_id);

CREATE INDEX IF NOT EXISTS idx_ai_documents_embedding_pending
    ON ai_documents (tenant_id, embedding_pending)
    WHERE embedding_pending = true;

-- 2. Tenant AI Knowledge Hub Configuration (+ Hibernate Envers _aud table)
CREATE TABLE IF NOT EXISTS ai_tenant_knowledge_configs (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id         UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
    auto_index_file_manager BOOLEAN NOT NULL DEFAULT true,
    auto_index_compliance   BOOLEAN NOT NULL DEFAULT true,
    auto_index_topology     BOOLEAN NOT NULL DEFAULT true,
    auto_index_incidents    BOOLEAN NOT NULL DEFAULT true,
    enable_live_tools       BOOLEAN NOT NULL DEFAULT true,
    enable_dlp_redaction    BOOLEAN NOT NULL DEFAULT true,
    max_indexed_documents   INTEGER NOT NULL DEFAULT 25 CHECK (max_indexed_documents BETWEEN 5 AND 10000),
    daily_query_limit       INTEGER NOT NULL DEFAULT 30 CHECK (daily_query_limit BETWEEN 5 AND 50000),
    last_full_sync_at       TIMESTAMPTZ,
    last_sync_status        VARCHAR(32) NOT NULL DEFAULT 'IDLE',
    last_sync_error         TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by              VARCHAR(255),
    updated_by              VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS ai_tenant_knowledge_configs_aud (
    id                      UUID NOT NULL,
    rev                     INTEGER NOT NULL REFERENCES revinfo(id),
    revtype                 SMALLINT,
    organization_id         UUID,
    auto_index_file_manager BOOLEAN,
    auto_index_compliance   BOOLEAN,
    auto_index_topology     BOOLEAN,
    auto_index_incidents    BOOLEAN,
    enable_live_tools       BOOLEAN,
    enable_dlp_redaction    BOOLEAN,
    max_indexed_documents   INTEGER,
    daily_query_limit       INTEGER,
    last_full_sync_at       TIMESTAMPTZ,
    last_sync_status        VARCHAR(32),
    last_sync_error         TEXT,
    created_at              TIMESTAMPTZ,
    updated_at              TIMESTAMPTZ,
    created_by              VARCHAR(255),
    updated_by              VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- Seed default AI knowledge configs for existing organizations according to their plan tier
INSERT INTO ai_tenant_knowledge_configs (
    organization_id,
    auto_index_file_manager,
    auto_index_compliance,
    auto_index_topology,
    auto_index_incidents,
    enable_live_tools,
    enable_dlp_redaction,
    max_indexed_documents,
    daily_query_limit
)
SELECT
    o.id,
    true,
    true,
    true,
    CASE WHEN o.is_platform_root = true OR UPPER(COALESCE(sp.name, 'FREE')) IN ('PRO', 'ENTERPRISE') THEN true ELSE false END,
    CASE WHEN o.is_platform_root = true OR UPPER(COALESCE(sp.name, 'FREE')) IN ('PRO', 'ENTERPRISE') THEN true ELSE false END,
    true,
    CASE
        WHEN o.is_platform_root = true OR UPPER(COALESCE(sp.name, 'FREE')) = 'ENTERPRISE' THEN 2000
        WHEN UPPER(COALESCE(sp.name, 'FREE')) = 'PRO' THEN 250
        ELSE 25
    END,
    CASE
        WHEN o.is_platform_root = true OR UPPER(COALESCE(sp.name, 'FREE')) = 'ENTERPRISE' THEN 3000
        WHEN UPPER(COALESCE(sp.name, 'FREE')) = 'PRO' THEN 500
        WHEN UPPER(COALESCE(sp.name, 'FREE')) = 'STARTER' THEN 100
        ELSE 30
    END
FROM organizations o
LEFT JOIN subscription_plans sp ON sp.id = o.plan_id
ON CONFLICT (organization_id) DO NOTHING;

-- 3. Granular PBAC Permissions (Strictly TENANT Scope — Scope Air-Gap Compliant)
INSERT INTO permissions (code, name, module, scope, description)
VALUES
    ('ai.copilot.use',      'Use Tenant AI Copilot & Assistant',          'ai', 'TENANT', 'Grants access to tenant AI Copilot assistant scoped by user PBAC and project assignments'),
    ('ai.knowledge.manage', 'Manage Tenant AI Knowledge Hub & Auto-RAG',  'ai', 'TENANT', 'Grants access to configure auto-indexing, upload tenant SOPs, trigger sync, and run RAG retrieval tests')
ON CONFLICT (code) DO UPDATE
SET name        = EXCLUDED.name,
    module      = EXCLUDED.module,
    scope       = EXCLUDED.scope,
    description = EXCLUDED.description;

-- Assign ai.copilot.use + ai.knowledge.manage to admin & noc (TENANT scope only)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('ai.copilot.use', 'ai.knowledge.manage')
WHERE r.scope = 'TENANT'
  AND LOWER(r.name) IN ('admin', 'noc')
ON CONFLICT DO NOTHING;

-- Assign ai.copilot.use to technician & viewer (TENANT scope only; PBAC & project isolation enforced inside gateway-ai)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'ai.copilot.use'
WHERE r.scope = 'TENANT'
  AND LOWER(r.name) IN ('technician', 'viewer')
ON CONFLICT DO NOTHING;
