-- =============================================================================
-- V121: Multi-Project Isolation (`tasks.project_id`, `tasks.ticket_source`)
--       & Self-Care / Trouble Ticketing Scale Governance (ADR-0044)
-- =============================================================================

-- 1. Add project_id and ticket_source to tasks + Envers tasks_aud
ALTER TABLE tasks
    ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS ticket_source VARCHAR(32) NOT NULL DEFAULT 'MANUAL';

ALTER TABLE tasks_aud
    ADD COLUMN IF NOT EXISTS project_id UUID,
    ADD COLUMN IF NOT EXISTS ticket_source VARCHAR(32);

-- Check constraint on ticket_source (idempotent)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_tasks_ticket_source'
    ) THEN
        ALTER TABLE tasks
            ADD CONSTRAINT chk_tasks_ticket_source
            CHECK (ticket_source IN ('MANUAL', 'SELF_CARE_PORTAL', 'WA_BOT', 'OUTAGE', 'OTDR', 'PSB', 'SYSTEM'));
    END IF;
END $$;

-- 2. Idempotent backfill of tasks.project_id from linked domain tables
-- 2a. reference_type = 'PROJECT'
UPDATE tasks t
SET project_id = p.id
FROM projects p
WHERE t.project_id IS NULL
  AND t.reference_type = 'PROJECT'
  AND t.reference_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  AND p.id = t.reference_id::uuid
  AND p.organization_id = t.organization_id;

-- 2b. reference_type in network_nodes (CUSTOMER, ODP, ODC, OLT)
UPDATE tasks t
SET project_id = COALESCE(n.project_id, pz.project_id)
FROM network_nodes n
LEFT JOIN project_zones pz ON pz.id = n.zone_id
WHERE t.project_id IS NULL
  AND t.reference_type IN ('CUSTOMER', 'ODP', 'ODC', 'OLT')
  AND t.reference_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  AND n.id = t.reference_id::uuid
  AND n.organization_id = t.organization_id
  AND COALESCE(n.project_id, pz.project_id) IS NOT NULL;

-- 2c. Linked from network_outages.linked_task_id
UPDATE tasks t
SET project_id = no.project_id
FROM network_outages no
WHERE t.project_id IS NULL
  AND no.linked_task_id = t.id
  AND no.organization_id = t.organization_id;

-- 2d. reference_type = 'PON_PORT'
UPDATE tasks t
SET project_id = pp.project_id
FROM olt_pon_ports pp
WHERE t.project_id IS NULL
  AND t.reference_type = 'PON_PORT'
  AND t.reference_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  AND pp.id = t.reference_id::uuid
  AND pp.organization_id = t.organization_id;

-- 2e. reference_type = 'OTDR_TRACE'
UPDATE tasks t
SET project_id = ot.project_id
FROM otdr_fault_traces ot
WHERE t.project_id IS NULL
  AND t.reference_type = 'OTDR_TRACE'
  AND t.reference_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  AND ot.id = t.reference_id::uuid
  AND ot.organization_id = t.organization_id;

-- 2f. reference_type = 'HOMEPASS' / 'HOMEPASS_PSB'
UPDATE tasks t
SET project_id = hp.project_id
FROM homepasses hp
WHERE t.project_id IS NULL
  AND t.reference_type IN ('HOMEPASS', 'HOMEPASS_PSB')
  AND t.reference_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  AND hp.id = t.reference_id::uuid
  AND hp.organization_id = t.organization_id;

-- 2g. Backfill tasks.ticket_source for existing records
UPDATE tasks
SET ticket_source = 'WA_BOT'
WHERE ticket_source = 'MANUAL'
  AND (COALESCE(description, '') LIKE '%[WA_BOT SELF-CARE]%' OR COALESCE(title, '') LIKE 'WA Self-Care:%');

UPDATE tasks
SET ticket_source = 'SELF_CARE_PORTAL'
WHERE ticket_source = 'MANUAL'
  AND COALESCE(description, '') LIKE '%[PORTAL SELF-CARE]%';

UPDATE tasks
SET ticket_source = 'OTDR'
WHERE ticket_source = 'MANUAL'
  AND (reference_type = 'OTDR_TRACE' OR COALESCE(title, '') LIKE '[OTDR%');

UPDATE tasks
SET ticket_source = 'OUTAGE'
WHERE ticket_source = 'MANUAL'
  AND (COALESCE(title, '') LIKE '[OUTAGE%' OR id IN (SELECT linked_task_id FROM network_outages WHERE linked_task_id IS NOT NULL));

UPDATE tasks
SET ticket_source = 'PSB'
WHERE ticket_source = 'MANUAL'
  AND reference_type IN ('HOMEPASS', 'HOMEPASS_PSB');

-- 3. Self-Care Anti-Storm & Tiered Retention Governance Columns
ALTER TABLE tenant_self_care_configs
    ADD COLUMN IF NOT EXISTS suppress_tickets_during_active_outage BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS session_retention_days INTEGER NOT NULL DEFAULT 30,
    ADD COLUMN IF NOT EXISTS bot_log_retention_days INTEGER NOT NULL DEFAULT 30,
    ADD COLUMN IF NOT EXISTS resolved_ticket_archive_days INTEGER NOT NULL DEFAULT 90,
    ADD COLUMN IF NOT EXISTS auto_archive_resolved_tickets BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE tenant_self_care_configs_aud
    ADD COLUMN IF NOT EXISTS suppress_tickets_during_active_outage BOOLEAN,
    ADD COLUMN IF NOT EXISTS session_retention_days INTEGER,
    ADD COLUMN IF NOT EXISTS bot_log_retention_days INTEGER,
    ADD COLUMN IF NOT EXISTS resolved_ticket_archive_days INTEGER,
    ADD COLUMN IF NOT EXISTS auto_archive_resolved_tickets BOOLEAN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_self_care_session_retention_days') THEN
        ALTER TABLE tenant_self_care_configs
            ADD CONSTRAINT chk_self_care_session_retention_days CHECK (session_retention_days BETWEEN 7 AND 90);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_self_care_bot_log_retention_days') THEN
        ALTER TABLE tenant_self_care_configs
            ADD CONSTRAINT chk_self_care_bot_log_retention_days CHECK (bot_log_retention_days BETWEEN 14 AND 180);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_self_care_ticket_archive_days') THEN
        ALTER TABLE tenant_self_care_configs
            ADD CONSTRAINT chk_self_care_ticket_archive_days CHECK (resolved_ticket_archive_days BETWEEN 30 AND 365);
    END IF;
END $$;

-- 4. Mass-Outage Reported Customer Counter (Atomic Anti-Ticket-Storm Me-Too Counter)
ALTER TABLE network_outages
    ADD COLUMN IF NOT EXISTS reported_customer_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE network_outages_aud
    ADD COLUMN IF NOT EXISTS reported_customer_count INTEGER;

-- 5. High-Scale Composite Indexes (< 20ms multi-project query discipline)
CREATE INDEX IF NOT EXISTS idx_tasks_org_proj_status_created
    ON tasks (organization_id, project_id, status, created_at DESC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_tasks_org_proj_source
    ON tasks (organization_id, project_id, ticket_source)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_wa_bot_logs_org_cust_created
    ON wa_bot_interaction_logs (organization_id, customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sub_portal_sess_org_inactive
    ON subscriber_portal_sessions (organization_id, revoked_at, expires_at);
