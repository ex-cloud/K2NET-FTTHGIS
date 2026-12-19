-- =============================================================================
-- V110: Align subscription_plans metadata & PRO has_sso with ADR-0015 & live quotas
--   - ADR-0015: Social Login (Google/GitHub) is open for ALL tiers; Enterprise
--     Corporate SSO (SAML 2.0 / OIDC / HRD / JIT) is ENTERPRISE-only.
--   - Synchronize outdated tier descriptions ("2 OLTs", "LDAP SSO") with live
--     hardware quotas (POP, OLT, ODC, ODP, RADIUS NAS, Members) & modules.
--   - Official PRO price remains Rp 2.500.000/month (Single Source of Truth).
-- =============================================================================

UPDATE subscription_plans
SET description = 'Starter 14-day evaluation trial with 1 POP, 1 OLT, 50 ODPs, 100 subscribers, and Social Login.',
    has_sso = false,
    has_api_access = false
WHERE UPPER(name) = 'FREE';

UPDATE subscription_plans
SET description = 'Starter ISP tier with up to 3 POPs, 3 OLTs, 3 RADIUS NAS, 300 ODPs, 500 subscribers, and REST API access.',
    has_sso = false,
    has_api_access = true
WHERE UPPER(name) = 'STARTER';

UPDATE subscription_plans
SET description = 'Professional ISP tier with 15 POPs, 12 OLTs, 15 RADIUS NAS, CAD Studio Pro, QGIS Desktop Sync, ISP Billing, and SNMP OLT Poller.',
    has_sso = false,
    has_api_access = true
WHERE UPPER(name) = 'PRO';

UPDATE subscription_plans
SET description = 'Enterprise Core tier with 100 POPs, 60 OLTs, 100 RADIUS NAS, Enterprise SAML/OIDC SSO, AI Copilot, IoT ODC Guard, ACS TR-069, and BGP SLA.',
    has_sso = true,
    has_api_access = true
WHERE UPPER(name) = 'ENTERPRISE';
