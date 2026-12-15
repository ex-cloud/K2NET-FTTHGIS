-- =============================================================================
-- Flyway V100: Fase 3 BSS Patch — Allow PPPoE Username Reuse After TERMINATED
-- =============================================================================
-- Business rationale:
--   When a subscriber contract is TERMINATED, the historical contract remains
--   immutable for financial/billing audit trail. If the subscriber later
--   re-subscribes (re-activation), ISP field operations commonly reuse the
--   existing PPPoE credential provisioned on their ONT.
--   Therefore, organization-wide PPPoE username uniqueness MUST apply only to
--   non-terminated subscriptions (status <> 'TERMINATED'), matching
--   uq_sub_org_active_customer.
-- =============================================================================

DROP INDEX IF EXISTS uq_sub_org_pppoe_username;

CREATE UNIQUE INDEX IF NOT EXISTS uq_sub_org_pppoe_username
    ON subscriber_subscriptions (organization_id, LOWER(pppoe_username))
    WHERE deleted_at IS NULL
      AND status <> 'TERMINATED'
      AND pppoe_username IS NOT NULL
      AND pppoe_username <> '';
