-- ============================================================================
-- Flyway V106: Enterprise GIS CAD Studio Pro V2 — Polygon Zones, Survey
--              Annotations / Photo Pins & QGIS Desktop Sync Marketplace SKU
--              (PLAN-2026-12-17 / RFC-005 / ADR-0039)
-- ============================================================================

CREATE TABLE IF NOT EXISTS cad_zones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    code VARCHAR(80) NOT NULL,
    name VARCHAR(160) NOT NULL,
    zone_type VARCHAR(32) NOT NULL DEFAULT 'CLUSTER_BOUNDARY',
    fill_color VARCHAR(16) NOT NULL DEFAULT '#38bdf8',
    area_sqm DOUBLE PRECISION NOT NULL DEFAULT 0,
    perimeter_m DOUBLE PRECISION NOT NULL DEFAULT 0,
    geom geometry(Polygon, 4326) NOT NULL,
    notes TEXT,
    deleted_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT chk_cad_zone_type CHECK (zone_type IN ('CLUSTER_BOUNDARY', 'FDH_AREA', 'FAT_AREA', 'RESTRICTED_ROW', 'SURVEY_AREA'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_cad_zones_org_proj_code_active
    ON cad_zones (organization_id, project_id, UPPER(code))
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_cad_zones_org_proj
    ON cad_zones (organization_id, project_id)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_cad_zones_geom_gist
    ON cad_zones USING GIST (geom);

CREATE TABLE IF NOT EXISTS cad_zones_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    code VARCHAR(80),
    name VARCHAR(160),
    zone_type VARCHAR(32),
    fill_color VARCHAR(16),
    area_sqm DOUBLE PRECISION,
    perimeter_m DOUBLE PRECISION,
    geom geometry(Polygon, 4326),
    notes TEXT,
    deleted_at TIMESTAMP,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

CREATE TABLE IF NOT EXISTS cad_annotations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    workspace_id UUID REFERENCES cad_design_workspaces(id) ON DELETE SET NULL,
    code VARCHAR(80) NOT NULL,
    title VARCHAR(160) NOT NULL,
    body TEXT,
    category VARCHAR(24) NOT NULL DEFAULT 'SURVEY_NOTE',
    photo_object_key VARCHAR(512),
    geom geometry(Point, 4326) NOT NULL,
    deleted_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    CONSTRAINT chk_cad_annotation_category CHECK (category IN ('SURVEY_NOTE', 'OBSTACLE', 'PERMIT', 'PHOTO_PIN'))
);

CREATE INDEX IF NOT EXISTS idx_cad_annotations_org_proj
    ON cad_annotations (organization_id, project_id)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_cad_annotations_geom_gist
    ON cad_annotations USING GIST (geom);

CREATE TABLE IF NOT EXISTS cad_annotations_aud (
    id UUID NOT NULL,
    rev INTEGER NOT NULL REFERENCES revinfo(id),
    revtype SMALLINT,
    organization_id UUID,
    project_id UUID,
    workspace_id UUID,
    code VARCHAR(80),
    title VARCHAR(160),
    body TEXT,
    category VARCHAR(24),
    photo_object_key VARCHAR(512),
    geom geometry(Point, 4326),
    deleted_at TIMESTAMP,
    created_at TIMESTAMP,
    updated_at TIMESTAMP,
    created_by VARCHAR(255),
    updated_by VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- Seed Marketplace SKU for QGIS Desktop Windows Sync (RFC-005 / ADR-0039)
INSERT INTO platform_packages (
    id, code, name, category, billing_type, price_monthly, min_plan_tier,
    prerequisite_codes, conflict_codes, feature_key, quota_delta_json, metadata_json,
    is_published, icon_name, badge_label, sort_order, lifecycle_status, included_in_tiers,
    created_by, updated_by
)
VALUES (
    gen_random_uuid(),
    'PKG_QGIS_DESKTOP_SYNC',
    'QGIS Desktop Live Sync & OGC API - Features Connector',
    'INTEGRATION',
    'RECURRING_MONTHLY',
    650000.00,
    'STARTER',
    '[]'::jsonb,
    '[]'::jsonb,
    'feature.gis.qgis_sync',
    '{}'::jsonb,
    '{"description": "Connect QGIS Desktop (Windows/macOS/Linux) seamlessly to K2NET via OGC API - Features (WFS 3.0), GeoPackage (.gpkg) multi-layer round-trip export/import, and the official K2NET Sync PyQGIS plugin with draft staging & optimistic locking."}'::jsonb,
    true,
    'Map',
    'QGIS SYNC',
    28,
    'PUBLISHED',
    '["PRO", "ENTERPRISE"]'::jsonb,
    'SYSTEM_MIGRATION_V106',
    'SYSTEM_MIGRATION_V106'
)
ON CONFLICT (code) DO NOTHING;
