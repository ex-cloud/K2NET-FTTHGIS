import { Capacitor } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";

export type MobilePlatformType = "ANDROID" | "IOS" | "WEB_PWA";

export interface MobileRuntimeConfig {
  appId: string;
  appVersion: string;
  deepLinkScheme: string;
  baseDomain: string;
}

const FINGERPRINT_KEY = "k2net_field_device_fingerprint_v1";

export function getMobileRuntimeConfig(): MobileRuntimeConfig {
  return {
    appId: typeof __MOBILE_APP_ID__ !== "undefined" ? __MOBILE_APP_ID__ : "net.kdua.field",
    appVersion: typeof __MOBILE_APP_VERSION__ !== "undefined" ? __MOBILE_APP_VERSION__ : "1.0.0",
    deepLinkScheme:
      typeof __MOBILE_DEEP_LINK_SCHEME__ !== "undefined"
        ? __MOBILE_DEEP_LINK_SCHEME__
        : "k2netfield",
    baseDomain:
      typeof __MOBILE_BASE_DOMAIN__ !== "undefined" ? __MOBILE_BASE_DOMAIN__ : "kdua.net",
  };
}

export function isNativeMobilePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getMobilePlatformType(): MobilePlatformType {
  try {
    const raw = Capacitor.getPlatform();
    if (raw === "android") return "ANDROID";
    if (raw === "ios") return "IOS";
  } catch {
    // fallback to web
  }
  return "WEB_PWA";
}

function generateSecureUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function getOrCreateDeviceFingerprint(): Promise<string> {
  try {
    const existing = await Preferences.get({ key: FINGERPRINT_KEY });
    if (existing.value && existing.value.trim().length >= 16) {
      return existing.value.trim();
    }
    const created = `k2m-${generateSecureUuid()}`;
    await Preferences.set({ key: FINGERPRINT_KEY, value: created });
    return created;
  } catch {
    return `k2m-${generateSecureUuid()}`;
  }
}

export async function resetDeviceFingerprint(): Promise<void> {
  try {
    await Preferences.remove({ key: FINGERPRINT_KEY });
  } catch {
    // non-fatal
  }
}
