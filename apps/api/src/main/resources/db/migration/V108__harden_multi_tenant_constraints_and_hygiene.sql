-- =============================================================================
-- V108: Multi-Tenant DB Constraint Hardening & Schema Hygiene
-- Resolves remaining live gaps from BUG-2026-12-05-AGENT1-V95-DB-CONSTRAINTS:
--   - DB-GAP-04 : asset_categories global UNIQUE(name/slug) -> per organization_id
--   - DB-GAP-02b: network_nodes global UNIQUE(osmid) -> partial per organization_id
--   - DB-GAP-05 : drop orphaned network_event_history_old (0 rows, 0 refs)
--                 (tenant_webhook_deliveries is KEPT — actively used by TenantWebhookDelivery)
--   - DB-GAP-06a: olts.network_node_id nullable FK -> network_nodes(id) ON DELETE SET NULL
--   - DB-GAP-06b: dashboard_snapshots purge orphan project_id rows + FK + composite index
--   - DB-GAP-06c: material_prices.organization_id nullable (NULL = global default baseline)
--                 + drop global UNIQUE(material_name) -> composite unique index
-- =============================================================================

-- 1. DB-GAP-04: asset_categories composite unique per organization
ALTER TABLE asset_categories DROP CONSTRAINT IF EXISTS asset_categories_name_key;
ALTER TABLE asset_categories DROP CONSTRAINT IF EXISTS asset_categories_slug_key;
DROP INDEX IF EXISTS asset_categories_name_key;
DROP INDEX IF EXISTS asset_categories_slug_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_asset_categories_org_name
    ON asset_categories (organization_id, name);

CREATE UNIQUE INDEX IF NOT EXISTS uq_asset_categories_org_slug
    ON asset_categories (organization_id, slug)
    WHERE slug IS NOT NULL;

-- 2. DB-GAP-02b: network_nodes.osmid scoped per organization (prevents cross-tenant OSM import collision)
ALTER TABLE network_nodes DROP CONSTRAINT IF EXISTS network_nodes_osmid_key;
DROP INDEX IF EXISTS network_nodes_osmid_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_network_nodes_org_osmid
    ON network_nodes (organization_id, osmid)
    WHERE osmid IS NOT NULL;

-- 3. DB-GAP-05: drop genuinely unused residual table (0 rows, 0 code references)
DROP TABLE IF EXISTS network_event_history_old;

-- 4. DB-GAP-06a: bridge Go SNMP olts table to GIS network_nodes
ALTER TABLE olts
    ADD COLUMN IF NOT EXISTS network_node_id UUID REFERENCES network_nodes(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_olts_network_node_id
    ON olts (network_node_id)
    WHERE network_node_id IS NOT NULL;

-- 5. DB-GAP-06b: dashboard_snapshots orphan cleanup, FK, & composite query index
DELETE FROM dashboard_snapshots ds
WHERE NOT EXISTS (SELECT 1 FROM projects p WHERE p.id = ds.project_id);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fk_dashboard_snapshots_project'
    ) THEN
        ALTER TABLE dashboard_snapshots
            ADD CONSTRAINT fk_dashboard_snapshots_project
            FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_dashboard_snapshots_project_recorded
    ON dashboard_snapshots (project_id, recorded_at DESC);

-- 6. DB-GAP-06c: material_prices multi-tenant override (NULL = global platform baseline catalog)
ALTER TABLE material_prices
    ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE;

ALTER TABLE material_prices DROP CONSTRAINT IF EXISTS uk_qv61c375a4n0dih1jlxp31bvx;
DROP INDEX IF EXISTS uk_qv61c375a4n0dih1jlxp31bvx;

CREATE UNIQUE INDEX IF NOT EXISTS uq_material_prices_org_name
    ON material_prices (COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), material_name);

CREATE INDEX IF NOT EXISTS idx_material_prices_org
    ON material_prices (organization_id)
    WHERE organization_id IS NOT NULL;
