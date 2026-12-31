import { Device } from "@capacitor/device";
import type { FieldClientPolicyDto } from "./nativeApi";
import {
  getMobilePlatformType,
  getMobileRuntimeConfig,
  getOrCreateDeviceFingerprint,
  isNativeMobilePlatform,
  type MobilePlatformType,
} from "./platform";

export type CheckOutcome = "PASS" | "WARN" | "BLOCK";

export interface DeviceCheckItem {
  id:
    | "os"
    | "webgl"
    | "camera"
    | "gps"
    | "storage"
    | "screen_lock"
    | "integrity"
    | "mock_gps";
  labelKey: string;
  outcome: CheckOutcome;
  detail: string;
}

export interface DevicePostureTelemetry {
  platform: MobilePlatformType;
  deviceFingerprint: string;
  deviceName: string;
  osVersion: string | null;
  osApiLevelOrMajor: number | null;
  appVersion: string;
  webgl2Supported: boolean;
  cameraAvailable: boolean;
  gpsAvailable: boolean;
  freeStorageMb: number | null;
  screenLockEnabled: boolean;
  biometricAvailable: boolean;
  rootedOrJailbroken: boolean;
  emulatorDetected: boolean;
  mockLocationAppDetected: boolean;
  attestationProvider: "NONE" | "PLAY_INTEGRITY" | "APP_ATTEST";
}

export interface DevicePostureReport {
  overall: CheckOutcome;
  blockedReasons: string[];
  checks: DeviceCheckItem[];
  telemetry: DevicePostureTelemetry;
}

interface NativeSecuritySignals {
  screenLockEnabled?: boolean;
  biometricAvailable?: boolean;
  rootedOrJailbroken?: boolean;
  mockLocationAppDetected?: boolean;
  freeStorageMb?: number;
  attestationProvider?: "NONE" | "PLAY_INTEGRITY" | "APP_ATTEST";
}

function readOptionalNativeSecuritySignals(): NativeSecuritySignals {
  if (typeof window === "undefined") return {};
  const bridge = (
    window as unknown as {
      __K2NET_NATIVE_SECURITY__?: { getSignals?: () => NativeSecuritySignals };
    }
  ).__K2NET_NATIVE_SECURITY__;
  if (bridge && typeof bridge.getSignals === "function") {
    try {
      return bridge.getSignals() || {};
    } catch {
      return {};
    }
  }
  return {};
}

function probeWebGL2(): boolean {
  if (typeof document === "undefined") return true;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

async function probeFreeStorageMb(): Promise<number | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) {
    return null;
  }
  try {
    const est = await navigator.storage.estimate();
    if (typeof est.quota === "number" && typeof est.usage === "number") {
      return Math.max(0, Math.round((est.quota - est.usage) / (1024 * 1024)));
    }
  } catch {
    // ignore storage estimate errors
  }
  return null;
}

function parseMajorOsNumber(osVersion: string | null): number | null {
  if (!osVersion) return null;
  const match = osVersion.match(/\d+/);
  if (!match) return null;
  const num = Number.parseInt(match[0], 10);
  return Number.isFinite(num) ? num : null;
}

export async function collectDevicePostureTelemetry(): Promise<DevicePostureTelemetry> {
  const runtime = getMobileRuntimeConfig();
  const platform = getMobilePlatformType();
  const fingerprint = await getOrCreateDeviceFingerprint();
  const nativeSignals = readOptionalNativeSecuritySignals();

  let deviceName = "Mobile Browser";
  let osVersion: string | null = null;
  let osApiLevelOrMajor: number | null = null;
  let emulatorDetected = false;

  try {
    const info = await Device.getInfo();
    deviceName = [info.manufacturer, info.model].filter(Boolean).join(" ").trim() || info.name || deviceName;
    osVersion = info.osVersion || null;
    if (platform === "ANDROID") {
      osApiLevelOrMajor =
        typeof info.androidSDKVersion === "number"
          ? info.androidSDKVersion
          : parseMajorOsNumber(info.osVersion);
    } else if (platform === "IOS") {
      osApiLevelOrMajor = parseMajorOsNumber(info.osVersion);
    }
    emulatorDetected = Boolean(info.isVirtual);
  } catch {
    // fallback for restricted browser or test runtime
  }

  const webStorageMb = await probeFreeStorageMb();
  const freeStorageMb =
    typeof nativeSignals.freeStorageMb === "number" ? nativeSignals.freeStorageMb : webStorageMb;

  const isNative = isNativeMobilePlatform();
  const cameraAvailable =
    isNative ||
    (typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia));
  const gpsAvailable =
    isNative || (typeof navigator !== "undefined" && "geolocation" in navigator);

  return {
    platform,
    deviceFingerprint: fingerprint,
    deviceName,
    osVersion,
    osApiLevelOrMajor,
    appVersion: runtime.appVersion,
    webgl2Supported: probeWebGL2(),
    cameraAvailable,
    gpsAvailable,
    freeStorageMb,
    screenLockEnabled: nativeSignals.screenLockEnabled ?? true,
    biometricAvailable: nativeSignals.biometricAvailable ?? isNative,
    rootedOrJailbroken: Boolean(nativeSignals.rootedOrJailbroken),
    emulatorDetected,
    mockLocationAppDetected: Boolean(nativeSignals.mockLocationAppDetected),
    attestationProvider: nativeSignals.attestationProvider ?? "NONE",
  };
}

function evaluateOsCheck(
  telemetry: DevicePostureTelemetry,
  minAndroidSdk: number,
  minIosMajor: number
): { item: DeviceCheckItem; blockReason?: string } {
  const baseDetail = `${telemetry.platform}${telemetry.osVersion ? ` ${telemetry.osVersion}` : ""}`;
  if (
    telemetry.platform === "ANDROID" &&
    telemetry.osApiLevelOrMajor !== null &&
    telemetry.osApiLevelOrMajor < minAndroidSdk
  ) {
    const detail = `Android API ${telemetry.osApiLevelOrMajor} < min API ${minAndroidSdk}`;
    return {
      item: { id: "os", labelKey: "fieldOps.native_check_os", outcome: "BLOCK", detail },
      blockReason: detail,
    };
  }
  if (
    telemetry.platform === "IOS" &&
    telemetry.osApiLevelOrMajor !== null &&
    telemetry.osApiLevelOrMajor < minIosMajor
  ) {
    const detail = `iOS ${telemetry.osApiLevelOrMajor} < min iOS ${minIosMajor}`;
    return {
      item: { id: "os", labelKey: "fieldOps.native_check_os", outcome: "BLOCK", detail },
      blockReason: detail,
    };
  }
  return {
    item: { id: "os", labelKey: "fieldOps.native_check_os", outcome: "PASS", detail: baseDetail },
  };
}

function evaluateStorageCheck(
  freeStorageMb: number | null,
  minFreeStorageMb: number
): { item: DeviceCheckItem; blockReason?: string } {
  if (freeStorageMb !== null && freeStorageMb < minFreeStorageMb) {
    const detail = `${freeStorageMb} MB < ${minFreeStorageMb} MB required`;
    return {
      item: { id: "storage", labelKey: "fieldOps.native_check_storage", outcome: "BLOCK", detail },
      blockReason: detail,
    };
  }
  const detail = freeStorageMb !== null ? `${freeStorageMb} MB free` : `>= ${minFreeStorageMb} MB`;
  return {
    item: { id: "storage", labelKey: "fieldOps.native_check_storage", outcome: "PASS", detail },
  };
}

function evaluateIntegrityCheck(
  telemetry: DevicePostureTelemetry,
  rootPolicy: string
): { item: DeviceCheckItem; blockReason?: string } {
  if (telemetry.rootedOrJailbroken) {
    const blocked = rootPolicy === "BLOCK";
    const detail = blocked ? "Root/Jailbreak blocked" : "Root/Jailbreak flagged (Audit)";
    return {
      item: {
        id: "integrity",
        labelKey: "fieldOps.native_check_integrity",
        outcome: blocked ? "BLOCK" : "WARN",
        detail,
      },
      blockReason: blocked ? detail : undefined,
    };
  }
  if (telemetry.emulatorDetected) {
    return {
      item: {
        id: "integrity",
        labelKey: "fieldOps.native_check_integrity",
        outcome: "WARN",
        detail: "Emulator / Simulator",
      },
    };
  }
  return {
    item: {
      id: "integrity",
      labelKey: "fieldOps.native_check_integrity",
      outcome: "PASS",
      detail: "Verified",
    },
  };
}

function evaluateMockGpsCheck(
  mockDetected: boolean,
  mockGpsPolicy: string
): { item: DeviceCheckItem; blockReason?: string } {
  if (!mockDetected) {
    return {
      item: {
        id: "mock_gps",
        labelKey: "fieldOps.native_check_mock_gps",
        outcome: "PASS",
        detail: "No spoofing detected",
      },
    };
  }
  const blocked = mockGpsPolicy === "BLOCK";
  const detail = "Mock GPS / Fake Location active";
  return {
    item: {
      id: "mock_gps",
      labelKey: "fieldOps.native_check_mock_gps",
      outcome: blocked ? "BLOCK" : "WARN",
      detail,
    },
    blockReason: blocked ? detail : undefined,
  };
}

function resolveEffectiveThresholds(policy?: Partial<FieldClientPolicyDto> | null) {
  return {
    minAndroidSdk: policy?.minAndroidSdk ?? 28,
    minIosMajor: policy?.minIosMajor ?? 15,
    minFreeStorageMb: policy?.minFreeStorageMb ?? 250,
    requireScreenLock: policy?.requireScreenLock ?? true,
    rootPolicy: (policy?.rootJailbreakPolicy || "WARN_AND_AUDIT").toUpperCase(),
    mockGpsPolicy: (policy?.mockGpsPolicy || "BLOCK").toUpperCase(),
  };
}

function summarizeOverallOutcome(checks: DeviceCheckItem[]): CheckOutcome {
  if (checks.some((c) => c.outcome === "BLOCK")) return "BLOCK";
  if (checks.some((c) => c.outcome === "WARN")) return "WARN";
  return "PASS";
}

/**
 * Evaluates collected hardware & security telemetry against tenant policy
 * (or secure enterprise baseline defaults prior to tenant onboarding).
 */
export function evaluateDevicePosture(
  telemetry: DevicePostureTelemetry,
  policy?: Partial<FieldClientPolicyDto> | null
): DevicePostureReport {
  const limits = resolveEffectiveThresholds(policy);

  const osEval = evaluateOsCheck(telemetry, limits.minAndroidSdk, limits.minIosMajor);
  const storageEval = evaluateStorageCheck(telemetry.freeStorageMb, limits.minFreeStorageMb);
  const integrityEval = evaluateIntegrityCheck(telemetry, limits.rootPolicy);
  const mockEval = evaluateMockGpsCheck(telemetry.mockLocationAppDetected, limits.mockGpsPolicy);

  const gpsBlocked = !telemetry.gpsAvailable;
  const lockBlocked = limits.requireScreenLock && !telemetry.screenLockEnabled;

  const checks: DeviceCheckItem[] = [
    osEval.item,
    {
      id: "webgl",
      labelKey: "fieldOps.native_check_webgl",
      outcome: telemetry.webgl2Supported ? "PASS" : "WARN",
      detail: telemetry.webgl2Supported ? "WebGL2 / MapLibre Ready" : "Fallback list mode",
    },
    {
      id: "camera",
      labelKey: "fieldOps.native_check_camera",
      outcome: telemetry.cameraAvailable ? "PASS" : "WARN",
      detail: telemetry.cameraAvailable ? "Available" : "Manual input fallback",
    },
    {
      id: "gps",
      labelKey: "fieldOps.native_check_gps",
      outcome: gpsBlocked ? "BLOCK" : "PASS",
      detail: telemetry.gpsAvailable ? "WGS84 GNSS Ready" : "Unavailable",
    },
    storageEval.item,
    {
      id: "screen_lock",
      labelKey: "fieldOps.native_check_screen_lock",
      outcome: lockBlocked ? "BLOCK" : "PASS",
      detail: telemetry.screenLockEnabled ? "Active" : "Disabled",
    },
    integrityEval.item,
    mockEval.item,
  ];

  const blockedReasons: string[] = [
    osEval.blockReason,
    gpsBlocked ? "GPS sensor unavailable" : undefined,
    storageEval.blockReason,
    lockBlocked ? "OS Screen Lock (PIN/Biometric) is disabled" : undefined,
    integrityEval.blockReason,
    mockEval.blockReason,
  ].filter((r): r is string => Boolean(r));

  return { overall: summarizeOverallOutcome(checks), blockedReasons, checks, telemetry };
}
