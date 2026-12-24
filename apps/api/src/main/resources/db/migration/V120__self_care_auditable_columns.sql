-- ============================================================================
-- V120: Add AuditableEntity columns (created_by, updated_by) to Wave 7 tables
-- Fixes Hibernate ddl-auto=validate on subscriber_portal_sessions &
-- wa_bot_interaction_logs (+ Hibernate Envers _aud shadow tables).
-- ============================================================================

ALTER TABLE subscriber_portal_sessions
    ADD COLUMN IF NOT EXISTS created_by VARCHAR(255),
    ADD COLUMN IF NOT EXISTS updated_by VARCHAR(255);

ALTER TABLE subscriber_portal_sessions_aud
    ADD COLUMN IF NOT EXISTS created_by VARCHAR(255),
    ADD COLUMN IF NOT EXISTS updated_by VARCHAR(255);

ALTER TABLE wa_bot_interaction_logs
    ADD COLUMN IF NOT EXISTS created_by VARCHAR(255),
    ADD COLUMN IF NOT EXISTS updated_by VARCHAR(255);

ALTER TABLE wa_bot_interaction_logs_aud
    ADD COLUMN IF NOT EXISTS created_by VARCHAR(255),
    ADD COLUMN IF NOT EXISTS updated_by VARCHAR(255);
