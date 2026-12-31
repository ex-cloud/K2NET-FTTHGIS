import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from "idb";
import type {
  FieldOfflinePackDto,
  FieldStorageDriver,
  FieldStorageEstimate,
  FieldSyncMetaRecord,
  OfflinePackRecord,
  OutboxMutationRecord,
  PendingPhotoRecord,
} from "./types";

export const FIELD_OPS_DB_NAME = "k2net_field_ops_v1";
const FIELD_OPS_DB_VERSION = 1;

let customStorageDriver: FieldStorageDriver | null = null;

export function registerFieldStorageDriver(driver: FieldStorageDriver | null): void {
  customStorageDriver = driver;
}

export function getActiveFieldStorageDriverName(): string {
  if (customStorageDriver) return customStorageDriver.driverName;
  return hasIndexedDb() ? "indexeddb" : "memory";
}

interface FieldOpsDbSchema extends DBSchema {
  offline_packs: {
    key: string;
    value: OfflinePackRecord;
  };
  outbox_mutations: {
    key: string;
    value: OutboxMutationRecord;
    indexes: {
      by_scope: string;
      by_scope_state: [string, string];
    };
  };
  pending_photos: {
    key: string;
    value: PendingPhotoRecord;
    indexes: {
      by_scope: string;
      by_mutation: string;
    };
  };
  sync_meta: {
    key: string;
    value: FieldSyncMetaRecord;
  };
}

let dbPromise: Promise<IDBPDatabase<FieldOpsDbSchema>> | null = null;

// Ephemeral in-memory fallback when IndexedDB is unavailable (e.g. restricted private mode or jsdom unit tests)
const memoryFallback = {
  offlinePacks: new Map<string, OfflinePackRecord>(),
  outbox: new Map<string, OutboxMutationRecord>(),
  photos: new Map<string, PendingPhotoRecord>(),
  syncMeta: new Map<string, FieldSyncMetaRecord>(),
};

function hasIndexedDb(): boolean {
  return typeof globalThis !== "undefined" && typeof globalThis.indexedDB !== "undefined";
}

export function buildFieldScopeKey(tenantSlug: string, actorId: string): string {
  const cleanSlug = (tenantSlug || "").trim().toLowerCase();
  const cleanActor = (actorId || "").trim().toLowerCase();
  if (!cleanSlug || !cleanActor) {
    throw new Error("Both tenantSlug and actorId are required to build a scoped IndexedDB key.");
  }
  return `${cleanSlug}::${cleanActor}`;
}

async function getDb(): Promise<IDBPDatabase<FieldOpsDbSchema> | null> {
  if (!hasIndexedDb()) {
    return null;
  }
  if (!dbPromise) {
    dbPromise = openDB<FieldOpsDbSchema>(FIELD_OPS_DB_NAME, FIELD_OPS_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("offline_packs")) {
          db.createObjectStore("offline_packs", { keyPath: "scopeKey" });
        }
        if (!db.objectStoreNames.contains("outbox_mutations")) {
          const outboxStore = db.createObjectStore("outbox_mutations", {
            keyPath: "clientMutationId",
          });
          outboxStore.createIndex("by_scope", "scopeKey");
          outboxStore.createIndex("by_scope_state", ["scopeKey", "syncState"]);
        }
        if (!db.objectStoreNames.contains("pending_photos")) {
          const photoStore = db.createObjectStore("pending_photos", {
            keyPath: "photoId",
          });
          photoStore.createIndex("by_scope", "scopeKey");
          photoStore.createIndex("by_mutation", "clientMutationId");
        }
        if (!db.objectStoreNames.contains("sync_meta")) {
          db.createObjectStore("sync_meta", { keyPath: "scopeKey" });
        }
      },
    });
  }
  return dbPromise;
}

// ── Offline Packs ────────────────────────────────────────────────────────────

export async function saveOfflinePack(
  scopeKey: string,
  pack: FieldOfflinePackDto,
  selectedProjectId: string | null = pack.selectedProjectId
): Promise<OfflinePackRecord> {
  const record: OfflinePackRecord = {
    scopeKey,
    pack,
    downloadedAt: Date.now(),
    selectedProjectId,
  };
  if (customStorageDriver) {
    await customStorageDriver.saveOfflinePack(record);
    return record;
  }
  const db = await getDb();
  if (!db) {
    memoryFallback.offlinePacks.set(scopeKey, record);
    return record;
  }
  await db.put("offline_packs", record);
  return record;
}

export async function getOfflinePack(scopeKey: string): Promise<OfflinePackRecord | null> {
  if (customStorageDriver) {
    return customStorageDriver.getOfflinePack(scopeKey);
  }
  const db = await getDb();
  if (!db) {
    return memoryFallback.offlinePacks.get(scopeKey) ?? null;
  }
  return (await db.get("offline_packs", scopeKey)) ?? null;
}

/**
 * Finds the most recent cached offline pack strictly matching the current tenant slug.
 * Used for offline cold-reload resume on `/field` when the auth server is unreachable.
 * Because Sign Out & Workspace Switch call `clearAllFieldOpsStorage()`, a signed-out
 * device always returns `null` (fail-closed).
 */
export async function findLatestOfflinePackForTenant(
  tenantSlug: string
): Promise<{ record: OfflinePackRecord; actorId: string } | null> {
  const cleanSlug = (tenantSlug || "").trim().toLowerCase();
  if (!cleanSlug || cleanSlug === "__invalid_reserved__") return null;
  const prefix = `${cleanSlug}::`;

  let allPacks: OfflinePackRecord[];
  if (customStorageDriver) {
    allPacks = await customStorageDriver.listAllOfflinePacks();
  } else {
    const db = await getDb();
    allPacks = db
      ? await db.getAll("offline_packs")
      : Array.from(memoryFallback.offlinePacks.values());
  }

  const matching = allPacks
    .filter((rec) => rec.scopeKey.startsWith(prefix))
    .sort((a, b) => b.downloadedAt - a.downloadedAt);

  const latest = matching[0];
  if (!latest) return null;
  const actorId = latest.scopeKey.slice(prefix.length);
  if (!actorId) return null;
  return { record: latest, actorId };
}

// ── Outbox Mutations ─────────────────────────────────────────────────────────

export async function enqueueOutboxMutation(
  record: OutboxMutationRecord
): Promise<OutboxMutationRecord> {
  if (customStorageDriver) {
    await customStorageDriver.putOutboxMutation(record);
    return record;
  }
  const db = await getDb();
  if (!db) {
    memoryFallback.outbox.set(record.clientMutationId, record);
    return record;
  }
  await db.put("outbox_mutations", record);
  return record;
}

export async function listOutboxMutations(
  scopeKey: string
): Promise<OutboxMutationRecord[]> {
  if (customStorageDriver) {
    const rows = await customStorageDriver.listOutboxMutations(scopeKey);
    return rows.sort((a, b) => a.createdAt - b.createdAt);
  }
  const db = await getDb();
  const rows = db
    ? await db.getAllFromIndex("outbox_mutations", "by_scope", scopeKey)
    : Array.from(memoryFallback.outbox.values()).filter((r) => r.scopeKey === scopeKey);
  return rows.sort((a, b) => a.createdAt - b.createdAt);
}

export async function getOutboxMutation(
  clientMutationId: string
): Promise<OutboxMutationRecord | null> {
  if (customStorageDriver) {
    return customStorageDriver.getOutboxMutation(clientMutationId);
  }
  const db = await getDb();
  if (!db) {
    return memoryFallback.outbox.get(clientMutationId) ?? null;
  }
  return (await db.get("outbox_mutations", clientMutationId)) ?? null;
}

export async function updateOutboxMutation(
  record: OutboxMutationRecord
): Promise<void> {
  if (customStorageDriver) {
    await customStorageDriver.putOutboxMutation(record);
    return;
  }
  const db = await getDb();
  if (!db) {
    memoryFallback.outbox.set(record.clientMutationId, record);
    return;
  }
  await db.put("outbox_mutations", record);
}

export async function deleteOutboxMutation(
  clientMutationId: string
): Promise<void> {
  if (customStorageDriver) {
    await customStorageDriver.deleteOutboxMutation(clientMutationId);
    return;
  }
  const db = await getDb();
  if (!db) {
    memoryFallback.outbox.delete(clientMutationId);
    for (const [id, photo] of memoryFallback.photos.entries()) {
      if (photo.clientMutationId === clientMutationId) {
        memoryFallback.photos.delete(id);
      }
    }
    return;
  }
  const tx = db.transaction(["outbox_mutations", "pending_photos"], "readwrite");
  await tx.objectStore("outbox_mutations").delete(clientMutationId);
  const photoIndex = tx.objectStore("pending_photos").index("by_mutation");
  const linkedPhotos = await photoIndex.getAllKeys(clientMutationId);
  for (const photoKey of linkedPhotos) {
    await tx.objectStore("pending_photos").delete(photoKey);
  }
  await tx.done;
}

export async function pruneSyncedMutationsOlderThan(
  scopeKey: string,
  maxAgeDays = 7
): Promise<number> {
  const cutoffMs = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
  const rows = await listOutboxMutations(scopeKey);
  let removed = 0;
  for (const row of rows) {
    if (
      (row.syncState === "SYNCED" || row.syncState === "CONFLICT_PRESERVED") &&
      row.syncedAt !== null &&
      row.syncedAt < cutoffMs
    ) {
      await deleteOutboxMutation(row.clientMutationId);
      removed += 1;
    }
  }
  return removed;
}

/**
 * Removes only mutations that are already `SYNCED` for the given scopeKey.
 * Pending, Failed, and Conflict-Preserved records are strictly retained.
 */
export async function clearSyncedOutboxMutations(scopeKey: string): Promise<number> {
  const rows = await listOutboxMutations(scopeKey);
  let removed = 0;
  for (const row of rows) {
    if (row.syncState === "SYNCED") {
      await deleteOutboxMutation(row.clientMutationId);
      removed += 1;
    }
  }
  return removed;
}

// ── Pending Photos ───────────────────────────────────────────────────────────

export async function savePendingPhoto(
  record: PendingPhotoRecord
): Promise<PendingPhotoRecord> {
  if (customStorageDriver) {
    await customStorageDriver.savePendingPhoto(record);
    return record;
  }
  const db = await getDb();
  if (!db) {
    memoryFallback.photos.set(record.photoId, record);
    return record;
  }
  await db.put("pending_photos", record);
  return record;
}

export async function getPendingPhoto(
  photoId: string
): Promise<PendingPhotoRecord | null> {
  if (customStorageDriver) {
    return customStorageDriver.getPendingPhoto(photoId);
  }
  const db = await getDb();
  if (!db) {
    return memoryFallback.photos.get(photoId) ?? null;
  }
  return (await db.get("pending_photos", photoId)) ?? null;
}

export async function listPendingPhotos(
  scopeKey: string
): Promise<PendingPhotoRecord[]> {
  if (customStorageDriver) {
    return customStorageDriver.listPendingPhotos(scopeKey);
  }
  const db = await getDb();
  if (!db) {
    return Array.from(memoryFallback.photos.values()).filter(
      (p) => p.scopeKey === scopeKey
    );
  }
  return db.getAllFromIndex("pending_photos", "by_scope", scopeKey);
}

export async function markPendingPhotoUploaded(
  photoId: string,
  objectKey: string
): Promise<void> {
  const existing = await getPendingPhoto(photoId);
  if (!existing) return;
  const updated: PendingPhotoRecord = {
    ...existing,
    uploadedObjectKey: objectKey,
  };
  await savePendingPhoto(updated);
}

export async function deletePendingPhoto(photoId: string): Promise<void> {
  if (customStorageDriver) {
    await customStorageDriver.deletePendingPhoto(photoId);
    return;
  }
  const db = await getDb();
  if (!db) {
    memoryFallback.photos.delete(photoId);
    return;
  }
  await db.delete("pending_photos", photoId);
}

// ── Sync Metadata ────────────────────────────────────────────────────────────

export async function getSyncMeta(scopeKey: string): Promise<FieldSyncMetaRecord> {
  const fallback: FieldSyncMetaRecord = {
    scopeKey,
    lastSyncedAt: null,
    lastError: null,
    reauthRequired: false,
    syncedCountTotal: 0,
    conflictCountTotal: 0,
  };
  if (customStorageDriver) {
    return (await customStorageDriver.getSyncMeta(scopeKey)) ?? fallback;
  }
  const db = await getDb();
  if (!db) {
    return memoryFallback.syncMeta.get(scopeKey) ?? fallback;
  }
  return (await db.get("sync_meta", scopeKey)) ?? fallback;
}

export async function updateSyncMeta(
  scopeKey: string,
  patch: Partial<Omit<FieldSyncMetaRecord, "scopeKey">>
): Promise<FieldSyncMetaRecord> {
  const current = await getSyncMeta(scopeKey);
  const next: FieldSyncMetaRecord = {
    ...current,
    ...patch,
    scopeKey,
  };
  if (customStorageDriver) {
    await customStorageDriver.saveSyncMeta(next);
    return next;
  }
  const db = await getDb();
  if (!db) {
    memoryFallback.syncMeta.set(scopeKey, next);
    return next;
  }
  await db.put("sync_meta", next);
  return next;
}

// ── Storage Telemetry ────────────────────────────────────────────────────────

export async function estimateFieldStorageUsage(
  scopeKey: string
): Promise<FieldStorageEstimate> {
  const [outbox, photos] = await Promise.all([
    listOutboxMutations(scopeKey),
    listPendingPhotos(scopeKey),
  ]);

  const pendingCount = outbox.filter(
    (m) => m.syncState === "PENDING" || m.syncState === "SYNCING"
  ).length;
  const pendingPhotoBytes = photos.reduce((sum, p) => sum + (p.sizeBytes || 0), 0);

  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;
  if (
    typeof navigator !== "undefined" &&
    navigator.storage &&
    typeof navigator.storage.estimate === "function"
  ) {
    try {
      const est = await navigator.storage.estimate();
      browserUsageBytes = typeof est.usage === "number" ? est.usage : null;
      browserQuotaBytes = typeof est.quota === "number" ? est.quota : null;
    } catch {
      // ignore storage API errors
    }
  }

  return {
    outboxCount: outbox.length,
    pendingCount,
    pendingPhotoCount: photos.length,
    pendingPhotoBytes,
    browserUsageBytes,
    browserQuotaBytes,
  };
}

// ── Security Purge (Sign Out / Account Switch — ADR-0046) ────────────────────

export async function purgeFieldOpsScope(scopeKey: string): Promise<void> {
  if (customStorageDriver) {
    await customStorageDriver.purgeScope(scopeKey);
  }
  const db = await getDb();
  if (!db) {
    memoryFallback.offlinePacks.delete(scopeKey);
    memoryFallback.syncMeta.delete(scopeKey);
    for (const [id, item] of memoryFallback.outbox.entries()) {
      if (item.scopeKey === scopeKey) memoryFallback.outbox.delete(id);
    }
    for (const [id, photo] of memoryFallback.photos.entries()) {
      if (photo.scopeKey === scopeKey) memoryFallback.photos.delete(id);
    }
    return;
  }

  const tx = db.transaction(
    ["offline_packs", "outbox_mutations", "pending_photos", "sync_meta"],
    "readwrite"
  );
  await tx.objectStore("offline_packs").delete(scopeKey);
  await tx.objectStore("sync_meta").delete(scopeKey);

  const outboxKeys = await tx
    .objectStore("outbox_mutations")
    .index("by_scope")
    .getAllKeys(scopeKey);
  for (const k of outboxKeys) {
    await tx.objectStore("outbox_mutations").delete(k);
  }

  const photoKeys = await tx
    .objectStore("pending_photos")
    .index("by_scope")
    .getAllKeys(scopeKey);
  for (const k of photoKeys) {
    await tx.objectStore("pending_photos").delete(k);
  }
  await tx.done;
}

/**
 * Completely wipes all Field Ops IndexedDB caches & outbox records.
 * Mandatory hook called during Sign Out and Tenant Workspace Switch
 * to prevent cross-account data leaks on shared technician phones.
 */
export async function clearAllFieldOpsStorage(): Promise<void> {
  if (customStorageDriver) {
    try {
      await customStorageDriver.clearAll();
    } catch {
      // continue wiping fallback stores
    }
  }
  memoryFallback.offlinePacks.clear();
  memoryFallback.outbox.clear();
  memoryFallback.photos.clear();
  memoryFallback.syncMeta.clear();
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem("k2net_field_last_gps");
    } catch {
      // ignore storage errors
    }
  }

  if (!hasIndexedDb()) return;

  try {
    if (dbPromise) {
      const db = await dbPromise;
      db.close();
      dbPromise = null;
    }
    await deleteDB(FIELD_OPS_DB_NAME);
  } catch {
    // Fallback: clear all stores if deleteDB is blocked by another open tab
    try {
      const db = await getDb();
      if (db) {
        const tx = db.transaction(
          ["offline_packs", "outbox_mutations", "pending_photos", "sync_meta"],
          "readwrite"
        );
        await Promise.all([
          tx.objectStore("offline_packs").clear(),
          tx.objectStore("outbox_mutations").clear(),
          tx.objectStore("pending_photos").clear(),
          tx.objectStore("sync_meta").clear(),
        ]);
        await tx.done;
      }
    } catch {
      // non-fatal cleanup fallback
    }
  }
}
