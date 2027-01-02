import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { Preferences } from "@capacitor/preferences";
import { setApiAuthToken } from "@tenant-field/lib/api-client";
import type { VerifiedWorkspaceContext } from "./nativeApi";
import { getMobileRuntimeConfig, isNativeMobilePlatform } from "./platform";
import { loadOidcSession, saveOidcSession, type StoredOidcSession } from "./secureStorage";

const PKCE_STATE_KEY = "k2net_mobile_pkce_state_v1";

interface PendingPkceState {
  codeVerifier: string;
  state: string;
  redirectUri: string;
  realm: string;
  authServerUrl: string;
  clientId: string;
  createdAtMs: number;
}

interface TokenEndpointResponse {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  expires_in?: number;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function generateRandomVerifier(lengthBytes = 48): string {
  const bytes = new Uint8Array(lengthBytes);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function computePkceChallengeS256(verifier: string): Promise<string> {
  const encoded = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return base64UrlEncode(new Uint8Array(digest));
}

export function parseJwtClaims(token: string): Record<string, unknown> {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return {};
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    return JSON.parse(atob(padded)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function resolveKeycloakConfig(workspace: VerifiedWorkspaceContext) {
  const authServerUrl = (
    import.meta.env.VITE_KEYCLOAK_URL || "https://auth-gis.kdua.net"
  ).replace(/\/+$/, "");
  const clientId = import.meta.env.VITE_KEYCLOAK_CLIENT_ID || "ftth-gis-frontend";
  const realm = workspace.realmKey || "k2net-tenants";
  const runtime = getMobileRuntimeConfig();
  const redirectUri = isNativeMobilePlatform()
    ? `${runtime.deepLinkScheme}://auth/callback`
    : `${window.location.origin}/auth/callback`;
  return { authServerUrl, clientId, realm, redirectUri };
}

function buildStoredSession(tokenResp: TokenEndpointResponse): StoredOidcSession {
  const claims = parseJwtClaims(tokenResp.access_token);
  const sub = typeof claims.sub === "string" && claims.sub ? claims.sub : "";
  const label =
    (typeof claims.email === "string" && claims.email) ||
    (typeof claims.preferred_username === "string" && claims.preferred_username) ||
    sub;
  const expiresInSec = typeof tokenResp.expires_in === "number" ? tokenResp.expires_in : 300;
  return {
    accessToken: tokenResp.access_token,
    refreshToken: tokenResp.refresh_token ?? null,
    idToken: tokenResp.id_token ?? null,
    expiresAtMs: Date.now() + expiresInSec * 1000,
    userId: sub,
    actorLabel: label,
  };
}

async function exchangeCodeForSession(
  code: string,
  pkce: PendingPkceState
): Promise<StoredOidcSession> {
  const tokenUrl = `${pkce.authServerUrl}/realms/${encodeURIComponent(pkce.realm)}/protocol/openid-connect/token`;
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: pkce.clientId,
    code,
    redirect_uri: pkce.redirectUri,
    code_verifier: pkce.codeVerifier,
  });

  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  if (!res.ok) {
    throw new Error(`OIDC token exchange failed (HTTP ${res.status})`);
  }
  const tokenResp = (await res.json()) as TokenEndpointResponse;
  if (!tokenResp.access_token) {
    throw new Error("OIDC token exchange returned empty access_token");
  }
  const session = buildStoredSession(tokenResp);
  await saveOidcSession(session);
  return session;
}

/**
 * First-party K2NET monochrome credentials sign-in against the tenant's Keycloak realm
 * (standard OAuth 2.0 Direct Access Grant over TLS; passwords are never stored on device).
 * Accounts requiring MFA/SSO receive a structured MFA_OR_ACTION_REQUIRED code to switch
 * cleanly to the RFC 8252 System Browser flow.
 */
export async function signInWithCredentials(
  workspace: VerifiedWorkspaceContext,
  username: string,
  password: string
): Promise<StoredOidcSession> {
  const cfg = resolveKeycloakConfig(workspace);
  const tokenUrl = `${cfg.authServerUrl}/realms/${encodeURIComponent(cfg.realm)}/protocol/openid-connect/token`;
  const form = new URLSearchParams({
    grant_type: "password",
    client_id: cfg.clientId,
    username: username.trim(),
    password,
    scope: "openid profile email",
  });

  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });

  if (!res.ok) {
    let errCode = "";
    let errDesc = "";
    try {
      const payload = (await res.json()) as { error?: string; error_description?: string };
      errCode = (payload.error || "").toLowerCase();
      errDesc = (payload.error_description || "").toLowerCase();
    } catch {
      // non-JSON response
    }
    if (
      errDesc.includes("not fully set up") ||
      errDesc.includes("otp") ||
      errDesc.includes("mfa") ||
      errCode === "interaction_required"
    ) {
      throw new Error("MFA_OR_ACTION_REQUIRED");
    }
    if (res.status === 401 || errCode === "invalid_grant") {
      throw new Error("INVALID_CREDENTIALS");
    }
    throw new Error(`OIDC_LOGIN_HTTP_${res.status}`);
  }

  const tokenResp = (await res.json()) as TokenEndpointResponse;
  if (!tokenResp.access_token) {
    throw new Error("OIDC_EMPTY_TOKEN");
  }
  const session = buildStoredSession(tokenResp);
  await saveOidcSession(session);
  return session;
}

/**
 * Initiates RFC 8252 OIDC Authorization Code + PKCE (S256) login via System Browser
 * (Chrome Custom Tabs on Android / ASWebAuthenticationSession on iOS; full redirect on Web).
 */
export async function startOidcPkceSignIn(
  workspace: VerifiedWorkspaceContext
): Promise<StoredOidcSession | null> {
  const cfg = resolveKeycloakConfig(workspace);
  const codeVerifier = generateRandomVerifier(48);
  const codeChallenge = await computePkceChallengeS256(codeVerifier);
  const state = generateRandomVerifier(24);

  const pending: PendingPkceState = {
    codeVerifier,
    state,
    redirectUri: cfg.redirectUri,
    realm: cfg.realm,
    authServerUrl: cfg.authServerUrl,
    clientId: cfg.clientId,
    createdAtMs: Date.now(),
  };
  await Preferences.set({ key: PKCE_STATE_KEY, value: JSON.stringify(pending) });

  const authUrl = new URL(
    `${cfg.authServerUrl}/realms/${encodeURIComponent(cfg.realm)}/protocol/openid-connect/auth`
  );
  authUrl.searchParams.set("client_id", cfg.clientId);
  authUrl.searchParams.set("redirect_uri", cfg.redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid profile email");
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("state", state);

  if (!isNativeMobilePlatform()) {
    window.location.assign(authUrl.toString());
    return null;
  }

  return new Promise<StoredOidcSession>((resolve, reject) => {
    let settled = false;
    let callbackReceived = false;
    let cancelTimer: number | null = null;

    const cleanupAndSettle = async (fn: () => void) => {
      if (settled) return;
      settled = true;
      if (cancelTimer !== null) {
        window.clearTimeout(cancelTimer);
        cancelTimer = null;
      }
      try {
        await urlListener.remove();
        await browserListener.remove();
        await Browser.close();
      } catch {
        // ignore close errors
      }
      fn();
    };

    const urlListenerPromise = App.addListener("appUrlOpen", (event) => {
      if (!event.url.startsWith(cfg.redirectUri)) return;
      callbackReceived = true;
      if (cancelTimer !== null) {
        window.clearTimeout(cancelTimer);
        cancelTimer = null;
      }
      void (async () => {
        try {
          const parsed = new URL(event.url);
          const returnedState = parsed.searchParams.get("state");
          const code = parsed.searchParams.get("code");
          const errCode = parsed.searchParams.get("error");
          if (errCode) throw new Error(`OIDC_ERROR_${errCode}`);
          if (!code || returnedState !== state) {
            throw new Error("OIDC_STATE_MISMATCH");
          }
          await Preferences.remove({ key: PKCE_STATE_KEY });
          const session = await exchangeCodeForSession(code, pending);
          await cleanupAndSettle(() => resolve(session));
        } catch (err) {
          await cleanupAndSettle(() => reject(err));
        }
      })();
    });

    // Android Chrome Custom Tabs frequently fires `browserFinished` 50-300ms BEFORE
    // `appUrlOpen` delivers `k2netfield://auth/callback`. Wait 1500ms before treating
    // it as a user cancellation.
    const browserListenerPromise = Browser.addListener("browserFinished", () => {
      if (settled || callbackReceived) return;
      cancelTimer = window.setTimeout(() => {
        if (!settled && !callbackReceived) {
          void cleanupAndSettle(() => reject(new Error("OIDC_CANCELLED")));
        }
      }, 1500);
    });

    let urlListener: { remove: () => Promise<void> } = { remove: async () => {} };
    let browserListener: { remove: () => Promise<void> } = { remove: async () => {} };

    void Promise.all([urlListenerPromise, browserListenerPromise]).then(([u, b]) => {
      urlListener = u;
      browserListener = b;
      return Browser.open({ url: authUrl.toString(), presentationStyle: "popover" });
    }).catch((err) => {
      void cleanupAndSettle(() => reject(err));
    });
  });
}

/**
 * Completes OIDC PKCE callback when running in browser dev/preview mode.
 */
export async function completeWebOidcCallbackIfPresent(): Promise<StoredOidcSession | null> {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const state = params.get("state");
  if (!code || !state) return null;

  const { value } = await Preferences.get({ key: PKCE_STATE_KEY });
  if (!value) return null;
  const pending = JSON.parse(value) as PendingPkceState;
  await Preferences.remove({ key: PKCE_STATE_KEY });

  if (pending.state !== state) {
    throw new Error("OIDC_STATE_MISMATCH");
  }
  const session = await exchangeCodeForSession(code, pending);
  window.history.replaceState({}, document.title, "/");
  return session;
}

let inFlightRefresh: Promise<StoredOidcSession | null> | null = null;

/**
 * Refreshes access token via Keycloak refresh_token grant (single-flight).
 */
export async function refreshOidcSession(
  workspace: VerifiedWorkspaceContext,
  minValiditySec = 30
): Promise<StoredOidcSession | null> {
  const existing = await loadOidcSession();
  if (!existing) return null;
  if (existing.expiresAtMs - Date.now() > minValiditySec * 1000) {
    return existing;
  }
  if (!existing.refreshToken) {
    return null;
  }
  if (inFlightRefresh) return inFlightRefresh;

  inFlightRefresh = (async () => {
    try {
      const cfg = resolveKeycloakConfig(workspace);
      const tokenUrl = `${cfg.authServerUrl}/realms/${encodeURIComponent(cfg.realm)}/protocol/openid-connect/token`;
      const form = new URLSearchParams({
        grant_type: "refresh_token",
        client_id: cfg.clientId,
        refresh_token: existing.refreshToken!,
      });
      const res = await fetch(tokenUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      });
      if (!res.ok) return null;
      const tokenResp = (await res.json()) as TokenEndpointResponse;
      if (!tokenResp.access_token) return null;
      const next: StoredOidcSession = {
        ...buildStoredSession(tokenResp),
        refreshToken: tokenResp.refresh_token ?? existing.refreshToken,
      };
      await saveOidcSession(next);
      return next;
    } catch {
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

/**
 * Exposes the standard `window.__K2NET_AUTH__` bridge so reused `apiClient`
 * transparently refreshes expired access tokens on 401 responses.
 */
export function bindGlobalMobileAuthBridge(
  workspace: VerifiedWorkspaceContext,
  initialToken: string
): void {
  if (typeof window === "undefined") return;
  const bridge = {
    token: initialToken,
    updateToken: async (minValidity = 30): Promise<boolean> => {
      const refreshed = await refreshOidcSession(workspace, minValidity);
      if (refreshed?.accessToken) {
        bridge.token = refreshed.accessToken;
        setApiAuthToken(refreshed.accessToken);
        return true;
      }
      return false;
    },
  };
  (window as unknown as { __K2NET_AUTH__?: typeof bridge }).__K2NET_AUTH__ = bridge;
}
