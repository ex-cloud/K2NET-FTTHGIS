-- ============================================================================
-- V123: PWA Mobile Technician (Offline-First Field Ops)
-- Reference: RFC-009, ADR-0046, PLAN-2026-12-29-AGENT1-PWA-MOBILE-TECHNICIAN
-- ============================================================================

-- 1. Field Work Logs (GPS Check-In/Out, Optical Rx dBm, ONT Scan, Survey Photo, Status Update)
CREATE TABLE IF NOT EXISTS field_work_logs (
    id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id           UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id                UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    task_id                   UUID REFERENCES tasks(id) ON DELETE SET NULL,
    technician_user_id        UUID NOT NULL,
    action_type               VARCHAR(32) NOT NULL,
    latitude                  DOUBLE PRECISION,
    longitude                 DOUBLE PRECISION,
    gps_accuracy_meters       DOUBLE PRECISION,
    distance_to_target_meters DOUBLE PRECISION,
    geofence_warning          BOOLEAN NOT NULL DEFAULT false,
    optical_rx_dbm            DOUBLE PRECISION,
    ont_serial_number         VARCHAR(128),
    photo_object_key          VARCHAR(512),
    notes                     TEXT,
    device_recorded_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    synced_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status               VARCHAR(32) NOT NULL DEFAULT 'APPLIED',
    client_mutation_id        UUID NOT NULL,
    version                   BIGINT NOT NULL DEFAULT 0,
    created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by                VARCHAR(255),
    updated_by                VARCHAR(255),
    CONSTRAINT chk_field_work_logs_action_type CHECK (action_type IN (
        'CHECK_IN',
        'OPTICAL_MEASUREMENT',
        'ONT_SCAN_INSTALL',
        'SURVEY_PHOTO',
        'STATUS_UPDATE',
        'CHECK_OUT'
    )),
    CONSTRAINT chk_field_work_logs_sync_status CHECK (sync_status IN (
        'APPLIED',
        'CONFLICT_PRESERVED'
    )),
    CONSTRAINT uq_field_work_logs_org_mutation UNIQUE (organization_id, client_mutation_id)
);

-- Hibernate Envers audit table for field_work_logs
CREATE TABLE IF NOT EXISTS field_work_logs_aud (
    id                        UUID NOT NULL,
    rev                       INTEGER NOT NULL REFERENCES revinfo(id),
    revtype                   SMALLINT,
    organization_id           UUID,
    project_id                UUID,
    task_id                   UUID,
    technician_user_id        UUID,
    action_type               VARCHAR(32),
    latitude                  DOUBLE PRECISION,
    longitude                 DOUBLE PRECISION,
    gps_accuracy_meters       DOUBLE PRECISION,
    distance_to_target_meters DOUBLE PRECISION,
    geofence_warning          BOOLEAN,
    optical_rx_dbm            DOUBLE PRECISION,
    ont_serial_number         VARCHAR(128),
    photo_object_key          VARCHAR(512),
    notes                     TEXT,
    device_recorded_at        TIMESTAMPTZ,
    synced_at                 TIMESTAMPTZ,
    sync_status               VARCHAR(32),
    client_mutation_id        UUID,
    version                   BIGINT,
    created_at                TIMESTAMPTZ,
    updated_at                TIMESTAMPTZ,
    created_by                VARCHAR(255),
    updated_by                VARCHAR(255),
    PRIMARY KEY (id, rev)
);

CREATE INDEX IF NOT EXISTS idx_field_work_logs_org_proj_tech_time
    ON field_work_logs (organization_id, project_id, technician_user_id, device_recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_field_work_logs_org_task_time
    ON field_work_logs (organization_id, task_id, device_recorded_at DESC)
    WHERE task_id IS NOT NULL;

-- 2. Idempotent Offline Sync Receipts (Exactly-Once Guarantee per client_mutation_id)
CREATE TABLE IF NOT EXISTS field_sync_receipts (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id    UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    actor_user_id      UUID NOT NULL,
    client_mutation_id UUID NOT NULL,
    mutation_type      VARCHAR(32) NOT NULL,
    target_resource_id UUID,
    result_status      VARCHAR(32) NOT NULL,
    result_message     TEXT,
    processed_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_field_sync_receipts_status CHECK (result_status IN (
        'APPLIED',
        'CONFLICT_PRESERVED',
        'REJECTED'
    )),
    CONSTRAINT uq_field_sync_receipts_org_mutation UNIQUE (organization_id, client_mutation_id)
);

CREATE INDEX IF NOT EXISTS idx_field_sync_receipts_org_actor_time
    ON field_sync_receipts (organization_id, actor_user_id, processed_at DESC);

-- 3. Granular PBAC Permission (Strictly TENANT Scope — Scope Air-Gap Compliant)
INSERT INTO permissions (code, name, module, scope, description)
VALUES (
    'field.ops.use',
    'Use Mobile Field Technician PWA & Offline Sync',
    'field',
    'TENANT',
    'Grants access to /field mobile technician PWA, offline work-order packs, GPS check-in, ONT barcode scanning, survey photo capture, and idempotent offline sync'
)
ON CONFLICT (code) DO UPDATE
SET name        = EXCLUDED.name,
    module      = EXCLUDED.module,
    scope       = EXCLUDED.scope,
    description = EXCLUDED.description;

-- Assign field.ops.use + survey.create to admin, noc, and technician (TENANT scope only; viewer remains strictly read-only)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN ('field.ops.use', 'survey.create')
WHERE r.scope = 'TENANT'
  AND LOWER(r.name) IN ('admin', 'noc', 'technician')
ON CONFLICT DO NOTHING;
