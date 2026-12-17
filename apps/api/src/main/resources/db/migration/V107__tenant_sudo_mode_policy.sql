-- V107: Global Tenant Sudo Mode Governance Policy (Wave A.3)
-- Allows Tenant Admins to enforce strict no-grace Sudo Mode and control whether
-- CAD workspace lock actions require Sudo Mode (core security actions remain mandatory).

ALTER TABLE tenant_security_policies
    ADD COLUMN IF NOT EXISTS sudo_strict_no_grace BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS sudo_require_cad_lock BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE tenant_security_policies_aud
    ADD COLUMN IF NOT EXISTS sudo_strict_no_grace BOOLEAN,
    ADD COLUMN IF NOT EXISTS sudo_require_cad_lock BOOLEAN;
