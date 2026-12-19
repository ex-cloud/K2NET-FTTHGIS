-- =============================================================================
-- V113: Automated Fiber Route & Splitter Auto-Planner (PKG_AI_FTTH_DESIGNER)
--       Wave 3B of PLAN-2026-12-05 (Python gateway-ai:5012 + Java + CAD Draft)
--
-- Goals:
--   1. Create ai_ftth_design_runs (+ Hibernate Envers _aud) storing spatial
--      auto-planning simulations, 1:8 vs 1:16 Capex/Link Budget comparisons,
--      and CAD Studio Pro draft_json payloads for Draft-First handoff.
--   2. Publish PKG_AI_FTTH_DESIGNER in platform_packages (28/28 catalog LIVE!).
-- =============================================================================

CREATE TABLE IF NOT EXISTS ai_ftth_design_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    zone_id UUID REFERENCES cad_zones(id) ON DELETE SET NULL,
    workspace_id UUID REFERENCES cad_design_workspaces(id) ON DELETE SET NULL,
    run_code VARCHAR(64) NOT NULL,
    name VARCHAR(180) NOT NULL,
    input_mode VARCHAR(40) NOT NULL DEFAULT 'EXISTING_HOMEPASSES',
    splitter_ratio INTEGER NOT NULL DEFAULT 8,
    spare_ports INTEGER NOT NULL DEFAULT 2,
    max_drop_meters DOUBLE PRECISION NOT NULL DEFAULT 150.0,
    pole_spacing_meters DOUBLE PRECISION NOT NULL DEFAULT 45.0,
    optical_budget_class VARCHAR(24) NOT NULL DEFAULT 'CLASS_B_PLUS',
    homepass_count INTEGER NOT NULL DEFAULT 0,
    odc_count INTEGER NOT NULL DEFAULT 0,
    odp_count INTEGER NOT NULL DEFAULT 0,
    pole_count INTEGER NOT NULL DEFAULT 0,
    distribution_cable_meters DOUBLE PRECISION NOT NULL DEFAULT 0,
    drop_cable_meters DOUBLE PRECISION NOT NULL DEFAULT 0,
    worst_attenuation_db DOUBLE PRECISION NOT NULL DEFAULT 0,
    worst_ont_rx_dbm DOUBLE PRECISION NOT NULL DEFAULT 0,
    link_budget_status VARCHAR(20) NOT NULL DEFAULT 'PASS',
    estimated_capex_idr NUMERIC(16, 2) NOT NULL DEFAULT 0,
    capex_per_homepass_idr NUMERIC(16, 2) NOT NULL DEFAULT 0,
    recommended_ratio VARCHAR(16) NOT NULL DEFAULT '1:8',
    recommendation_reason TEXT,
    params_json TEXT NOT NULL DEFAULT '{}',
    scenarios_json TEXT NOT NULL DEFAULT '{}',
    draft_items_json TEXT NOT NULL DEFAULT '[]',
    status VARCHAR(24) NOT NULL DEFAULT 'COMPLETED',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by VARCHAR(255),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by VARCHAR(255),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT uq_ai_ftth_design_run_org_code UNIQUE (organization_id, run_code)
);

CREATE INDEX IF NOT EXISTS idx_ai_ftth_design_runs_org_project
    ON ai_ftth_design_runs (organization_id, project_id, created_at DESC)
    WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS ai_ftth_design_runs_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    zone_id UUID,
    workspace_id UUID,
    run_code VARCHAR(64),
    name VARCHAR(180),
    input_mode VARCHAR(40),
    splitter_ratio INTEGER,
    spare_ports INTEGER,
    max_drop_meters DOUBLE PRECISION,
    pole_spacing_meters DOUBLE PRECISION,
    optical_budget_class VARCHAR(24),
    homepass_count INTEGER,
    odc_count INTEGER,
    odp_count INTEGER,
    pole_count INTEGER,
    distribution_cable_meters DOUBLE PRECISION,
    drop_cable_meters DOUBLE PRECISION,
    worst_attenuation_db DOUBLE PRECISION,
    worst_ont_rx_dbm DOUBLE PRECISION,
    link_budget_status VARCHAR(20),
    estimated_capex_idr NUMERIC(16, 2),
    capex_per_homepass_idr NUMERIC(16, 2),
    recommended_ratio VARCHAR(16),
    recommendation_reason TEXT,
    params_json TEXT,
    scenarios_json TEXT,
    draft_items_json TEXT,
    status VARCHAR(24),
    created_at TIMESTAMPTZ,
    created_by VARCHAR(255),
    updated_at TIMESTAMPTZ,
    updated_by VARCHAR(255),
    deleted_at TIMESTAMPTZ,
    PRIMARY KEY (id, rev)
);

-- Publish PKG_AI_FTTH_DESIGNER in platform_packages catalog (28/28 LIVE!)
UPDATE platform_packages
SET is_published = true,
    lifecycle_status = 'PUBLISHED',
    min_plan_tier = 'PRO',
    feature_key = 'feature.gis.ai_route_planner',
    badge_label = 'Smart Capex',
    updated_at = NOW()
WHERE code = 'PKG_AI_FTTH_DESIGNER';
