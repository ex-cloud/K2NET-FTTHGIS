import { submitFieldSyncBatch, uploadFieldSurveyPhoto } from "./fieldApi";
import {
  deletePendingPhoto,
  enqueueOutboxMutation,
  getPendingPhoto,
  listOutboxMutations,
  markPendingPhotoUploaded,
  pruneSyncedMutationsOlderThan,
  savePendingPhoto,
  updateOutboxMutation,
  updateSyncMeta,
} from "./fieldDb";
import type {
  FieldSyncBatchRequest,
  FieldSyncBatchResponse,
  FieldSyncMutationRequest,
  FieldSyncMutationResult,
  FieldSyncRunSummary,
  OutboxMutationRecord,
  PendingPhotoRecord,
} from "./types";

const MAX_BATCH_CHUNK_SIZE = 50;
const BASE_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 300_000;
const REAUTH_MESSAGE = "Session expired — please re-authenticate to sync.";

export interface FieldSyncAdapters {
  uploadPhoto: (
    projectId: string,
    blob: Blob,
    fileName: string
  ) => Promise<{ photoObjectKey: string }>;
  submitBatch: (request: FieldSyncBatchRequest) => Promise<FieldSyncBatchResponse>;
  isOnline: () => boolean;
}

const defaultAdapters: FieldSyncAdapters = {
  uploadPhoto: uploadFieldSurveyPhoto,
  submitBatch: submitFieldSyncBatch,
  isOnline: () =>
    typeof navigator === "undefined" ? true : navigator.onLine !== false,
};

const activeFlushes = new Map<string, Promise<FieldSyncRunSummary>>();

export function generateClientMutationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function computeNextBackoffMs(attemptCount: number): number {
  const exp = Math.max(0, attemptCount - 1);
  return Math.min(BASE_BACKOFF_MS * Math.pow(2, exp), MAX_BACKOFF_MS);
}

function isAuthErrorMessage(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || "");
  return /\b401\b|unauthorized|token expired|invalid token/i.test(msg);
}

export async function queueFieldMutation(params: {
  scopeKey: string;
  mutation: Omit<FieldSyncMutationRequest, "clientMutationId" | "deviceRecordedAt"> & {
    clientMutationId?: string;
    deviceRecordedAt?: string;
  };
  photo?: {
    blob: Blob;
    fileName: string;
    mimeType: string;
  } | null;
  summaryLabel?: string;
}): Promise<OutboxMutationRecord> {
  const clientMutationId =
    params.mutation.clientMutationId ?? generateClientMutationId();
  const deviceRecordedAt =
    params.mutation.deviceRecordedAt ?? new Date().toISOString();

  let pendingPhotoId: string | null = null;
  if (params.photo) {
    pendingPhotoId = `photo_${clientMutationId}`;
    const photoRecord: PendingPhotoRecord = {
      photoId: pendingPhotoId,
      scopeKey: params.scopeKey,
      clientMutationId,
      projectId: params.mutation.projectId,
      fileName: params.photo.fileName,
      mimeType: params.photo.mimeType,
      sizeBytes: params.photo.blob.size,
      blob: params.photo.blob,
      uploadedObjectKey: null,
      createdAt: Date.now(),
    };
    await savePendingPhoto(photoRecord);
  }

  const record: OutboxMutationRecord = {
    clientMutationId,
    scopeKey: params.scopeKey,
    payload: {
      ...params.mutation,
      clientMutationId,
      deviceRecordedAt,
    },
    pendingPhotoId,
    summaryLabel: params.summaryLabel,
    syncState: "PENDING",
    attemptCount: 0,
    nextRetryAt: null,
    lastError: null,
    serverMessage: null,
    serverWorkLogId: null,
    serverTargetResourceId: null,
    geofenceWarning: false,
    distanceToTargetMeters: null,
    createdAt: Date.now(),
    syncedAt: null,
  };

  return enqueueOutboxMutation(record);
}

type PhotoPrepOutcome =
  | { status: "READY"; record: OutboxMutationRecord }
  | { status: "REAUTH" }
  | { status: "DEFERRED" };

async function prepareMutationPhoto(
  scopeKey: string,
  row: OutboxMutationRecord,
  adapters: FieldSyncAdapters
): Promise<PhotoPrepOutcome> {
  const working: OutboxMutationRecord = { ...row, syncState: "SYNCING" };
  await updateOutboxMutation(working);

  if (!working.pendingPhotoId || working.payload.photoObjectKey) {
    return { status: "READY", record: working };
  }

  const photo = await getPendingPhoto(working.pendingPhotoId);
  if (!photo) {
    return { status: "READY", record: working };
  }

  if (photo.uploadedObjectKey) {
    working.payload = { ...working.payload, photoObjectKey: photo.uploadedObjectKey };
    await updateOutboxMutation(working);
    return { status: "READY", record: working };
  }

  try {
    const uploaded = await adapters.uploadPhoto(
      photo.projectId,
      photo.blob,
      photo.fileName
    );
    await markPendingPhotoUploaded(photo.photoId, uploaded.photoObjectKey);
    working.payload = { ...working.payload, photoObjectKey: uploaded.photoObjectKey };
    await updateOutboxMutation(working);
    return { status: "READY", record: working };
  } catch (err) {
    if (isAuthErrorMessage(err)) {
      await updateOutboxMutation({
        ...working,
        syncState: "PENDING",
        lastError: REAUTH_MESSAGE,
      });
      await updateSyncMeta(scopeKey, {
        reauthRequired: true,
        lastError: REAUTH_MESSAGE,
      });
      return { status: "REAUTH" };
    }
    const nextAttempts = working.attemptCount + 1;
    const errMsg =
      err instanceof Error ? err.message : "Failed to upload pending field photo.";
    await updateOutboxMutation({
      ...working,
      syncState: "PENDING",
      attemptCount: nextAttempts,
      nextRetryAt: Date.now() + computeNextBackoffMs(nextAttempts),
      lastError: errMsg,
    });
    return { status: "DEFERRED" };
  }
}

async function applyMutationResult(
  row: OutboxMutationRecord,
  res: FieldSyncMutationResult | undefined,
  syncTimestamp: number
): Promise<"APPLIED" | "CONFLICT_PRESERVED" | "REJECTED" | "MISSING"> {
  if (!res) {
    const nextAttempts = row.attemptCount + 1;
    await updateOutboxMutation({
      ...row,
      syncState: "PENDING",
      attemptCount: nextAttempts,
      nextRetryAt: syncTimestamp + computeNextBackoffMs(nextAttempts),
      lastError: "Server did not return a receipt for mutation.",
    });
    return "MISSING";
  }

  if (res.status === "APPLIED" || res.status === "CONFLICT_PRESERVED") {
    const nextState = res.status === "APPLIED" ? "SYNCED" : "CONFLICT_PRESERVED";
    await updateOutboxMutation({
      ...row,
      syncState: nextState,
      lastError: null,
      nextRetryAt: null,
      serverMessage: res.message,
      serverWorkLogId: res.workLogId,
      serverTargetResourceId: res.targetResourceId,
      geofenceWarning: res.geofenceWarning,
      distanceToTargetMeters: res.distanceToTargetMeters,
      syncedAt: syncTimestamp,
    });
    if (row.pendingPhotoId) {
      await deletePendingPhoto(row.pendingPhotoId);
    }
    return res.status;
  }

  await updateOutboxMutation({
    ...row,
    syncState: "FAILED",
    lastError: res.message || "Rejected by server validation.",
    serverMessage: res.message,
    nextRetryAt: null,
  });
  return "REJECTED";
}

async function deferChunkOnError(
  scopeKey: string,
  chunk: OutboxMutationRecord[],
  err: unknown
): Promise<{ reauthRequired: boolean; error: string }> {
  if (isAuthErrorMessage(err)) {
    for (const row of chunk) {
      await updateOutboxMutation({
        ...row,
        syncState: "PENDING",
        lastError: REAUTH_MESSAGE,
      });
    }
    await updateSyncMeta(scopeKey, {
      reauthRequired: true,
      lastError: REAUTH_MESSAGE,
    });
    return { reauthRequired: true, error: "Session expired" };
  }

  const errMsg = err instanceof Error ? err.message : "Network error during sync.";
  for (const row of chunk) {
    const nextAttempts = row.attemptCount + 1;
    await updateOutboxMutation({
      ...row,
      syncState: "PENDING",
      attemptCount: nextAttempts,
      nextRetryAt: Date.now() + computeNextBackoffMs(nextAttempts),
      lastError: errMsg,
    });
  }
  await updateSyncMeta(scopeKey, { lastError: errMsg });
  return { reauthRequired: false, error: errMsg };
}

function emptySummary(overrides: Partial<FieldSyncRunSummary> = {}): FieldSyncRunSummary {
  return {
    processed: 0,
    applied: 0,
    conflictPreserved: 0,
    rejected: 0,
    rejectedMessages: [],
    reauthRequired: false,
    offlineSkipped: false,
    error: null,
    ...overrides,
  };
}

async function runFlushOutbox(
  scopeKey: string,
  options: { forceRetry?: boolean; adapters?: FieldSyncAdapters } = {}
): Promise<FieldSyncRunSummary> {
  const adapters = options.adapters ?? defaultAdapters;
  if (!adapters.isOnline()) {
    return emptySummary({ offlineSkipped: true });
  }

  const now = Date.now();
  const allRows = await listOutboxMutations(scopeKey);
  const eligible = allRows.filter((row) => {
    if (row.syncState !== "PENDING" && row.syncState !== "SYNCING") return false;
    return options.forceRetry || row.nextRetryAt === null || row.nextRetryAt <= now;
  });

  if (eligible.length === 0) {
    await pruneSyncedMutationsOlderThan(scopeKey, 7);
    return emptySummary();
  }

  const readyForBatch: OutboxMutationRecord[] = [];
  for (const row of eligible) {
    const outcome = await prepareMutationPhoto(scopeKey, row, adapters);
    if (outcome.status === "REAUTH") {
      return emptySummary({ reauthRequired: true, error: "Session expired" });
    }
    if (outcome.status === "READY") {
      readyForBatch.push(outcome.record);
    }
  }

  let applied = 0;
  let conflictPreserved = 0;
  let rejected = 0;
  let processed = 0;
  const rejectedMessages: string[] = [];

  for (let i = 0; i < readyForBatch.length; i += MAX_BATCH_CHUNK_SIZE) {
    const chunk = readyForBatch.slice(i, i + MAX_BATCH_CHUNK_SIZE);
    try {
      const response = await adapters.submitBatch({
        mutations: chunk.map((c) => c.payload),
      });
      const resultById = new Map(
        response.results.map((r) => [r.clientMutationId, r])
      );
      const syncTimestamp = Date.now();

      for (const row of chunk) {
        const resItem = resultById.get(row.clientMutationId);
        const outcome = await applyMutationResult(
          row,
          resItem,
          syncTimestamp
        );
        if (outcome === "APPLIED") {
          processed += 1;
          applied += 1;
        } else if (outcome === "CONFLICT_PRESERVED") {
          processed += 1;
          conflictPreserved += 1;
        } else if (outcome === "REJECTED") {
          processed += 1;
          rejected += 1;
          if (resItem?.message) {
            rejectedMessages.push(resItem.message);
          }
        }
      }

      const currentMeta = await updateSyncMeta(scopeKey, {
        lastSyncedAt: syncTimestamp,
        lastError: null,
        reauthRequired: false,
      });
      await updateSyncMeta(scopeKey, {
        syncedCountTotal: currentMeta.syncedCountTotal + applied,
        conflictCountTotal: currentMeta.conflictCountTotal + conflictPreserved,
      });
    } catch (err) {
      const failure = await deferChunkOnError(scopeKey, chunk, err);
      return {
        processed,
        applied,
        conflictPreserved,
        rejected,
        rejectedMessages,
        reauthRequired: failure.reauthRequired,
        offlineSkipped: false,
        error: failure.error,
      };
    }
  }

  await pruneSyncedMutationsOlderThan(scopeKey, 7);
  return {
    processed,
    applied,
    conflictPreserved,
    rejected,
    rejectedMessages,
    reauthRequired: false,
    offlineSkipped: false,
    error: null,
  };
}

/**
 * Single-flight flush of all eligible pending outbox mutations for a given scopeKey.
 */
export function flushFieldOutbox(
  scopeKey: string,
  options: { forceRetry?: boolean; adapters?: FieldSyncAdapters } = {}
): Promise<FieldSyncRunSummary> {
  const inflight = activeFlushes.get(scopeKey);
  if (inflight) {
    return inflight;
  }
  const run = runFlushOutbox(scopeKey, options).finally(() => {
    activeFlushes.delete(scopeKey);
  });
  activeFlushes.set(scopeKey, run);
  return run;
}

/**
 * Starts background auto-sync triggered by `window.online` and periodic retry checks.
 */
export function startFieldAutoSyncLoop(
  scopeKey: string,
  onSyncComplete?: (summary: FieldSyncRunSummary) => void,
  intervalMs = 30_000
): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const trigger = async (forceRetry: boolean) => {
    const summary = await flushFieldOutbox(scopeKey, { forceRetry });
    if (onSyncComplete && (summary.processed > 0 || summary.reauthRequired || summary.error)) {
      onSyncComplete(summary);
    }
  };

  const handleOnline = () => {
    void trigger(true);
  };

  window.addEventListener("online", handleOnline);
  const initialTimer = window.setTimeout(() => {
    if (navigator.onLine !== false) {
      void trigger(false);
    }
  }, 1500);
  const timer = window.setInterval(() => {
    if (navigator.onLine !== false) {
      void trigger(false);
    }
  }, intervalMs);

  return () => {
    window.removeEventListener("online", handleOnline);
    window.clearTimeout(initialTimer);
    window.clearInterval(timer);
  };
}
