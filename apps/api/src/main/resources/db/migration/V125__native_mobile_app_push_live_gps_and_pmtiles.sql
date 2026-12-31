-- ============================================================================
-- V125: Native Mobile App (Android/iOS) — Device Posture, Push Tokens,
--       Live GPS Telemetry (24h TTL), Offline PMTiles Bundles & Native Policy
-- Reference: RFC-010, ADR-0047, PRD-2026-12-31-MOBILE-FIELD-OPS,
--            SEC-2026-12-31-MOBILE-FIELD-THREAT-MODEL
-- ============================================================================

-- 1. Extend field_work_logs (+ Envers _aud) for BLE OPM/OTDR provenance & Anti-Mock GPS
ALTER TABLE field_work_logs
    ADD COLUMN IF NOT EXISTS measurement_source VARCHAR(32) NOT NULL DEFAULT 'MANUAL',
    ADD COLUMN IF NOT EXISTS measurement_device_name VARCHAR(128),
    ADD COLUMN IF NOT EXISTS mock_location_detected BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE field_work_logs
    DROP CONSTRAINT IF EXISTS chk_field_work_logs_measurement_source;

ALTER TABLE field_work_logs
    ADD CONSTRAINT chk_field_work_logs_measurement_source CHECK (measurement_source IN (
        'MANUAL',
        'BLE_OPM',
        'BLE_OTDR'
    ));

ALTER TABLE field_work_logs_aud
    ADD COLUMN IF NOT EXISTS measurement_source VARCHAR(32),
    ADD COLUMN IF NOT EXISTS measurement_device_name VARCHAR(128),
    ADD COLUMN IF NOT EXISTS mock_location_detected BOOLEAN;

-- 2. Per-Tenant Native Mobile Security & Eligibility Policy (0 Hardcode)
CREATE TABLE IF NOT EXISTS field_native_policies (
    id                               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id                  UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
    min_android_version              VARCHAR(24) NOT NULL DEFAULT '1.0.0',
    min_ios_version                  VARCHAR(24) NOT NULL DEFAULT '1.0.0',
    min_android_sdk                  INTEGER NOT NULL DEFAULT 28 CHECK (min_android_sdk >= 24 AND min_android_sdk <= 40),
    min_ios_major                    INTEGER NOT NULL DEFAULT 15 CHECK (min_ios_major >= 13 AND min_ios_major <= 30),
    root_jailbreak_policy            VARCHAR(24) NOT NULL DEFAULT 'WARN_AND_AUDIT',
    mock_gps_policy                  VARCHAR(24) NOT NULL DEFAULT 'BLOCK',
    require_screen_lock              BOOLEAN NOT NULL DEFAULT TRUE,
    require_biometric_unlock         BOOLEAN NOT NULL DEFAULT TRUE,
    min_free_storage_mb              INTEGER NOT NULL DEFAULT 250 CHECK (min_free_storage_mb >= 50 AND min_free_storage_mb <= 5000),
    gps_ping_interval_seconds        INTEGER NOT NULL DEFAULT 60 CHECK (gps_ping_interval_seconds >= 15 AND gps_ping_interval_seconds <= 600),
    gps_low_battery_interval_seconds INTEGER NOT NULL DEFAULT 180 CHECK (gps_low_battery_interval_seconds >= 30 AND gps_low_battery_interval_seconds <= 1800),
    live_location_ttl_hours          INTEGER NOT NULL DEFAULT 24 CHECK (live_location_ttl_hours >= 1 AND live_location_ttl_hours <= 168),
    version                          BIGINT NOT NULL DEFAULT 0,
    created_at                       TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at                       TIMESTAMP NOT NULL DEFAULT NOW(),
    created_by                       VARCHAR(255),
    updated_by                       VARCHAR(255),
    CONSTRAINT chk_field_native_root_policy CHECK (root_jailbreak_policy IN ('WARN_AND_AUDIT', 'BLOCK')),
    CONSTRAINT chk_field_native_mock_gps_policy CHECK (mock_gps_policy IN ('BLOCK', 'WARN_AND_AUDIT'))
);

CREATE TABLE IF NOT EXISTS field_native_policies_aud (
    id                               UUID NOT NULL,
    rev                              INTEGER NOT NULL REFERENCES revinfo(id),
    revtype                          SMALLINT,
    organization_id                  UUID,
    min_android_version              VARCHAR(24),
    min_ios_version                  VARCHAR(24),
    min_android_sdk                  INTEGER,
    min_ios_major                    INTEGER,
    root_jailbreak_policy            VARCHAR(24),
    mock_gps_policy                  VARCHAR(24),
    require_screen_lock              BOOLEAN,
    require_biometric_unlock         BOOLEAN,
    min_free_storage_mb              INTEGER,
    gps_ping_interval_seconds        INTEGER,
    gps_low_battery_interval_seconds INTEGER,
    live_location_ttl_hours          INTEGER,
    version                          BIGINT,
    created_at                       TIMESTAMP,
    updated_at                       TIMESTAMP,
    created_by                       VARCHAR(255),
    updated_by                       VARCHAR(255),
    PRIMARY KEY (id, rev)
);

-- 3. Registered Mobile Technician Devices, Push Tokens & Security Posture
CREATE TABLE IF NOT EXISTS field_device_tokens (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id      UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id              UUID NOT NULL,
    actor_label          VARCHAR(160),
    platform             VARCHAR(16) NOT NULL,
    device_fingerprint   VARCHAR(128) NOT NULL,
    device_name          VARCHAR(160) NOT NULL,
    os_version           VARCHAR(64),
    app_version          VARCHAR(32),
    push_token           VARCHAR(512),
    posture_status       VARCHAR(24) NOT NULL DEFAULT 'TRUSTED',
    posture_flags_json   TEXT,
    attestation_provider VARCHAR(32) NOT NULL DEFAULT 'NONE',
    last_seen_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at           TIMESTAMPTZ,
    revoked_by           VARCHAR(160),
    revoke_reason        VARCHAR(255),
    version              BIGINT NOT NULL DEFAULT 0,
    created_at           TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMP NOT NULL DEFAULT NOW(),
    created_by           VARCHAR(255),
    updated_by           VARCHAR(255),
    CONSTRAINT chk_field_device_platform CHECK (platform IN ('ANDROID', 'IOS', 'WEB_PWA')),
    CONSTRAINT chk_field_device_posture CHECK (posture_status IN ('TRUSTED', 'WARNED', 'BLOCKED')),
    CONSTRAINT chk_field_device_attestation CHECK (attestation_provider IN ('NONE', 'PLAY_INTEGRITY', 'APP_ATTEST')),
    CONSTRAINT uq_field_device_org_user_fp UNIQUE (organization_id, user_id, device_fingerprint)
);

CREATE TABLE IF NOT EXISTS field_device_tokens_aud (
    id                   UUID NOT NULL,
    rev                  INTEGER NOT NULL REFERENCES revinfo(id),
    revtype              SMALLINT,
    organization_id      UUID,
    user_id              UUID,
    actor_label          VARCHAR(160),
    platform             VARCHAR(16),
    device_fingerprint   VARCHAR(128),
    device_name          VARCHAR(160),
    os_version           VARCHAR(64),
    app_version          VARCHAR(32),
    push_token           VARCHAR(512),
    posture_status       VARCHAR(24),
    posture_flags_json   TEXT,
    attestation_provider VARCHAR(32),
    last_seen_at         TIMESTAMPTZ,
    revoked_at           TIMESTAMPTZ,
    revoked_by           VARCHAR(160),
    revoke_reason        VARCHAR(255),
    version              BIGINT,
    created_at           TIMESTAMP,
    updated_at           TIMESTAMP,
    created_by           VARCHAR(255),
    updated_by           VARCHAR(255),
    PRIMARY KEY (id, rev)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_field_device_active_push_token
    ON field_device_tokens (organization_id, push_token)
    WHERE push_token IS NOT NULL AND revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_field_device_org_user_active
    ON field_device_tokens (organization_id, user_id, last_seen_at DESC)
    WHERE revoked_at IS NULL;

-- 4. Ephemeral Live Technician Locations (24h TTL Privacy-First Dispatch Layer)
CREATE TABLE IF NOT EXISTS field_live_locations (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id        UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id             UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    technician_user_id     UUID NOT NULL,
    technician_label       VARCHAR(160),
    device_id              UUID REFERENCES field_device_tokens(id) ON DELETE SET NULL,
    latitude               DOUBLE PRECISION NOT NULL,
    longitude              DOUBLE PRECISION NOT NULL,
    accuracy_meters        DOUBLE PRECISION,
    heading                DOUBLE PRECISION,
    speed_mps              DOUBLE PRECISION,
    battery_pct            INTEGER CHECK (battery_pct IS NULL OR (battery_pct >= 0 AND battery_pct <= 100)),
    duty_status            VARCHAR(24) NOT NULL DEFAULT 'ON_DUTY',
    mock_location_detected BOOLEAN NOT NULL DEFAULT FALSE,
    recorded_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at             TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
    CONSTRAINT chk_field_live_duty_status CHECK (duty_status IN ('ON_DUTY', 'EN_ROUTE', 'ON_SITE', 'OFF_DUTY'))
);

CREATE INDEX IF NOT EXISTS idx_field_live_loc_org_proj_rec
    ON field_live_locations (organization_id, project_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_field_live_loc_org_tech_rec
    ON field_live_locations (organization_id, technician_user_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_field_live_loc_expires
    ON field_live_locations (expires_at);

-- 5. Offline Vector Map Tile Bundles (.pmtiles per Project)
CREATE TABLE IF NOT EXISTS field_offline_tile_bundles (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id    UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    project_id         UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name               VARCHAR(160) NOT NULL,
    pmtiles_object_key VARCHAR(512) NOT NULL,
    bbox_geojson       TEXT,
    size_bytes         BIGINT NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
    min_zoom           INTEGER NOT NULL DEFAULT 10 CHECK (min_zoom >= 0 AND min_zoom <= 22),
    max_zoom           INTEGER NOT NULL DEFAULT 18 CHECK (max_zoom >= 0 AND max_zoom <= 22),
    bundle_version     VARCHAR(32) NOT NULL DEFAULT '1.0.0',
    sha256_checksum    VARCHAR(64),
    version            BIGINT NOT NULL DEFAULT 0,
    created_at         TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at         TIMESTAMP NOT NULL DEFAULT NOW(),
    created_by         VARCHAR(255),
    updated_by         VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS field_offline_tile_bundles_aud (
    id                 UUID NOT NULL,
    rev                INTEGER NOT NULL REFERENCES revinfo(id),
    revtype            SMALLINT,
    organization_id    UUID,
    project_id         UUID,
    name               VARCHAR(160),
    pmtiles_object_key VARCHAR(512),
    bbox_geojson       TEXT,
    size_bytes         BIGINT,
    min_zoom           INTEGER,
    max_zoom           INTEGER,
    bundle_version     VARCHAR(32),
    sha256_checksum    VARCHAR(64),
    version            BIGINT,
    created_at         TIMESTAMP,
    updated_at         TIMESTAMP,
    created_by         VARCHAR(255),
    updated_by         VARCHAR(255),
    PRIMARY KEY (id, rev)
);

CREATE INDEX IF NOT EXISTS idx_field_tile_bundles_org_proj
    ON field_offline_tile_bundles (organization_id, project_id, created_at DESC);
