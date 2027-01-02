import { apiClient } from "@tenant-field/lib/api-client";

export interface FieldClientPolicyDto {
  appId: string;
  deepLinkScheme: string;
  minAndroidVersion: string;
  minIosVersion: string;
  minAndroidSdk: number;
  minIosMajor: number;
  rootJailbreakPolicy: "WARN_AND_AUDIT" | "BLOCK" | string;
  mockGpsPolicy: "BLOCK" | "WARN_AND_AUDIT" | string;
  requireScreenLock: boolean;
  requireBiometricUnlock: boolean;
  minFreeStorageMb: number;
  gpsPingIntervalSeconds: number;
  gpsLowBatteryIntervalSeconds: number;
  liveLocationTtlHours: number;
  pushNotificationEnabled: boolean;
}

export interface RegisterFieldDeviceRequest {
  platform: "ANDROID" | "IOS" | "WEB_PWA";
  deviceFingerprint: string;
  deviceName: string;
  osVersion: string | null;
  osApiLevelOrMajor: number | null;
  appVersion: string;
  pushToken: string | null;
  screenLockEnabled: boolean;
  biometricAvailable: boolean;
  rootedOrJailbroken: boolean;
  emulatorDetected: boolean;
  mockLocationAppDetected: boolean;
  freeStorageMb: number | null;
  attestationProvider: "NONE" | "PLAY_INTEGRITY" | "APP_ATTEST";
}

export interface FieldDeviceDto {
  id: string;
  userId: string;
  actorLabel: string;
  platform: string;
  deviceFingerprint: string;
  deviceName: string;
  osVersion: string | null;
  appVersion: string | null;
  hasPushToken: boolean;
  postureStatus: "TRUSTED" | "WARNED" | "BLOCKED" | string;
  postureFlags: string[];
  attestationProvider: string;
  lastSeenAt: string;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
}

export interface FieldLiveLocationPingRequest {
  projectId: string;
  deviceId: string | null;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  heading: number | null;
  speedMps: number | null;
  batteryPct: number | null;
  dutyStatus: "ON_DUTY" | "EN_ROUTE" | "ON_SITE" | "OFF_DUTY";
  mockLocationDetected: boolean;
  recordedAt: string;
}

export interface VerifiedWorkspaceContext {
  slug: string;
  organizationName: string;
  workspaceOrigin: string;
  realmKey: string;
  planTier: string;
  status: string;
  hasSso?: boolean;
  enforceSso?: boolean;
  allowSocialLogin?: boolean;
}

const RESERVED_SLUGS = new Set([
  "system",
  "system-gis",
  "api",
  "api-gis",
  "auth",
  "auth-gis",
  "gis",
  "console",
  "admin",
  "www",
  "default",
  "mail",
  "cdn",
]);

const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export interface ParsedWorkspaceInput {
  slug: string;
  origin: string;
  host: string;
}

function escapeRegExp(val: string): string {
  return val.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Parses a tenant onboarding QR URI (`k2netfield://onboard?tenant=ops&host=ops.kdua.net`),
 * full HTTPS workspace URL (`https://ops.kdua.net`), or plain slug (`ops`).
 * Strictly rejects reserved platform subdomains, cleartext HTTP, and foreign origins.
 */
export function parseWorkspaceOnboardingInput(
  rawInput: string,
  baseDomain = "kdua.net",
  deepLinkScheme = "k2netfield"
): ParsedWorkspaceInput | null {
  const trimmed = (rawInput || "").trim();
  if (!trimmed) return null;

  const cleanDomain = baseDomain.trim().toLowerCase();
  const domainSuffix = `.${cleanDomain}`;
  let candidateSlug = "";

  try {
    if (trimmed.toLowerCase().startsWith(`${deepLinkScheme.toLowerCase()}://`)) {
      const parsed = new URL(trimmed);
      const qTenant = (parsed.searchParams.get("tenant") || "").trim().toLowerCase();
      const qHost = (parsed.searchParams.get("host") || "").trim().toLowerCase();
      if (qTenant) {
        candidateSlug = qTenant;
      } else if (qHost.endsWith(domainSuffix)) {
        candidateSlug = qHost.slice(0, -domainSuffix.length);
      }
    } else if (/^https:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();
      if (!host.endsWith(domainSuffix)) return null;
      candidateSlug = host.slice(0, -domainSuffix.length);
    } else if (/^http:\/\//i.test(trimmed)) {
      // OWASP MASVS-NETWORK-1: reject cleartext HTTP workspaces
      return null;
    } else {
      const lower = trimmed.toLowerCase().replace(/\/+$/, "");
      const domainPattern = new RegExp(`${escapeRegExp(domainSuffix)}$`);
      candidateSlug = domainPattern.test(lower) ? lower.replace(domainPattern, "") : lower;
    }
  } catch {
    return null;
  }

  if (!SLUG_REGEX.test(candidateSlug) || RESERVED_SLUGS.has(candidateSlug)) {
    return null;
  }

  const host = `${candidateSlug}${domainSuffix}`;
  return {
    slug: candidateSlug,
    host,
    origin: `https://${host}`,
  };
}

/**
 * Verifies workspace existence & status against the tenant's public auth context endpoint.
 * Zero mock data: requires a live 200 OK response with non-suspended status.
 */
export async function verifyWorkspacePublicContext(
  parsed: ParsedWorkspaceInput
): Promise<VerifiedWorkspaceContext> {
  const url = `${parsed.origin}/api/v1/auth/tenant-context?slug=${encodeURIComponent(parsed.slug)}`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Accept: "application/json",
      "X-Tenant-Slug": parsed.slug,
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP_${res.status}`);
  }
  const data = (await res.json()) as {
    slug?: string;
    name?: string;
    realmKey?: string;
    plan?: string;
    status?: string;
    hasSso?: boolean;
    enforceSso?: boolean;
    allowSocialLogin?: boolean;
  };
  const status = (data.status || "ACTIVE").toUpperCase();
  if (status === "SUSPENDED" || status === "DELETED" || status === "INACTIVE") {
    throw new Error(`WORKSPACE_${status}`);
  }
  return {
    slug: (data.slug || parsed.slug).trim().toLowerCase(),
    organizationName: (data.name || parsed.slug).trim(),
    workspaceOrigin: parsed.origin,
    realmKey: (data.realmKey || "k2net-tenants").trim(),
    planTier: (data.plan || "FREE").trim(),
    status,
    hasSso: Boolean(data.hasSso),
    enforceSso: Boolean(data.enforceSso),
    allowSocialLogin: Boolean(data.allowSocialLogin),
  };
}

export async function fetchFieldClientPolicy(): Promise<FieldClientPolicyDto> {
  return apiClient<FieldClientPolicyDto>("/api/v1/field/native/client-policy", {
    method: "GET",
  });
}

export async function registerFieldDevice(
  request: RegisterFieldDeviceRequest
): Promise<FieldDeviceDto> {
  return apiClient<FieldDeviceDto>("/api/v1/field/devices/register", {
    method: "POST",
    body: JSON.stringify(request),
  });
}

export async function pingFieldLiveLocation(
  request: FieldLiveLocationPingRequest
): Promise<void> {
  await apiClient("/api/v1/field/locations/ping", {
    method: "POST",
    body: JSON.stringify(request),
  });
}
