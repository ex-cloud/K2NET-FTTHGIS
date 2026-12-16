-- ============================================================================
-- Flyway V105: Enterprise GIS CAD Route Studio Pro — Design Workspaces,
--              Field Survey Planning Metadata, Draft Storage & Audit Trail
--              (PLAN-2026-12-10 / ADR-0038 / RFC-004)
-- ============================================================================

CREATE TABLE IF NOT EXISTS cad_design_workspaces (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    code VARCHAR(80) NOT NULL,
    name VARCHAR(160) NOT NULL,
    design_stage VARCHAR(24) NOT NULL DEFAULT 'HLD',
    status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
    surveyor_name VARCHAR(160),
    survey_date DATE,
    survey_notes TEXT,
    target_pop_id UUID REFERENCES network_pops(id) ON DELETE SET NULL,
    target_olt_id UUID REFERENCES olt(id) ON DELETE SET NULL,
    default_basemap VARCHAR(32) NOT NULL DEFAULT 'SATELLITE_HYBRID',
    odp_coverage_radius_m INTEGER NOT NULL DEFAULT 150,
    optical_budget_class VARCHAR(24) NOT NULL DEFAULT 'CLASS_B_PLUS',
    default_pole_spacing_m INTEGER NOT NULL DEFAULT 40,
    draft_json TEXT NOT NULL DEFAULT '[]',
    planned_nodes_count INTEGER NOT NULL DEFAULT 0,
    planned_cables_count INTEGER NOT NULL DEFAULT 0,
    planned_length_meters NUMERIC(12, 2) NOT NULL DEFAULT 0,
    estimated_boq_idr NUMERIC(16, 2) NOT NULL DEFAULT 0,
    committed_assets_count INTEGER NOT NULL DEFAULT 0,
    committed_at TIMESTAMP,
    committed_by VARCHAR(255),
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT uq_cad_workspace_org_proj_code UNIQUE (organization_id, project_id, code),
    CONSTRAINT chk_cad_workspace_stage CHECK (design_stage IN ('HLD', 'LLD', 'AS_BUILT', 'EXPANSION')),
    CONSTRAINT chk_cad_workspace_status CHECK (status IN ('DRAFT', 'IN_REVIEW', 'APPROVED', 'COMMITTED', 'AS_BUILT', 'ARCHIVED')),
    CONSTRAINT chk_cad_workspace_basemap CHECK (default_basemap IN ('SATELLITE_HYBRID', 'SATELLITE', 'DARK', 'LIGHT')),
    CONSTRAINT chk_cad_workspace_budget CHECK (optical_budget_class IN ('CLASS_B_PLUS', 'CLASS_C_PLUS'))
);

CREATE INDEX IF NOT EXISTS idx_cad_workspaces_org_proj_status
    ON cad_design_workspaces (organization_id, project_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS cad_design_workspaces_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    code VARCHAR(80),
    name VARCHAR(160),
    design_stage VARCHAR(24),
    status VARCHAR(24),
    surveyor_name VARCHAR(160),
    survey_date DATE,
    survey_notes TEXT,
    target_pop_id UUID,
    target_olt_id UUID,
    default_basemap VARCHAR(32),
    odp_coverage_radius_m INTEGER,
    optical_budget_class VARCHAR(24),
    default_pole_spacing_m INTEGER,
    draft_json TEXT,
    planned_nodes_count INTEGER,
    planned_cables_count INTEGER,
    planned_length_meters NUMERIC(12, 2),
    estimated_boq_idr NUMERIC(16, 2),
    committed_assets_count INTEGER,
    committed_at TIMESTAMP,
    committed_by VARCHAR(255),
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);
