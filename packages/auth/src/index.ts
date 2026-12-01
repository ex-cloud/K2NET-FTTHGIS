/**
 * @k2net/auth — Public API
 *
 * Shared Keycloak OIDC SPA client and auth utilities for studio-admin and studio-tenant portals.
 * Legacy NextAuth server configuration was removed in Fase 1 Security Hardening (BUG-SEC-F1-02).
 */

export {
  logInfo,
  getCookieDomain,
  generateGravatar,
  refreshAccessToken,
  getRealmFromHost,
} from "./utils";

export * from "./client";
