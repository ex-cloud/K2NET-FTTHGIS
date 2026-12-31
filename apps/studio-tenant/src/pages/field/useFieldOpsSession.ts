import * as React from "react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { usePermissions } from "../../hooks/use-permissions";
import { extractTenantSlug } from "../../lib/keycloak-config";
import {
  buildFieldScopeKey,
  clearSyncedOutboxMutations,
  deleteOutboxMutation,
  estimateFieldStorageUsage,
  fetchFieldOfflinePack,
  findLatestOfflinePackForTenant,
  flushFieldOutbox,
  getOfflinePack,
  getSyncMeta,
  isRunningAsStandalonePwa,
  listOutboxMutations,
  queueFieldMutation,
  saveOfflinePack,
  startFieldAutoSyncLoop,
  subscribeInstallPrompt,
  triggerPwaInstallPrompt,
  updateOutboxMutation,
  updateSyncMeta,
  warmFieldOfflineShell,
  type BeforeInstallPromptEvent,
  type FieldOfflinePackDto,
  type FieldStorageEstimate,
  type FieldSyncMetaRecord,
  type FieldSyncMutationRequest,
  type FieldSyncRunSummary,
  type OutboxMutationRecord,
} from "../../lib/field-ops";

export interface GpsPosition {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
}

export interface FieldOpsSessionState {
  scopeKey: string | null;
  actorId: string | null;
  tenantSlug: string;
  isOnline: boolean;
  isStandalone: boolean;
  canInstallPwa: boolean;
  entitlementLocked: boolean;
  isLoadingPack: boolean;
  isSyncing: boolean;
  selectedProjectId: string;
  setSelectedProjectId: (id: string) => void;
  offlinePack: FieldOfflinePackDto | null;
  packDownloadedAt: number | null;
  outbox: OutboxMutationRecord[];
  syncMeta: FieldSyncMetaRecord | null;
  storageEstimate: FieldStorageEstimate | null;
  currentGps: GpsPosition | null;
  isCapturingGps: boolean;
  downloadOfflinePack: (projectId?: string) => Promise<void>;
  syncNow: () => Promise<void>;
  enqueueMutation: (params: {
    mutation: Omit<FieldSyncMutationRequest, "clientMutationId" | "deviceRecordedAt"> & {
      clientMutationId?: string;
      deviceRecordedAt?: string;
    };
    photo?: { blob: Blob; fileName: string; mimeType: string } | null;
    summaryLabel?: string;
  }) => Promise<OutboxMutationRecord | null>;
  retryMutation: (record: OutboxMutationRecord) => Promise<void>;
  dismissMutation: (clientMutationId: string) => Promise<void>;
  clearSyncedOutbox: () => Promise<void>;
  captureCurrentGps: () => Promise<GpsPosition | null>;
  installPwa: () => Promise<void>;
}

function isEntitlementLockedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || "");
  return /\b402\b|PKG_MOBILE_TECH|feature\.mobility\.field_technician|payment required/i.test(msg);
}

const GPS_SESSION_KEY = "k2net_field_last_gps";

function readCachedSessionGps(): GpsPosition | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(GPS_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GpsPosition>;
    if (typeof parsed.latitude === "number" && typeof parsed.longitude === "number") {
      return {
        latitude: parsed.latitude,
        longitude: parsed.longitude,
        accuracyMeters: typeof parsed.accuracyMeters === "number" ? parsed.accuracyMeters : null,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function requestBrowserGeolocation(): Promise<GpsPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
        }),
      reject,
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 }
    );
  });
}

function useConnectivityAndInstall() {
  const [isOnline, setIsOnline] = React.useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine !== false
  );
  const [installPrompt, setInstallPrompt] = React.useState<BeforeInstallPromptEvent | null>(null);

  React.useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    const unsubInstall = subscribeInstallPrompt(setInstallPrompt);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      unsubInstall();
    };
  }, []);

  return { isOnline, installPrompt };
}

function useResolvedFieldActorId(liveActorId: string | null, tenantSlug: string): string | null {
  const [offlineActorId, setOfflineActorId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (liveActorId) {
      setOfflineActorId(null);
      return;
    }
    let active = true;
    void findLatestOfflinePackForTenant(tenantSlug).then((found) => {
      if (active && found) setOfflineActorId(found.actorId);
    });
    return () => {
      active = false;
    };
  }, [liveActorId, tenantSlug]);

  return liveActorId ?? offlineActorId;
}

function notifySyncSummary(
  summary: FieldSyncRunSummary,
  t: ReturnType<typeof useTranslation>["t"],
  includeError: boolean
) {
  if (summary.applied > 0) {
    toast.success(t("fieldOps.toast_synced_ok", { count: summary.applied }));
  }
  if (summary.conflictPreserved > 0) {
    toast.warning(t("fieldOps.toast_synced_conflict", { count: summary.conflictPreserved }));
  }
  if (summary.rejected > 0) {
    toast.error(
      summary.rejectedMessages?.[0] ||
        t("fieldOps.toast_synced_rejected", { count: summary.rejected })
    );
  }
  if (includeError && summary.error && !summary.reauthRequired) {
    toast.error(summary.error);
  }
}

function refreshPackSilently(
  scopeKey: string,
  projectId: string | undefined,
  refreshLocalState: () => Promise<void>
) {
  if (navigator.onLine === false) return;
  void fetchFieldOfflinePack(projectId)
    .then((pack) => saveOfflinePack(scopeKey, pack, projectId || pack.selectedProjectId))
    .then(() => refreshLocalState())
    .catch(() => {});
}

function useFieldGpsCapture(t: ReturnType<typeof useTranslation>["t"]) {
  const [currentGps, setCurrentGps] = React.useState<GpsPosition | null>(readCachedSessionGps);
  const [isCapturingGps, setIsCapturingGps] = React.useState(false);

  const captureCurrentGps = React.useCallback(async (): Promise<GpsPosition | null> => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      toast.error(t("fieldOps.wo_gps_unavailable"));
      return null;
    }
    setIsCapturingGps(true);
    try {
      const result = await requestBrowserGeolocation();
      setCurrentGps(result);
      try {
        window.sessionStorage.setItem(GPS_SESSION_KEY, JSON.stringify(result));
      } catch {
        // ignore storage errors
      }
      return result;
    } catch {
      toast.error(t("fieldOps.wo_gps_unavailable"));
      return null;
    } finally {
      setIsCapturingGps(false);
    }
  }, [t]);

  return { currentGps, isCapturingGps, captureCurrentGps };
}

export function useFieldOpsSession(): FieldOpsSessionState {
  const { user } = usePermissions();
  const tenantSlug = extractTenantSlug();
  const liveActorId = (user && "id" in user && typeof user.id === "string" ? user.id : null) ?? null;
  return useFieldOpsSessionCore({ liveActorId, tenantSlug });
}

export function useFieldOpsSessionCore({
  liveActorId,
  tenantSlug,
}: {
  liveActorId: string | null;
  tenantSlug: string;
}): FieldOpsSessionState {
  const { t } = useTranslation();
  const actorId = useResolvedFieldActorId(liveActorId, tenantSlug);
  const { isOnline, installPrompt } = useConnectivityAndInstall();

  const scopeKey = React.useMemo(() => {
    if (!tenantSlug || !actorId) return null;
    try {
      return buildFieldScopeKey(tenantSlug, actorId);
    } catch {
      return null;
    }
  }, [tenantSlug, actorId]);

  const [entitlementLocked, setEntitlementLocked] = React.useState(false);
  const [isLoadingPack, setIsLoadingPack] = React.useState(false);
  const [isSyncing, setIsSyncing] = React.useState(false);
  const [selectedProjectId, setSelectedProjectId] = React.useState<string>("");
  const selectedProjectIdRef = React.useRef(selectedProjectId);
  React.useEffect(() => {
    selectedProjectIdRef.current = selectedProjectId;
  }, [selectedProjectId]);
  const [offlinePack, setOfflinePack] = React.useState<FieldOfflinePackDto | null>(null);
  const [packDownloadedAt, setPackDownloadedAt] = React.useState<number | null>(null);
  const [outbox, setOutbox] = React.useState<OutboxMutationRecord[]>([]);
  const [syncMeta, setSyncMeta] = React.useState<FieldSyncMetaRecord | null>(null);
  const [storageEstimate, setStorageEstimate] = React.useState<FieldStorageEstimate | null>(null);
  const { currentGps, isCapturingGps, captureCurrentGps } = useFieldGpsCapture(t);

  const refreshLocalState = React.useCallback(async () => {
    if (!scopeKey) return;
    const [packRec, rows, meta, est] = await Promise.all([
      getOfflinePack(scopeKey),
      listOutboxMutations(scopeKey),
      getSyncMeta(scopeKey),
      estimateFieldStorageUsage(scopeKey),
    ]);
    if (packRec) {
      setOfflinePack(packRec.pack);
      setPackDownloadedAt(packRec.downloadedAt);
      setSelectedProjectId((prev) => prev || packRec.selectedProjectId || packRec.pack.selectedProjectId || "");
    }
    setOutbox(rows);
    setSyncMeta(meta);
    setStorageEstimate(est);
  }, [scopeKey]);

  React.useEffect(() => {
    void refreshLocalState();
  }, [refreshLocalState]);

  const downloadOfflinePack = React.useCallback(
    async (projectId?: string) => {
      if (!scopeKey) return;
      setIsLoadingPack(true);
      try {
        const targetProject = projectId !== undefined ? projectId : selectedProjectId || undefined;
        const pack = await fetchFieldOfflinePack(targetProject || undefined);
        setEntitlementLocked(false);
        await updateSyncMeta(scopeKey, { reauthRequired: false, lastError: null });
        const rec = await saveOfflinePack(scopeKey, pack, targetProject || pack.selectedProjectId);
        setOfflinePack(rec.pack);
        setPackDownloadedAt(rec.downloadedAt);
        if (rec.selectedProjectId) setSelectedProjectId(rec.selectedProjectId);
        void warmFieldOfflineShell();
        toast.success(
          t("fieldOps.toast_pack_downloaded", {
            tasks: pack.tasks.length,
            odps: pack.odps.length,
            onts: pack.onts.length,
          })
        );
      } catch (err) {
        if (isEntitlementLockedError(err)) {
          setEntitlementLocked(true);
        } else {
          toast.error(err instanceof Error ? err.message : t("fieldOps.toast_pack_failed"));
        }
      } finally {
        setIsLoadingPack(false);
        await refreshLocalState();
      }
    },
    [scopeKey, selectedProjectId, t, refreshLocalState]
  );

  const initialFetchDone = React.useRef(false);
  React.useEffect(() => {
    if (!scopeKey || !isOnline || initialFetchDone.current) return;
    initialFetchDone.current = true;
    void warmFieldOfflineShell();
    void getOfflinePack(scopeKey).then((cached) => {
      if (!cached) void downloadOfflinePack();
    });
  }, [scopeKey, isOnline, downloadOfflinePack]);

  const syncNow = React.useCallback(async () => {
    if (!scopeKey) return;
    setIsSyncing(true);
    try {
      const summary = await flushFieldOutbox(scopeKey, { forceRetry: true });
      await refreshLocalState();
      notifySyncSummary(summary, t, true);
      if (summary.applied > 0 || summary.conflictPreserved > 0) {
        refreshPackSilently(scopeKey, selectedProjectId || undefined, refreshLocalState);
      }
    } finally {
      setIsSyncing(false);
    }
  }, [scopeKey, selectedProjectId, refreshLocalState, t]);

  React.useEffect(() => {
    if (!scopeKey) return;
    return startFieldAutoSyncLoop(scopeKey, (summary) => {
      void refreshLocalState();
      notifySyncSummary(summary, t, false);
      if (summary.applied > 0 || summary.conflictPreserved > 0) {
        refreshPackSilently(scopeKey, selectedProjectIdRef.current || undefined, refreshLocalState);
      }
    });
  }, [scopeKey, refreshLocalState, t]);

  const enqueueMutation: FieldOpsSessionState["enqueueMutation"] = React.useCallback(
    async (params) => {
      if (!scopeKey) return null;
      const queued = await queueFieldMutation({ scopeKey, ...params });
      await refreshLocalState();
      if (navigator.onLine !== false) {
        await syncNow();
      } else {
        toast.info(t("fieldOps.toast_queued_offline"));
      }
      return queued;
    },
    [scopeKey, refreshLocalState, syncNow, t]
  );

  const retryMutation = React.useCallback(
    async (record: OutboxMutationRecord) => {
      await updateOutboxMutation({ ...record, syncState: "PENDING", nextRetryAt: null, lastError: null });
      await refreshLocalState();
      await syncNow();
    },
    [refreshLocalState, syncNow]
  );

  const dismissMutation = React.useCallback(
    async (clientMutationId: string) => {
      await deleteOutboxMutation(clientMutationId);
      await refreshLocalState();
    },
    [refreshLocalState]
  );

  const clearSyncedOutbox = React.useCallback(async () => {
    if (!scopeKey) return;
    const removed = await clearSyncedOutboxMutations(scopeKey);
    await refreshLocalState();
    if (removed > 0) toast.success(t("fieldOps.toast_cleared_synced", { count: removed }));
  }, [scopeKey, refreshLocalState, t]);

  const installPwa = React.useCallback(async () => {
    if (await triggerPwaInstallPrompt()) toast.success(t("fieldOps.toast_install_accepted"));
  }, [t]);

  const standalone = isRunningAsStandalonePwa();
  return {
    scopeKey,
    actorId,
    tenantSlug,
    isOnline,
    isStandalone: standalone,
    canInstallPwa: Boolean(installPrompt) && !standalone,
    entitlementLocked,
    isLoadingPack,
    isSyncing,
    selectedProjectId,
    setSelectedProjectId,
    offlinePack,
    packDownloadedAt,
    outbox,
    syncMeta,
    storageEstimate,
    currentGps,
    isCapturingGps,
    downloadOfflinePack,
    syncNow,
    enqueueMutation,
    retryMutation,
    dismissMutation,
    clearSyncedOutbox,
    captureCurrentGps,
    installPwa,
  };
}
