import { apiClient } from "../api-client";

export interface TenantFieldNativePolicyDto {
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

export interface UpdateTenantFieldNativePolicyRequest {
  minAndroidVersion?: string;
  minIosVersion?: string;
  minAndroidSdk?: number;
  minIosMajor?: number;
  rootJailbreakPolicy?: "WARN_AND_AUDIT" | "BLOCK";
  mockGpsPolicy?: "BLOCK" | "WARN_AND_AUDIT";
  requireScreenLock?: boolean;
  requireBiometricUnlock?: boolean;
  minFreeStorageMb?: number;
  gpsPingIntervalSeconds?: number;
  gpsLowBatteryIntervalSeconds?: number;
  liveLocationTtlHours?: number;
}

export interface RegisteredFieldDeviceDto {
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

export interface FieldPushTestResultDto {
  deviceId: string;
  platform: string;
  mode: string;
  status: string;
  provider: string;
  deliveredCount: number;
  failedCount: number;
  invalidTokensCleaned: number;
  message: string;
}

export interface LiveTechnicianLocationDto {
  id: string;
  projectId: string;
  technicianUserId: string;
  technicianLabel: string;
  deviceId: string | null;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  heading: number | null;
  speedMps: number | null;
  batteryPct: number | null;
  dutyStatus: "ON_DUTY" | "EN_ROUTE" | "ON_SITE" | "OFF_DUTY" | string;
  mockLocationDetected: boolean;
  recordedAt: string;
  expiresAt: string;
}

export interface TenantOnboardingQrDto {
  tenantSlug: string;
  tenantName: string;
  workspaceUrl: string;
  appId: string;
  deepLinkScheme: string;
  deepLinkOnboardingUri: string;
  issuedAt: string;
}

export interface TenantOfflineTileBundleDto {
  id: string;
  projectId: string;
  name: string;
  pmtilesObjectKey: string;
  bboxGeojson: string | null;
  sizeBytes: number;
  minZoom: number;
  maxZoom: number;
  bundleVersion: string;
  sha256Checksum: string | null;
}

export interface RegisterOfflineTileBundlePayload {
  projectId: string;
  name: string;
  pmtilesObjectKey: string;
  sizeBytes?: number;
  minZoom?: number;
  maxZoom?: number;
  bundleVersion?: string;
  sha256Checksum?: string;
}

export async function fetchTenantMobilePolicy(): Promise<TenantFieldNativePolicyDto> {
  return apiClient<TenantFieldNativePolicyDto>("/api/v1/field/native/client-policy", {
    method: "GET",
  });
}

export async function updateTenantMobilePolicy(
  payload: UpdateTenantFieldNativePolicyRequest
): Promise<TenantFieldNativePolicyDto> {
  return apiClient<TenantFieldNativePolicyDto>("/api/v1/field/native/client-policy", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function fetchRegisteredFieldDevices(): Promise<RegisteredFieldDeviceDto[]> {
  return apiClient<RegisteredFieldDeviceDto[]>("/api/v1/field/devices", {
    method: "GET",
  });
}

export async function revokeRegisteredFieldDevice(
  deviceId: string,
  reason?: string
): Promise<RegisteredFieldDeviceDto> {
  return apiClient<RegisteredFieldDeviceDto>(`/api/v1/field/devices/${encodeURIComponent(deviceId)}`, {
    method: "DELETE",
    body: JSON.stringify({ reason: reason?.trim() || undefined }),
  });
}

export async function sendTestPushToFieldDevice(
  deviceId: string
): Promise<FieldPushTestResultDto> {
  return apiClient<FieldPushTestResultDto>(
    `/api/v1/field/devices/${encodeURIComponent(deviceId)}/test-push`,
    { method: "POST" }
  );
}

export async function fetchLiveTechnicianLocations(
  projectId?: string
): Promise<LiveTechnicianLocationDto[]> {
  return apiClient<LiveTechnicianLocationDto[]>("/api/v1/field/locations/live", {
    method: "GET",
    params: projectId ? { projectId } : undefined,
  });
}

export async function fetchTenantOnboardingQrPayload(): Promise<TenantOnboardingQrDto> {
  return apiClient<TenantOnboardingQrDto>("/api/v1/field/onboarding/qr-payload", {
    method: "GET",
  });
}

export async function fetchTenantOfflineMapBundles(
  projectId?: string
): Promise<TenantOfflineTileBundleDto[]> {
  return apiClient<TenantOfflineTileBundleDto[]>("/api/v1/field/map-bundles", {
    method: "GET",
    params: projectId ? { projectId } : undefined,
  });
}

export async function registerTenantOfflineMapBundle(
  payload: RegisterOfflineTileBundlePayload
): Promise<TenantOfflineTileBundleDto> {
  return apiClient<TenantOfflineTileBundleDto>("/api/v1/field/map-bundles", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
