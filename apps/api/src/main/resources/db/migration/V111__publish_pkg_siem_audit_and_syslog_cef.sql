-- =============================================================================
-- V111: Publish PKG_SIEM_AUDIT (Advanced Forensic Audit & SIEM Exporter)
--       Wave 1 of PLAN-2026-12-05 (Java Spring Boot + Go gateway-audit:5009)
--
-- Features enabled:
--   - Entitlement gated by feature.security.siem_exporter (PRO add-on / ENTERPRISE included)
--   - Native CEF (ArcSight/QRadar) & RFC-5424 Syslog formatting + TLS relay (tls://host:6514)
--   - Tamper-evident Forensic Audit Batch Export (CEF / JSONL / CSV + X-Forensic-SHA256)
-- =============================================================================

UPDATE platform_packages
SET is_published = true,
    lifecycle_status = 'PUBLISHED',
    min_plan_tier = 'PRO',
    included_in_tiers = '["ENTERPRISE"]',
    feature_key = 'feature.security.siem_exporter',
    badge_label = 'ISO-27001 SIEM',
    updated_at = NOW()
WHERE code = 'PKG_SIEM_AUDIT';
