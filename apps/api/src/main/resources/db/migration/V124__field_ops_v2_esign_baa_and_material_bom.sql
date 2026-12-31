-- ============================================================================
-- V124: Field Ops v2 Enterprise — Customer e-Sign BAA & Material BoM Deduction
-- Reference: RFC-010, ADR-0047, PLAN-2026-12-31-AGENT1-FIELD-OPS-V2-ENTERPRISE
-- ============================================================================

-- 1. Expand field_work_logs action_type constraint to support Field Ops v2 actions
ALTER TABLE field_work_logs
    DROP CONSTRAINT IF EXISTS chk_field_work_logs_action_type;

ALTER TABLE field_work_logs
    ADD CONSTRAINT chk_field_work_logs_action_type CHECK (action_type IN (
        'CHECK_IN',
        'OPTICAL_MEASUREMENT',
        'ONT_SCAN_INSTALL',
        'SURVEY_PHOTO',
        'STATUS_UPDATE',
        'CHECK_OUT',
        'CUSTOMER_SIGNOFF',
        'MATERIAL_USAGE'
    ));

-- 2. Customer Digital Sign-Off & Automated Berita Acara Aktivasi (BAA) PDF Archive
CREATE TABLE IF NOT EXISTS field_customer_signoffs (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id      UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id           UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    task_id              UUID REFERENCES tasks(id) ON DELETE SET NULL,
    subscription_id      UUID REFERENCES subscriber_subscriptions(id) ON DELETE SET NULL,
    signer_name          VARCHAR(160) NOT NULL,
    signer_relation      VARCHAR(32) NOT NULL DEFAULT 'SUBSCRIBER',
    signature_object_key VARCHAR(512) NOT NULL,
    signature_sha256     VARCHAR(64) NOT NULL,
    baa_pdf_object_key   VARCHAR(512),
    latitude             DOUBLE PRECISION,
    longitude            DOUBLE PRECISION,
    notes                TEXT,
    signed_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    recorded_by_user_id  UUID NOT NULL,
    client_mutation_id   UUID NOT NULL,
    version              BIGINT NOT NULL DEFAULT 0,
    created_at           TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMP NOT NULL DEFAULT NOW(),
    created_by           VARCHAR(255),
    updated_by           VARCHAR(255),
    CONSTRAINT chk_field_customer_signoffs_relation CHECK (signer_relation IN (
        'SUBSCRIBER',
        'FAMILY',
        'BUILDING_PIC',
        'OTHER'
    )),
    CONSTRAINT uq_field_customer_signoffs_org_mutation UNIQUE (organization_id, client_mutation_id)
);

CREATE TABLE IF NOT EXISTS field_customer_signoffs_aud (
    id                   UUID NOT NULL,
    rev                  INTEGER NOT NULL REFERENCES revinfo(id),
    revtype              SMALLINT,
    organization_id      UUID,
    project_id           UUID,
    task_id              UUID,
    subscription_id      UUID,
    signer_name          VARCHAR(160),
    signer_relation      VARCHAR(32),
    signature_object_key VARCHAR(512),
    signature_sha256     VARCHAR(64),
    baa_pdf_object_key   VARCHAR(512),
    latitude             DOUBLE PRECISION,
    longitude            DOUBLE PRECISION,
    notes                TEXT,
    signed_at            TIMESTAMPTZ,
    recorded_by_user_id  UUID,
    client_mutation_id   UUID,
    version              BIGINT,
    created_at           TIMESTAMP,
    updated_at           TIMESTAMP,
    created_by           VARCHAR(255),
    updated_by           VARCHAR(255),
    PRIMARY KEY (id, rev)
);

CREATE INDEX IF NOT EXISTS idx_field_signoffs_org_proj_task
    ON field_customer_signoffs (organization_id, project_id, task_id, signed_at DESC);

CREATE INDEX IF NOT EXISTS idx_field_signoffs_org_sub
    ON field_customer_signoffs (organization_id, subscription_id, signed_at DESC)
    WHERE subscription_id IS NOT NULL;

-- 3. Field Work Order Material Usage (Dropcore / BoM -> Idempotent Warehouse Deduction)
CREATE TABLE IF NOT EXISTS field_work_order_materials (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id          UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    task_id             UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    warehouse_item_id   UUID NOT NULL REFERENCES warehouse_items(id) ON DELETE RESTRICT,
    item_sku            VARCHAR(64) NOT NULL,
    item_name           VARCHAR(180) NOT NULL,
    unit                VARCHAR(24) NOT NULL,
    quantity_used       INTEGER NOT NULL CHECK (quantity_used > 0 AND quantity_used <= 10000),
    unit_cost_idr       NUMERIC(15, 2) NOT NULL DEFAULT 0,
    total_cost_idr      NUMERIC(15, 2) NOT NULL DEFAULT 0,
    stock_movement_id   UUID,
    notes               TEXT,
    recorded_by_user_id UUID NOT NULL,
    recorded_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    client_mutation_id  UUID NOT NULL,
    version             BIGINT NOT NULL DEFAULT 0,
    created_at          TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMP NOT NULL DEFAULT NOW(),
    created_by          VARCHAR(255),
    updated_by          VARCHAR(255),
    CONSTRAINT uq_field_wo_materials_org_mut_item UNIQUE (organization_id, client_mutation_id, warehouse_item_id)
);

CREATE TABLE IF NOT EXISTS field_work_order_materials_aud (
    id                  UUID NOT NULL,
    rev                 INTEGER NOT NULL REFERENCES revinfo(id),
    revtype             SMALLINT,
    organization_id     UUID,
    project_id          UUID,
    task_id             UUID,
    warehouse_item_id   UUID,
    item_sku            VARCHAR(64),
    item_name           VARCHAR(180),
    unit                VARCHAR(24),
    quantity_used       INTEGER,
    unit_cost_idr       NUMERIC(15, 2),
    total_cost_idr      NUMERIC(15, 2),
    stock_movement_id   UUID,
    notes               TEXT,
    recorded_by_user_id UUID,
    recorded_at         TIMESTAMPTZ,
    client_mutation_id  UUID,
    version             BIGINT,
    created_at          TIMESTAMP,
    updated_at          TIMESTAMP,
    created_by          VARCHAR(255),
    updated_by          VARCHAR(255),
    PRIMARY KEY (id, rev)
);

CREATE INDEX IF NOT EXISTS idx_field_wo_materials_org_proj_task
    ON field_work_order_materials (organization_id, project_id, task_id, recorded_at DESC);
