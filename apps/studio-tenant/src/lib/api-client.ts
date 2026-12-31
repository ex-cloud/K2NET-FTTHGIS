import { extractTenantSlug } from "./keycloak-config";
import { isSudoRequiredPayload, requestSudoElevation } from "@k2net/auth/client";

let activeToken: string | null = null;
let activeBaseOrigin: string | null = null;
let activeTenantSlugOverride: string | null = null;
let activeFieldDeviceId: string | null = null;
let onDeviceRevokedHandler: ((reason: string) => void) | null = null;
let activeImpersonationToken: string | null = null;

export function setApiBaseOrigin(origin: string | null) {
  activeBaseOrigin = origin ? origin.replace(/\/+$/, "") : null;
}

export function getApiBaseOrigin(): string | null {
  return activeBaseOrigin;
}

export function setApiTenantSlugOverride(slug: string | null) {
  activeTenantSlugOverride = slug ? slug.trim().toLowerCase() : null;
}

export function setApiFieldDeviceId(deviceId: string | null) {
  activeFieldDeviceId = deviceId ? deviceId.trim() : null;
}

export function setOnDeviceRevokedHandler(handler: ((reason: string) => void) | null) {
  onDeviceRevokedHandler = handler;
}
let activeImpersonationSessionId: string | null = null;
let activeImpersonationRelayToken: string | null = null;

export function setImpersonationAuthToken(token: string | null) {
  activeImpersonationToken = token;
  if (typeof window !== "undefined") {
    if (token) {
      sessionStorage.setItem("k2net_impersonation_token", token);
    } else {
      sessionStorage.removeItem("k2net_impersonation_token");
    }
    localStorage.removeItem("k2net_impersonation_token");
  }
}

export function getImpersonationAuthToken(): string | null {
  if (!activeImpersonationToken && typeof window !== "undefined") {
    activeImpersonationToken = sessionStorage.getItem("k2net_impersonation_token");
    localStorage.removeItem("k2net_impersonation_token");
  }
  return activeImpersonationToken;
}

export function setApiAuthToken(token: string | null) {
  activeToken = token;
}

export function getApiAuthToken(): string | null {
  const hasImpersonationSession = Boolean(getImpersonationSessionId());
  if (hasImpersonationSession) {
    const impToken = getImpersonationAuthToken();
    if (impToken) return impToken;
  }
  return activeToken;
}

export function setImpersonationSessionId(sessionId: string | null) {
  activeImpersonationSessionId = sessionId;
  if (typeof window !== "undefined") {
    if (sessionId) {
      sessionStorage.setItem("k2net_impersonation_session_id", sessionId);
    } else {
      sessionStorage.removeItem("k2net_impersonation_session_id");
    }
    localStorage.removeItem("k2net_impersonation_session_id");
  }
}

export function getImpersonationSessionId(): string | null {
  if (!activeImpersonationSessionId && typeof window !== "undefined") {
    activeImpersonationSessionId = sessionStorage.getItem("k2net_impersonation_session_id");
    localStorage.removeItem("k2net_impersonation_session_id");
  }
  return activeImpersonationSessionId;
}

export function setImpersonationRelayToken(relayToken: string | null) {
  activeImpersonationRelayToken = relayToken;
  if (typeof window !== "undefined") {
    if (relayToken) {
      sessionStorage.setItem("k2net_impersonation_relay_token", relayToken);
    } else {
      sessionStorage.removeItem("k2net_impersonation_relay_token");
    }
    localStorage.removeItem("k2net_impersonation_relay_token");
  }
}

export function getImpersonationRelayToken(): string | null {
  if (!activeImpersonationRelayToken && typeof window !== "undefined") {
    activeImpersonationRelayToken = sessionStorage.getItem("k2net_impersonation_relay_token");
    localStorage.removeItem("k2net_impersonation_relay_token");
  }
  return activeImpersonationRelayToken;
}

// Single-flight promise lock for impersonation token refreshing
let refreshingPromise: Promise<string | null> | null = null;

/**
 * Proactively refresh the Super Admin access token using the backend relay.
 * Guarantees single-flight deduplication across concurrent API requests.
 */
export async function refreshImpersonationToken(): Promise<string | null> {
  const sessionId = getImpersonationSessionId();
  if (!sessionId) return null;

  if (refreshingPromise) {
    return refreshingPromise;
  }

  refreshingPromise = (async () => {
    try {
      const relayToken = getImpersonationRelayToken();
      const currentToken = getImpersonationAuthToken();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-Impersonation-Session-Id": sessionId,
      };
      if (relayToken) {
        headers["X-Impersonation-Relay-Token"] = relayToken;
      }
      if (currentToken) {
        headers["Authorization"] = `Bearer ${currentToken}`;
      }

      const res = await fetch("/api/v1/system/impersonate/refresh-token", {
        method: "POST",
        headers,
      });

      if (res.ok) {
        const data = await res.json();
        if (data.accessToken) {
          setImpersonationAuthToken(data.accessToken);
          return data.accessToken as string;
        }
      }
      return null;
    } catch {
      return null;
    } finally {
      refreshingPromise = null;
    }
  })();

  return refreshingPromise;
}

export interface FetchOptions extends RequestInit {
  params?: Record<string, string | number | boolean | undefined>;
  _sudoRetried?: boolean;
}

function buildRequestUrl(
  endpoint: string,
  params?: Record<string, string | number | boolean | undefined>
): string {
  const isAbsolute = /^https?:\/\//i.test(endpoint);
  const resolvedEndpoint =
    !isAbsolute && activeBaseOrigin
      ? `${activeBaseOrigin}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`
      : endpoint;
  if (!params) return resolvedEndpoint;
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val !== undefined) query.append(key, String(val));
  });
  const queryString = query.toString();
  return queryString
    ? `${resolvedEndpoint}${resolvedEndpoint.includes("?") ? "&" : "?"}${queryString}`
    : resolvedEndpoint;
}

function resolveTenantSlug(): string | null {
  if (activeTenantSlugOverride) return activeTenantSlugOverride;
  const slug = extractTenantSlug();
  return slug && slug !== "__invalid_reserved__" ? slug : null;
}

async function tryRefreshUnauthorizedRequest(
  url: string,
  customConfig: RequestInit,
  reqHeaders: Record<string, string>,
  impersonationSessionId: string | null,
  initialResponse: Response
): Promise<Response> {
  if (impersonationSessionId) {
    const newToken = await refreshImpersonationToken();
    if (!newToken) return initialResponse;
    reqHeaders["Authorization"] = `Bearer ${newToken}`;
    return fetch(url, { headers: reqHeaders, ...customConfig });
  }
  if (typeof window === "undefined") return initialResponse;

  const authBridge = (
    window as unknown as {
      __K2NET_AUTH__?: {
        updateToken?: (minValidity?: number) => Promise<boolean>;
        token?: string;
      };
    }
  ).__K2NET_AUTH__;
  if (!authBridge?.updateToken) return initialResponse;

  const refreshed = await authBridge.updateToken(30);
  if (!refreshed || !authBridge.token) return initialResponse;

  setApiAuthToken(authBridge.token);
  reqHeaders["Authorization"] = `Bearer ${authBridge.token}`;
  return fetch(url, { headers: reqHeaders, ...customConfig });
}

async function parseApiErrorMessage(response: Response): Promise<string> {
  const errorBody = await response.text().catch(() => "Unknown error");
  try {
    const parsed = JSON.parse(errorBody) as { message?: string; error?: string };
    if (parsed && typeof parsed === "object") {
      return parsed.message || parsed.error || `HTTP ${response.status} ${response.statusText}`;
    }
  } catch {
    // Not JSON
  }
  const trimmed = errorBody.trim();
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  if (
    contentType.includes("text/html") ||
    /^<!doctype\s+html/i.test(trimmed) ||
    /^<html[\s>]/i.test(trimmed)
  ) {
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      return `HTTP ${response.status} — Server temporarily unavailable. Please retry in a moment.`;
    }
    return `HTTP ${response.status} ${response.statusText || "Unexpected server error"}`;
  }
  return trimmed.length > 300 ? `${trimmed.slice(0, 300)}…` : trimmed || `HTTP ${response.status}`;
}

function notifyIfDeviceRevoked(status: number, message: string): void {
  if (status === 403 && /DEVICE_REVOKED/i.test(message) && onDeviceRevokedHandler) {
    try {
      onDeviceRevokedHandler(message);
    } catch {
      // never swallow primary API error
    }
  }
}

export async function apiClient<T = unknown>(endpoint: string, options: FetchOptions = {}): Promise<T> {
  const { params, headers = {}, _sudoRetried = false, ...customConfig } = options;
  const url = buildRequestUrl(endpoint, params);

  const isFormData = typeof FormData !== "undefined" && customConfig.body instanceof FormData;
  const reqHeaders: Record<string, string> = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...(headers as Record<string, string>),
  };

  const token = getApiAuthToken();
  if (token) {
    reqHeaders["Authorization"] = `Bearer ${token}`;
  }

  const impersonationSessionId = getImpersonationSessionId();
  if (impersonationSessionId) {
    reqHeaders["X-Impersonation-Session-Id"] = impersonationSessionId;
  }

  const tenantSlug = resolveTenantSlug();
  if (tenantSlug) {
    reqHeaders["X-Tenant-Slug"] = tenantSlug;
  }

  if (activeFieldDeviceId) {
    reqHeaders["X-Field-Device-Id"] = activeFieldDeviceId;
  }

  let response = await fetch(url, {
    headers: reqHeaders,
    ...customConfig,
  });

  if (response.status === 401) {
    response = await tryRefreshUnauthorizedRequest(
      url,
      customConfig,
      reqHeaders,
      impersonationSessionId,
      response
    );
  }

  // Fase 7.11: Intercept 403 SUDO_REQUIRED, open single-flight Sudo modal, and retry ONCE
  if (response.status === 403 && !_sudoRetried) {
    const sudoCheckPayload = await response.clone().json().catch(() => null);
    const sudoInfo = isSudoRequiredPayload(sudoCheckPayload);
    if (sudoInfo.isSudoRequired) {
      const elevated = await requestSudoElevation({
        action: sudoInfo.action,
        isBreakGlass: sudoInfo.isBreakGlass,
      });
      if (elevated) {
        return apiClient<T>(endpoint, { ...options, _sudoRetried: true });
      }
      throw new Error(sudoInfo.message || "Sudo verification is required to continue.");
    }
  }

  if (!response.ok) {
    if (response.status === 401) {
      if (impersonationSessionId) {
        setImpersonationAuthToken(null);
        setImpersonationSessionId(null);
        setImpersonationRelayToken(null);
      } else {
        setApiAuthToken(null);
      }
    }
    const extractedMessage = await parseApiErrorMessage(response);
    notifyIfDeviceRevoked(response.status, extractedMessage);
    throw new Error(extractedMessage || `HTTP ${response.status} ${response.statusText}`);
  }

  const contentType = response.headers.get("content-type");
  if (contentType && contentType.includes("application/json")) {
    return response.json();
  }
  return response.text() as unknown as T;
}
