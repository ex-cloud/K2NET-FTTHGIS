-- =============================================================================
-- Flyway V101: Fase 4 — Customer Billing Engine, Multi-Tenant BYO Payment
--              Gateway (Xendit/Midtrans/Tripay/Duitku), WhatsApp Billing
--              Automation & Public Magic-Link Payment Portal
-- =============================================================================
-- Architecture: ADR-0038 / RFC-004 / SPEC-FTTH-TELECOM-HULU-HILIR-V1
-- Security:
--   - All API keys, private keys, webhook secrets, & WA tokens encrypted with
--     AES-256-GCM + AAD = organization_id (SecretEncryptionUtil.encryptWithAad)
--   - Strictly isolated from K2NET SaaS billing_invoices / payment_transactions
--   - Public portal uses 256-bit cryptographic random hex public_pay_token
--   - Full Hibernate Envers _aud shadow tables for financial audit compliance
-- =============================================================================

-- 1. Multi-Tenant BYO Payment Gateway & Customer Billing Settings
CREATE TABLE IF NOT EXISTS tenant_payment_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    provider VARCHAR(32) NOT NULL DEFAULT 'XENDIT',
    is_active BOOLEAN NOT NULL DEFAULT FALSE,
    is_sandbox BOOLEAN NOT NULL DEFAULT TRUE,
    merchant_code VARCHAR(128),
    api_key_enc TEXT,
    private_key_enc TEXT,
    webhook_secret_enc TEXT,
    tax_rate_percent NUMERIC(5, 2) NOT NULL DEFAULT 11.00,
    late_fee_amount NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
    invoice_due_days INTEGER NOT NULL DEFAULT 7,
    invoice_prefix VARCHAR(16) NOT NULL DEFAULT 'INV',
    auto_generate_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    auto_isolate_on_overdue BOOLEAN NOT NULL DEFAULT TRUE,
    wa_billing_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    wa_phone_number_id VARCHAR(128),
    wa_waba_id VARCHAR(128),
    wa_access_token_enc TEXT,
    wa_reminder_days_before INTEGER NOT NULL DEFAULT 3,
    bank_transfer_instructions TEXT,
    deleted_at TIMESTAMP,
    deleted_by VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT chk_tpc_provider CHECK (provider IN ('XENDIT', 'MIDTRANS', 'TRIPAY', 'DUITKU')),
    CONSTRAINT chk_tpc_tax_rate CHECK (tax_rate_percent >= 0 AND tax_rate_percent <= 100),
    CONSTRAINT chk_tpc_late_fee CHECK (late_fee_amount >= 0),
    CONSTRAINT chk_tpc_due_days CHECK (invoice_due_days BETWEEN 1 AND 60)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_tpc_org_active
    ON tenant_payment_configs (organization_id)
    WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS tenant_payment_configs_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    provider VARCHAR(32),
    is_active BOOLEAN,
    is_sandbox BOOLEAN,
    merchant_code VARCHAR(128),
    api_key_enc TEXT,
    private_key_enc TEXT,
    webhook_secret_enc TEXT,
    tax_rate_percent NUMERIC(5, 2),
    late_fee_amount NUMERIC(15, 2),
    invoice_due_days INTEGER,
    invoice_prefix VARCHAR(16),
    auto_generate_enabled BOOLEAN,
    auto_isolate_on_overdue BOOLEAN,
    wa_billing_enabled BOOLEAN,
    wa_phone_number_id VARCHAR(128),
    wa_waba_id VARCHAR(128),
    wa_access_token_enc TEXT,
    wa_reminder_days_before INTEGER,
    bank_transfer_instructions TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 2. ISP Subscriber Commercial Invoices (Layer 1 BSS + Layer 2 Project Scoped)
CREATE TABLE IF NOT EXISTS subscriber_invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    subscription_id UUID NOT NULL REFERENCES subscriber_subscriptions(id) ON DELETE RESTRICT,
    invoice_number VARCHAR(64) NOT NULL,
    billing_period VARCHAR(16) NOT NULL,
    plan_name_snapshot VARCHAR(128) NOT NULL,
    subtotal_amount NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
    tax_rate_percent NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
    tax_amount NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
    late_fee_amount NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
    discount_amount NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
    total_amount NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
    paid_amount NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
    currency VARCHAR(8) NOT NULL DEFAULT 'IDR',
    issue_date DATE NOT NULL,
    due_date DATE NOT NULL,
    paid_at TIMESTAMP,
    status VARCHAR(24) NOT NULL DEFAULT 'UNPAID',
    public_pay_token VARCHAR(128) NOT NULL,
    public_token_expires_at TIMESTAMP,
    gateway_provider VARCHAR(32),
    gateway_external_id VARCHAR(128),
    gateway_checkout_url TEXT,
    wa_last_reminded_at TIMESTAMP,
    wa_reminder_count INTEGER NOT NULL DEFAULT 0,
    notes TEXT,
    deleted_at TIMESTAMP,
    deleted_by VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT chk_sub_inv_status CHECK (status IN ('DRAFT', 'UNPAID', 'PARTIAL', 'PAID', 'OVERDUE', 'VOID')),
    CONSTRAINT chk_sub_inv_amounts CHECK (total_amount >= 0 AND paid_amount >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_sub_inv_org_number
    ON subscriber_invoices (organization_id, invoice_number)
    WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_sub_inv_org_sub_period
    ON subscriber_invoices (organization_id, subscription_id, billing_period)
    WHERE deleted_at IS NULL AND status <> 'VOID';

CREATE UNIQUE INDEX IF NOT EXISTS uq_sub_inv_public_token
    ON subscriber_invoices (public_pay_token)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sub_inv_org_status_due
    ON subscriber_invoices (organization_id, status, due_date);

CREATE INDEX IF NOT EXISTS idx_sub_inv_customer
    ON subscriber_invoices (organization_id, customer_id);

CREATE TABLE IF NOT EXISTS subscriber_invoices_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    customer_id UUID,
    subscription_id UUID,
    invoice_number VARCHAR(64),
    billing_period VARCHAR(16),
    plan_name_snapshot VARCHAR(128),
    subtotal_amount NUMERIC(15, 2),
    tax_rate_percent NUMERIC(5, 2),
    tax_amount NUMERIC(15, 2),
    late_fee_amount NUMERIC(15, 2),
    discount_amount NUMERIC(15, 2),
    total_amount NUMERIC(15, 2),
    paid_amount NUMERIC(15, 2),
    currency VARCHAR(8),
    issue_date DATE,
    due_date DATE,
    paid_at TIMESTAMP,
    status VARCHAR(24),
    public_pay_token VARCHAR(128),
    public_token_expires_at TIMESTAMP,
    gateway_provider VARCHAR(32),
    gateway_external_id VARCHAR(128),
    gateway_checkout_url TEXT,
    wa_last_reminded_at TIMESTAMP,
    wa_reminder_count INTEGER,
    notes TEXT,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 3. ISP Subscriber Payment Ledger (Cash, Bank Transfer & BYO PG Settlements)
CREATE TABLE IF NOT EXISTS subscriber_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    invoice_id UUID NOT NULL REFERENCES subscriber_invoices(id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    amount NUMERIC(15, 2) NOT NULL,
    currency VARCHAR(8) NOT NULL DEFAULT 'IDR',
    payment_method VARCHAR(32) NOT NULL,
    channel_code VARCHAR(64),
    external_tx_id VARCHAR(128),
    status VARCHAR(24) NOT NULL DEFAULT 'SETTLED',
    paid_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    recorded_by VARCHAR(255),
    reference_note TEXT,
    raw_webhook_hash VARCHAR(128),
    deleted_at TIMESTAMP,
    deleted_by VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT chk_sub_pay_method CHECK (payment_method IN ('CASH', 'BANK_TRANSFER', 'XENDIT', 'MIDTRANS', 'TRIPAY', 'DUITKU')),
    CONSTRAINT chk_sub_pay_status CHECK (status IN ('PENDING', 'SETTLED', 'FAILED', 'REFUNDED')),
    CONSTRAINT chk_sub_pay_amount CHECK (amount > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_sub_pay_org_ext_tx
    ON subscriber_payments (organization_id, external_tx_id)
    WHERE deleted_at IS NULL AND external_tx_id IS NOT NULL AND external_tx_id <> '';

CREATE INDEX IF NOT EXISTS idx_sub_pay_org_paid_at
    ON subscriber_payments (organization_id, paid_at DESC);

CREATE INDEX IF NOT EXISTS idx_sub_pay_invoice
    ON subscriber_payments (invoice_id);

CREATE TABLE IF NOT EXISTS subscriber_payments_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    invoice_id UUID,
    customer_id UUID,
    amount NUMERIC(15, 2),
    currency VARCHAR(8),
    payment_method VARCHAR(32),
    channel_code VARCHAR(64),
    external_tx_id VARCHAR(128),
    status VARCHAR(24),
    paid_at TIMESTAMP,
    recorded_by VARCHAR(255),
    reference_note TEXT,
    raw_webhook_hash VARCHAR(128),
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);
