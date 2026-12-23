-- ============================================================================
-- V117: Wave 5 Marketplace V2 — PKG_BOOSTER_POP_RADIUS
-- Micro-Booster +5 POP & +5 RADIUS NAS (Capacity Booster)
-- Engine: Java 21 (ProjectQuotaService + RadiusService + TenantUsageTelemetry)
-- ============================================================================

INSERT INTO platform_packages (
    id,
    code,
    name,
    category,
    billing_type,
    price_monthly,
    min_plan_tier,
    prerequisite_codes,
    conflict_codes,
    feature_key,
    quota_delta_json,
    metadata_json,
    is_published,
    icon_name,
    badge_label,
    sort_order,
    lifecycle_status,
    included_in_tiers,
    created_by,
    updated_by
)
VALUES (
    gen_random_uuid(),
    'PKG_BOOSTER_POP_RADIUS',
    'Micro-Booster +5 POP & +5 RADIUS NAS',
    'CAPACITY_BOOSTER',
    'RECURRING_MONTHLY',
    400000.00,
    'FREE',
    '[]'::jsonb,
    '[]'::jsonb,
    NULL,
    '{"deltaPops": 5, "deltaRadiusNas": 5}'::jsonb,
    '{"description": "Ekspansi kapasitas +5 Point of Presence (POP) & +5 Router RADIUS NAS/BNG tambahan secara instan tanpa perlu upgrade paket utama. Cocok untuk ekspansi kecamatan atau tower distribusi baru."}'::jsonb,
    TRUE,
    'Server',
    'POP + NAS',
    5,
    'PUBLISHED',
    '[]'::jsonb,
    'SYSTEM_MIGRATION_V117',
    'SYSTEM_MIGRATION_V117'
)
ON CONFLICT (code) DO UPDATE
SET name             = EXCLUDED.name,
    category         = EXCLUDED.category,
    billing_type     = EXCLUDED.billing_type,
    price_monthly    = EXCLUDED.price_monthly,
    min_plan_tier    = EXCLUDED.min_plan_tier,
    prerequisite_codes = EXCLUDED.prerequisite_codes,
    conflict_codes   = EXCLUDED.conflict_codes,
    feature_key      = EXCLUDED.feature_key,
    quota_delta_json = EXCLUDED.quota_delta_json,
    metadata_json    = EXCLUDED.metadata_json,
    is_published     = EXCLUDED.is_published,
    icon_name        = EXCLUDED.icon_name,
    badge_label      = EXCLUDED.badge_label,
    sort_order       = EXCLUDED.sort_order,
    lifecycle_status = EXCLUDED.lifecycle_status,
    included_in_tiers = EXCLUDED.included_in_tiers,
    updated_at       = NOW(),
    updated_by       = 'SYSTEM_MIGRATION_V117';
