-- ============================================================================
-- V115: B2B Legal & KYC Document Synchronization (Control Plane <-> Tenant)
-- Plan : PLAN-2026-12-22-AGENT1-B2B-COMPLIANCE-KYC-SYNC
-- ADR  : ADR-0040
-- ============================================================================

-- 1. Add KYC aggregation status columns to organizations & Envers organizations_aud
ALTER TABLE organizations
    ADD COLUMN IF NOT EXISTS kyc_status VARCHAR(32) NOT NULL DEFAULT 'UNVERIFIED',
    ADD COLUMN IF NOT EXISTS kyc_verified_at TIMESTAMPTZ;

ALTER TABLE organizations_aud
    ADD COLUMN IF NOT EXISTS kyc_status VARCHAR(32),
    ADD COLUMN IF NOT EXISTS kyc_verified_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_organizations_kyc_status
    ON organizations (kyc_status)
    WHERE deleted_at IS NULL;

-- 2. Main B2B Compliance & KYC Document Slots Table (with @Version optimistic locking)
CREATE TABLE IF NOT EXISTS tenant_compliance_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    version BIGINT NOT NULL DEFAULT 0,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    doc_code VARCHAR(64) NOT NULL,
    title VARCHAR(255) NOT NULL,
    category VARCHAR(32) NOT NULL DEFAULT 'COMPLIANCE',
    is_mandatory BOOLEAN NOT NULL DEFAULT TRUE,
    source_party VARCHAR(16) NOT NULL DEFAULT 'TENANT',
    status VARCHAR(32) NOT NULL DEFAULT 'REQUIRED',
    current_version INT NOT NULL DEFAULT 0,
    object_key VARCHAR(1024),
    file_name VARCHAR(255),
    content_type VARCHAR(128),
    size_bytes BIGINT NOT NULL DEFAULT 0,
    sha256_checksum VARCHAR(64),
    request_instructions TEXT,
    reviewer_notes TEXT,
    due_date DATE,
    expiry_date DATE,
    uploaded_by VARCHAR(255),
    uploaded_at TIMESTAMPTZ,
    verified_by VARCHAR(255),
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by VARCHAR(255),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by VARCHAR(255),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_compliance_doc_category
        CHECK (category IN ('LEGAL', 'TECHNICAL', 'COMPLIANCE', 'BILLING')),
    CONSTRAINT chk_compliance_doc_source_party
        CHECK (source_party IN ('TENANT', 'PLATFORM', 'BOTH')),
    CONSTRAINT chk_compliance_doc_status
        CHECK (status IN ('REQUIRED', 'PENDING_REVIEW', 'REVISION_REQUIRED', 'VERIFIED', 'EXPIRED'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_tenant_compliance_docs_org_code
    ON tenant_compliance_documents (organization_id, doc_code)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_tenant_compliance_docs_org_status
    ON tenant_compliance_documents (organization_id, status)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_tenant_compliance_docs_pending
    ON tenant_compliance_documents (status, updated_at DESC)
    WHERE deleted_at IS NULL AND status = 'PENDING_REVIEW';

CREATE INDEX IF NOT EXISTS idx_tenant_compliance_docs_expiry
    ON tenant_compliance_documents (expiry_date)
    WHERE deleted_at IS NULL AND expiry_date IS NOT NULL AND status = 'VERIFIED';

-- Hibernate Envers audit table for tenant_compliance_documents
CREATE TABLE IF NOT EXISTS tenant_compliance_documents_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    version BIGINT,
    organization_id UUID,
    doc_code VARCHAR(64),
    title VARCHAR(255),
    category VARCHAR(32),
    is_mandatory BOOLEAN,
    source_party VARCHAR(16),
    status VARCHAR(32),
    current_version INT,
    object_key VARCHAR(1024),
    file_name VARCHAR(255),
    content_type VARCHAR(128),
    size_bytes BIGINT,
    sha256_checksum VARCHAR(64),
    request_instructions TEXT,
    reviewer_notes TEXT,
    due_date DATE,
    expiry_date DATE,
    uploaded_by VARCHAR(255),
    uploaded_at TIMESTAMPTZ,
    verified_by VARCHAR(255),
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ,
    created_by VARCHAR(255),
    updated_at TIMESTAMPTZ,
    updated_by VARCHAR(255),
    deleted_at TIMESTAMPTZ,
    PRIMARY KEY (id, rev)
);

-- 3. Immutable Version History Table (v1, v2, ... legal non-repudiation trail)
CREATE TABLE IF NOT EXISTS tenant_compliance_document_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES tenant_compliance_documents(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    version_number INT NOT NULL,
    object_key VARCHAR(1024) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    content_type VARCHAR(128) NOT NULL DEFAULT 'application/octet-stream',
    size_bytes BIGINT NOT NULL DEFAULT 0,
    sha256_checksum VARCHAR(64) NOT NULL,
    uploaded_by VARCHAR(255),
    uploaded_by_party VARCHAR(16) NOT NULL DEFAULT 'TENANT',
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decision VARCHAR(32) NOT NULL DEFAULT 'PENDING_REVIEW',
    decision_notes TEXT,
    decided_by VARCHAR(255),
    decided_at TIMESTAMPTZ,
    CONSTRAINT uq_compliance_doc_version_num UNIQUE (document_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_compliance_doc_versions_doc
    ON tenant_compliance_document_versions (document_id, version_number DESC);

CREATE INDEX IF NOT EXISTS idx_compliance_doc_versions_org_key
    ON tenant_compliance_document_versions (organization_id, object_key);

-- Hibernate Envers audit table for tenant_compliance_document_versions
CREATE TABLE IF NOT EXISTS tenant_compliance_document_versions_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    document_id UUID,
    organization_id UUID,
    version_number INT,
    object_key VARCHAR(1024),
    file_name VARCHAR(255),
    content_type VARCHAR(128),
    size_bytes BIGINT,
    sha256_checksum VARCHAR(64),
    uploaded_by VARCHAR(255),
    uploaded_by_party VARCHAR(16),
    uploaded_at TIMESTAMPTZ,
    decision VARCHAR(32),
    decision_notes TEXT,
    decided_by VARCHAR(255),
    decided_at TIMESTAMPTZ,
    PRIMARY KEY (id, rev)
);

-- 4. Register Scope-Air-Gapped PBAC Permissions (permissions.id is BIGSERIAL)
INSERT INTO permissions (code, name, module, scope, created_at, updated_at)
VALUES
    ('system.organizations.compliance.view',   'View Tenant B2B Compliance & KYC Documents',          'system',     'SYSTEM', NOW(), NOW()),
    ('system.organizations.compliance.manage', 'Request & Publish B2B Compliance & KYC Documents',    'system',     'SYSTEM', NOW(), NOW()),
    ('system.organizations.compliance.verify', 'Verify or Request Revision on Tenant KYC Documents',  'system',     'SYSTEM', NOW(), NOW()),
    ('org.compliance.view',                    'View Organization B2B Compliance & Legal Checklist',  'compliance', 'TENANT', NOW(), NOW()),
    ('org.compliance.upload',                  'Upload & Revise Organization KYC Compliance Files',   'compliance', 'TENANT', NOW(), NOW())
ON CONFLICT (code) DO NOTHING;

-- 5. Idempotent Backfill: Seed 5 Standard B2B ISP Checklist Slots for All Active Organizations
INSERT INTO tenant_compliance_documents (
    organization_id, doc_code, title, category, is_mandatory, source_party, status, request_instructions, created_by
)
SELECT
    o.id,
    slot.doc_code,
    slot.title,
    slot.category,
    slot.is_mandatory,
    slot.source_party,
    'REQUIRED',
    slot.instructions,
    'system-v115-seed'
FROM organizations o
CROSS JOIN (
    VALUES
        ('NIB_NPWP',        'NIB (OSS RBA) & NPWP Badan Usaha',                'COMPLIANCE', TRUE, 'TENANT',   'Unggah salinan PDF/gambar NIB OSS RBA dan NPWP badan usaha (PT/CV) yang masih berlaku.'),
        ('ISP_LICENSE',     'Izin Penyelenggaraan ISP / JARTAP / KSO',         'COMPLIANCE', TRUE, 'TENANT',   'Unggah salinan SK Izin Penyelenggaraan Jaringan/Jasa Internet (KOMDIGI) atau perjanjian KSO resmi.'),
        ('MOU_SAAS',        'Partnership Agreement (MoU / MSA SaaS K2NET)',    'LEGAL',      TRUE, 'BOTH',     'Perjanjian kerja sama SaaS K2NET FTTH GIS yang telah ditandatangani kedua belah pihak.'),
        ('BAST_ONBOARDING', 'Handover Certificate (BAST Onboarding NOC)',      'TECHNICAL',  TRUE, 'PLATFORM', 'Berita Acara Serah Terima integrasi awal NOC, OLT/RADIUS, dan kesiapan operasional.'),
        ('SLA_COMMITMENT',  'SLA & Uptime Guarantee Tier Certificate',         'LEGAL',      TRUE, 'PLATFORM', 'Dokumen jaminan Service Level Agreement resmi sesuai paket langganan aktif.')
) AS slot(doc_code, title, category, is_mandatory, source_party, instructions)
WHERE o.deleted_at IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM tenant_compliance_documents d
      WHERE d.organization_id = o.id
        AND d.doc_code = slot.doc_code
        AND d.deleted_at IS NULL
  );
