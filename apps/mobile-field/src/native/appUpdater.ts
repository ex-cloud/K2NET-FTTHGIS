import { Browser } from "@capacitor/browser";
import { Preferences } from "@capacitor/preferences";
import { apiClient } from "@tenant-field/lib/api-client";
import {
  getMobilePlatformType,
  getMobileRuntimeConfig,
  isNativeMobilePlatform,
} from "./platform";

const INSTALLED_PATCH_KEY = "k2net_mobile_installed_patch_v1";
const LAST_VERSION_CHECK_KEY = "k2net_mobile_last_version_check_v1";

export type AppUpdateStatus =
  | "UP_TO_DATE"
  | "PATCH_AVAILABLE"
  | "BINARY_UPDATE_AVAILABLE"
  | "FORCE_UPDATE_REQUIRED";

export interface FieldAppVersionCheckDto {
  appId: string;
  platform: string;
  currentVersion: string;
  currentPatch: string;
  minRequiredVersion: string;
  latestVersion: string;
  latestPatch: string;
  releaseChannel: string;
  releaseNotes: string;
  updateStatus: AppUpdateStatus | string;
  forceUpdate: boolean;
  storeOrApkUrl: string | null;
  patchBundleUrl: string | null;
  patchBundleSha256: string | null;
  checkedAt: string;
}

interface NativeLiveUpdateBridge {
  applyBundle(params: {
    version: string;
    bundleUrl: string;
    sha256: string | null;
  }): Promise<void>;
}

function getNativeLiveUpdateBridge(): NativeLiveUpdateBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (
    window as unknown as { __K2NET_LIVE_UPDATE__?: NativeLiveUpdateBridge }
  ).__K2NET_LIVE_UPDATE__;
  return bridge && typeof bridge.applyBundle === "function" ? bridge : null;
}

export async function getInstalledPatchVersion(): Promise<string> {
  const runtime = getMobileRuntimeConfig();
  const fallback = `${runtime.appVersion}+0`;
  try {
    const { value } = await Preferences.get({ key: INSTALLED_PATCH_KEY });
    return value && value.trim() ? value.trim() : fallback;
  } catch {
    return fallback;
  }
}

export async function saveInstalledPatchVersion(patchVersion: string): Promise<void> {
  await Preferences.set({ key: INSTALLED_PATCH_KEY, value: patchVersion.trim() });
}

export async function loadCachedVersionCheck(): Promise<FieldAppVersionCheckDto | null> {
  try {
    const { value } = await Preferences.get({ key: LAST_VERSION_CHECK_KEY });
    return value ? (JSON.parse(value) as FieldAppVersionCheckDto) : null;
  } catch {
    return null;
  }
}

export async function checkAppVersionUpdate(): Promise<FieldAppVersionCheckDto> {
  const runtime = getMobileRuntimeConfig();
  const platform = getMobilePlatformType();
  const currentPatch = await getInstalledPatchVersion();

  const result = await apiClient<FieldAppVersionCheckDto>("/api/v1/field/native/version-check", {
    method: "GET",
    params: {
      platform,
      currentVersion: runtime.appVersion,
      currentPatch,
    },
  });

  try {
    await Preferences.set({ key: LAST_VERSION_CHECK_KEY, value: JSON.stringify(result) });
  } catch {
    // non-fatal cache write
  }
  return result;
}

export function isSafeHttpsDownloadUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export async function computeSha256Hex(buffer: ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Verifies & applies an OTA web/UI patch without touching SQLite/IndexedDB offline outbox data.
 * Enforces SHA-256 integrity verification whenever `patchBundleSha256` is provided.
 */
export async function applyOtaPatchUpdate(
  info: FieldAppVersionCheckDto
): Promise<{ appliedPatch: string; reloadRequired: boolean }> {
  const targetPatch = info.latestPatch?.trim();
  if (!targetPatch) {
    throw new Error("PATCH_METADATA_MISSING");
  }

  if (info.patchBundleUrl) {
    if (!isSafeHttpsDownloadUrl(info.patchBundleUrl)) {
      throw new Error("INSECURE_PATCH_URL");
    }

    const nativeUpdater = getNativeLiveUpdateBridge();
    if (nativeUpdater) {
      await nativeUpdater.applyBundle({
        version: targetPatch,
        bundleUrl: info.patchBundleUrl,
        sha256: info.patchBundleSha256,
      });
    } else {
      const res = await fetch(info.patchBundleUrl, { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`PATCH_DOWNLOAD_HTTP_${res.status}`);
      }
      const bytes = await res.arrayBuffer();
      if (info.patchBundleSha256 && info.patchBundleSha256.trim()) {
        const computed = await computeSha256Hex(bytes);
        if (computed.toLowerCase() !== info.patchBundleSha256.trim().toLowerCase()) {
          throw new Error("PATCH_CHECKSUM_MISMATCH");
        }
      }
    }
  }

  await saveInstalledPatchVersion(targetPatch);

  // Refresh web shell caches only (never wipe offline SQLite/IndexedDB work orders)
  if (typeof caches !== "undefined") {
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith("k2net-field-shell"))
          .map((k) => caches.delete(k))
      );
    } catch {
      // ignore cache refresh error
    }
  }

  return { appliedPatch: targetPatch, reloadRequired: true };
}

export async function openBinaryUpdateDownload(rawUrl: string | null | undefined): Promise<boolean> {
  if (!isSafeHttpsDownloadUrl(rawUrl)) {
    return false;
  }
  const safeUrl = rawUrl!.trim();
  if (isNativeMobilePlatform()) {
    await Browser.open({ url: safeUrl });
  } else if (typeof window !== "undefined") {
    window.open(safeUrl, "_blank", "noopener,noreferrer");
  }
  return true;
}
