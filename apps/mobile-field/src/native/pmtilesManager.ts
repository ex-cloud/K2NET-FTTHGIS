import { Directory, Filesystem } from "@capacitor/filesystem";
import { Preferences } from "@capacitor/preferences";
import {
  registerOfflinePmtilesArchive,
  type PMTilesSource,
} from "@k2net/map";
import {
  apiClient,
  getApiAuthToken,
  getApiBaseOrigin,
} from "@tenant-field/lib/api-client";
import { extractTenantSlug } from "@tenant-field/lib/keycloak-config";
import {
  registerOfflinePmtilesProvider,
  type OfflinePmtilesArchiveEntry,
} from "@tenant-field/lib/field-ops";
import { computeSha256Hex } from "./appUpdater";
import { isNativeMobilePlatform } from "./platform";

const PMTILES_INDEX_KEY = "k2net_mobile_pmtiles_index_v1";
const PMTILES_CACHE_NAME = "k2net-field-pmtiles-v1";
const PMTILES_DIR = "pmtiles";

export interface FieldOfflineTileBundleDto {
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

export interface CachedMapBundleRecord {
  id: string;
  projectId: string;
  name: string;
  filePath: string;
  sizeBytes: number;
  minZoom: number;
  maxZoom: number;
  bundleVersion: string;
  sha256Checksum: string | null;
  downloadedAt: number;
}

// In-memory byte store for active MapLibre range reads (populated from Filesystem or Cache API)
const loadedArchives = new Map<string, Uint8Array>();

function arrayBufferToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

class LocalBufferPMTilesSource implements PMTilesSource {
  private readonly key: string;
  private readonly bytes: Uint8Array;

  constructor(key: string, bytes: Uint8Array) {
    this.key = key;
    this.bytes = bytes;
  }

  getKey(): string {
    return this.key;
  }

  async getBytes(offset: number, length: number): Promise<{ data: ArrayBuffer }> {
    const start = Math.max(0, offset);
    const end = Math.min(this.bytes.byteLength, start + length);
    const slice = this.bytes.slice(start, end);
    return { data: slice.buffer };
  }
}

export async function fetchRemoteMapBundles(
  projectId?: string
): Promise<FieldOfflineTileBundleDto[]> {
  return apiClient<FieldOfflineTileBundleDto[]>("/api/v1/field/map-bundles", {
    method: "GET",
    params: projectId ? { projectId } : undefined,
  });
}

export async function listCachedMapBundles(): Promise<CachedMapBundleRecord[]> {
  try {
    const { value } = await Preferences.get({ key: PMTILES_INDEX_KEY });
    if (!value) return [];
    const parsed = JSON.parse(value) as CachedMapBundleRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveCachedIndex(items: CachedMapBundleRecord[]): Promise<void> {
  await Preferences.set({ key: PMTILES_INDEX_KEY, value: JSON.stringify(items) });
}

async function persistBundleBytes(bundleId: string, bytes: Uint8Array): Promise<string> {
  const filePath = `${PMTILES_DIR}/${bundleId}.pmtiles`;
  if (isNativeMobilePlatform()) {
    await Filesystem.writeFile({
      directory: Directory.Data,
      path: filePath,
      data: arrayBufferToBase64(bytes),
      recursive: true,
    });
  } else if (typeof caches !== "undefined") {
    const cache = await caches.open(PMTILES_CACHE_NAME);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await cache.put(
      `https://offline.k2net.local/${filePath}`,
      new Response(copy.buffer, {
        headers: { "Content-Type": "application/octet-stream" },
      })
    );
  }
  loadedArchives.set(bundleId, bytes);
  return filePath;
}

async function readPersistedBundleBytes(record: CachedMapBundleRecord): Promise<Uint8Array | null> {
  const cached = loadedArchives.get(record.id);
  if (cached) return cached;

  if (isNativeMobilePlatform()) {
    try {
      const res = await Filesystem.readFile({
        directory: Directory.Data,
        path: record.filePath,
      });
      if (typeof res.data === "string") {
        const bytes = base64ToUint8Array(res.data);
        loadedArchives.set(record.id, bytes);
        return bytes;
      }
    } catch {
      return null;
    }
  } else if (typeof caches !== "undefined") {
    try {
      const cache = await caches.open(PMTILES_CACHE_NAME);
      const hit = await cache.match(`https://offline.k2net.local/${record.filePath}`);
      if (hit) {
        const buf = await hit.arrayBuffer();
        const bytes = new Uint8Array(buf);
        loadedArchives.set(record.id, bytes);
        return bytes;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function registerBundleInMapLibre(record: CachedMapBundleRecord, bytes: Uint8Array): string {
  const key = `k2net-offline/${record.id}.pmtiles`;
  return registerOfflinePmtilesArchive(new LocalBufferPMTilesSource(key, bytes));
}

/**
 * Downloads a `.pmtiles` bundle from the tenant API, verifies SHA-256 checksum
 * (aborting if tampered), persists it to anti-eviction local storage, and registers
 * it with MapLibre's `pmtiles://` protocol.
 */
export async function downloadAndCacheMapBundle(
  bundle: FieldOfflineTileBundleDto
): Promise<CachedMapBundleRecord> {
  const baseOrigin = getApiBaseOrigin() || "";
  const url = `${baseOrigin}/api/v1/field/map-bundles/${encodeURIComponent(bundle.id)}/download`;
  const headers: Record<string, string> = {};
  const token = getApiAuthToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const slug = extractTenantSlug();
  if (slug && slug !== "__invalid_reserved__") headers["X-Tenant-Slug"] = slug;

  const res = await fetch(url, { method: "GET", headers });
  if (!res.ok) {
    throw new Error(`PMTILES_DOWNLOAD_HTTP_${res.status}`);
  }
  const buf = await res.arrayBuffer();
  const bytes = new Uint8Array(buf);

  if (bundle.sha256Checksum && bundle.sha256Checksum.trim()) {
    const actualSha = await computeSha256Hex(bytes);
    if (actualSha.toLowerCase() !== bundle.sha256Checksum.trim().toLowerCase()) {
      throw new Error("PMTILES_CHECKSUM_MISMATCH");
    }
  }

  const filePath = await persistBundleBytes(bundle.id, bytes);
  const record: CachedMapBundleRecord = {
    id: bundle.id,
    projectId: bundle.projectId,
    name: bundle.name,
    filePath,
    sizeBytes: bytes.byteLength,
    minZoom: bundle.minZoom,
    maxZoom: bundle.maxZoom,
    bundleVersion: bundle.bundleVersion,
    sha256Checksum: bundle.sha256Checksum,
    downloadedAt: Date.now(),
  };

  registerBundleInMapLibre(record, bytes);

  const existing = await listCachedMapBundles();
  const updated = [record, ...existing.filter((item) => item.id !== record.id)];
  await saveCachedIndex(updated);
  return record;
}

export async function removeCachedMapBundle(bundleId: string): Promise<void> {
  const existing = await listCachedMapBundles();
  const target = existing.find((item) => item.id === bundleId);
  loadedArchives.delete(bundleId);

  if (target) {
    if (isNativeMobilePlatform()) {
      try {
        await Filesystem.deleteFile({ directory: Directory.Data, path: target.filePath });
      } catch {
        // ignore already deleted file
      }
    } else if (typeof caches !== "undefined") {
      try {
        const cache = await caches.open(PMTILES_CACHE_NAME);
        await cache.delete(`https://offline.k2net.local/${target.filePath}`);
      } catch {
        // ignore cache error
      }
    }
  }
  await saveCachedIndex(existing.filter((item) => item.id !== bundleId));
}

/**
 * OWASP MASVS-STORAGE-2: Wipes all locally cached `.pmtiles` map bundles
 * during Sign Out, Workspace Switch, or Remote Device Revocation.
 */
export async function wipeAllCachedMapBundles(): Promise<void> {
  const existing = await listCachedMapBundles();
  loadedArchives.clear();

  if (isNativeMobilePlatform()) {
    await Promise.allSettled(
      existing.map((rec) =>
        Filesystem.deleteFile({ directory: Directory.Data, path: rec.filePath })
      )
    );
  } else if (typeof caches !== "undefined") {
    try {
      await caches.delete(PMTILES_CACHE_NAME);
    } catch {
      // non-fatal cleanup
    }
  }

  try {
    await Preferences.remove({ key: PMTILES_INDEX_KEY });
  } catch {
    // non-fatal cleanup
  }
}

export async function resolveLocalPmtilesForProject(
  projectId?: string | null
): Promise<OfflinePmtilesArchiveEntry | null> {
  const cached = await listCachedMapBundles();
  if (cached.length === 0) return null;

  const match = projectId
    ? cached.find((c) => c.projectId === projectId) ?? cached[0]
    : cached[0];
  if (!match) return null;

  const bytes = await readPersistedBundleBytes(match);
  if (!bytes) return null;

  const pmtilesUrl = registerBundleInMapLibre(match, bytes);
  return {
    bundleId: match.id,
    projectId: match.projectId,
    name: match.name,
    pmtilesUrl,
    maxZoom: match.maxZoom,
    sizeBytes: match.sizeBytes,
  };
}

export function bindOfflinePmtilesProvider(openBundlesManager?: () => void): void {
  registerOfflinePmtilesProvider({
    resolveOfflineArchiveForProject: resolveLocalPmtilesForProject,
    openBundlesManager,
  });
}

export function formatBundleBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
