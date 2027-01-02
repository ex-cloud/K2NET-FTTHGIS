import * as React from "react";
import {
  AlertTriangle,
  ClipboardList,
  CloudUpload,
  Database,
  Info,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Navigation,
  QrCode,
  RefreshCw,
  Wifi,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import {
  Badge,
  Button,
  Card,
  CardContent,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { getActiveFieldStorageDriverName } from "@tenant-field/lib/field-ops";
import { useFieldOpsSessionCore } from "@tenant-field/pages/field/useFieldOpsSession";
import { FieldWorkOrdersTab } from "@tenant-field/pages/field/FieldWorkOrdersTab";
import { FieldOdpMapTab } from "@tenant-field/pages/field/FieldOdpMapTab";
import { FieldOntScannerTab } from "@tenant-field/pages/field/FieldOntScannerTab";
import { FieldSyncQueueTab } from "@tenant-field/pages/field/FieldSyncQueueTab";
import { Geolocation } from "@capacitor/geolocation";
import { Device } from "@capacitor/device";
import {
  bindOfflinePmtilesProvider,
  checkAppVersionUpdate,
  getInstalledPatchVersion,
  loadCachedVersionCheck,
  pingFieldLiveLocation,
  type FieldAppVersionCheckDto,
  type FieldClientPolicyDto,
  type StoredOidcSession,
  type VerifiedWorkspaceContext,
} from "../native";
import {
  AppVersionTab,
  ForceUpdateBlockingGate,
  UpdateAvailableBanner,
} from "./AppVersionTab";
import { OfflineMapBundlesSheet } from "./OfflineMapBundlesSheet";

export type MobileFieldTabKey = "work-orders" | "odp-map" | "scanner" | "sync" | "app-info";
type DutyStatus = "OFF_DUTY" | "ON_DUTY" | "EN_ROUTE" | "ON_SITE";

function useAppVersionChecker(isOnline: boolean) {
  const { t } = useTranslation();
  const [installedPatch, setInstalledPatch] = React.useState<string>("1.0.0+0");
  const [versionInfo, setVersionInfo] = React.useState<FieldAppVersionCheckDto | null>(null);
  const [isCheckingVersion, setIsCheckingVersion] = React.useState(false);

  const runVersionCheck = React.useCallback(
    async (notifyUser: boolean) => {
      if (!isOnline) {
        if (notifyUser) toast.error(t("fieldOps.native_update_toast_check_failed"));
        return;
      }
      setIsCheckingVersion(true);
      try {
        const res = await checkAppVersionUpdate();
        setVersionInfo(res);
        if (notifyUser) {
          if (res.updateStatus === "UP_TO_DATE") {
            toast.success(t("fieldOps.native_update_toast_up_to_date"));
          } else if (res.updateStatus === "PATCH_AVAILABLE") {
            toast.info(t("fieldOps.native_update_toast_patch_ready", { patch: res.latestPatch }));
          }
        }
      } catch {
        if (notifyUser) toast.error(t("fieldOps.native_update_toast_check_failed"));
      } finally {
        setIsCheckingVersion(false);
      }
    },
    [isOnline, t]
  );

  React.useEffect(() => {
    let active = true;
    void Promise.all([getInstalledPatchVersion(), loadCachedVersionCheck()]).then(
      ([patch, cached]) => {
        if (!active) return;
        setInstalledPatch(patch);
        if (cached) setVersionInfo(cached);
      }
    );
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    if (isOnline) {
      void runVersionCheck(false);
    }
  }, [isOnline, runVersionCheck]);

  return {
    installedPatch,
    setInstalledPatch,
    versionInfo,
    isCheckingVersion,
    runVersionCheck,
  };
}

function formatCompactSyncTime(isoOrMs: string | number | null): string | null {
  if (!isoOrMs) return null;
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function useLiveDutyGpsPing({
  dutyStatus,
  projectId,
  deviceId,
  policy,
  isOnline,
}: {
  dutyStatus: DutyStatus;
  projectId: string;
  deviceId: string | null;
  policy: FieldClientPolicyDto | null;
  isOnline: boolean;
}) {
  const { t } = useTranslation();

  React.useEffect(() => {
    if (dutyStatus === "OFF_DUTY" || !projectId || !isOnline) {
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;

    const sendPing = async () => {
      try {
        let batteryPct: number | null = null;
        try {
          const batt = await Device.getBatteryInfo();
          if (typeof batt.batteryLevel === "number") {
            batteryPct = Math.round(batt.batteryLevel * 100);
          }
        } catch {
          // battery info optional
        }

        const pos = await Geolocation.getCurrentPosition({
          enableHighAccuracy: true,
          timeout: 12_000,
        });
        if (cancelled) return;

        await pingFieldLiveLocation({
          projectId,
          deviceId,
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
          heading: typeof pos.coords.heading === "number" && Number.isFinite(pos.coords.heading)
            ? pos.coords.heading
            : null,
          speedMps: typeof pos.coords.speed === "number" && Number.isFinite(pos.coords.speed)
            ? pos.coords.speed
            : null,
          batteryPct,
          dutyStatus,
          mockLocationDetected: false,
          recordedAt: new Date().toISOString(),
        });

        const normalSec = policy?.gpsPingIntervalSeconds ?? 60;
        const lowBattSec = policy?.gpsLowBatteryIntervalSeconds ?? 180;
        const nextDelayMs = (batteryPct !== null && batteryPct < 15 ? lowBattSec : normalSec) * 1000;
        if (!cancelled) {
          timerId = window.setTimeout(() => void sendPing(), nextDelayMs);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err || "");
        if (/MOCK_GPS_BLOCKED/i.test(msg)) {
          toast.error(t("fieldOps.native_duty_mock_blocked"));
        }
        if (!cancelled) {
          const retryMs = (policy?.gpsPingIntervalSeconds ?? 60) * 1000;
          timerId = window.setTimeout(() => void sendPing(), retryMs);
        }
      }
    };

    void sendPing();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [deviceId, dutyStatus, isOnline, policy, projectId, t]);
}

function MobileFieldBottomNav({
  activeTab,
  pendingCount,
  hasUpdateAvailable,
  onSelectTab,
}: {
  activeTab: MobileFieldTabKey;
  pendingCount: number;
  hasUpdateAvailable: boolean;
  onSelectTab: (tab: MobileFieldTabKey) => void;
}) {
  const { t } = useTranslation();
  return (
    <nav className="fixed bottom-0 inset-x-0 z-30 border-t border-border bg-card/95 backdrop-blur pb-[env(safe-area-inset-bottom)]">
      <div className="max-w-4xl mx-auto grid grid-cols-5">
        {(
          [
            ["work-orders", ClipboardList, "fieldOps.tab_work_orders"],
            ["odp-map", MapPin, "fieldOps.tab_odp_map"],
            ["scanner", QrCode, "fieldOps.tab_ont_scanner"],
            ["sync", CloudUpload, "fieldOps.tab_sync_queue"],
            ["app-info", Info, "fieldOps.native_tab_app_info"],
          ] as const
        ).map(([key, Icon, labelKey]) => {
          const active = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelectTab(key)}
              className={`min-h-13 flex flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[10px] font-medium transition-colors cursor-pointer relative ${
                active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {active && (
                <span className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-0.5 rounded-full bg-foreground" />
              )}
              <div className="relative">
                <Icon className="size-4" />
                {key === "sync" && pendingCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-primary text-primary-foreground text-[9px] font-mono flex items-center justify-center">
                    {pendingCount}
                  </span>
                )}
                {key === "app-info" && hasUpdateAvailable && (
                  <span className="absolute -top-1 -right-1.5 size-2 rounded-full bg-destructive" />
                )}
              </div>
              <span className="truncate max-w-full">{t(labelKey)}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function MobileFieldHeader({
  workspaceName,
  actorLabel,
  storageBadgeLabel,
  fieldSession,
  dutyStatus,
  onDutyStatusChange,
  onOpenSync,
  onLockNow,
  onConfirmSignOut,
}: {
  workspaceName: string;
  actorLabel: string;
  storageBadgeLabel: string;
  fieldSession: ReturnType<typeof useFieldOpsSessionCore>;
  dutyStatus: DutyStatus;
  onDutyStatusChange: (status: DutyStatus) => void;
  onOpenSync: () => void;
  onLockNow: () => void;
  onConfirmSignOut: () => void;
}) {
  const { t } = useTranslation();
  const projects = fieldSession.offlinePack?.projects ?? [];
  const compactSyncTime = formatCompactSyncTime(fieldSession.packDownloadedAt);

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur pt-[max(env(safe-area-inset-top),0.75rem)]">
      <div className="max-w-4xl mx-auto px-3 py-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h1 className="text-sm font-semibold leading-tight truncate">{workspaceName}</h1>
            <Badge variant="outline" className="text-[10px] font-mono h-5 px-1.5 shrink-0">
              <Database className="size-2.5 mr-1" />
              {storageBadgeLabel}
            </Badge>
          </div>
          <p className="text-[11px] font-mono text-muted-foreground leading-tight truncate">
            {actorLabel}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenSync}
            className={`inline-flex items-center gap-1 h-7 px-2 rounded-md border text-[11px] font-mono transition-colors cursor-pointer ${
              fieldSession.isOnline
                ? "border-border bg-background text-foreground"
                : "border-destructive/50 bg-destructive/10 text-destructive"
            }`}
          >
            {fieldSession.isOnline ? <Wifi className="size-3" /> : <WifiOff className="size-3" />}
            <span>
              {fieldSession.isOnline ? t("fieldOps.status_online") : t("fieldOps.status_offline")}
            </span>
          </button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="px-2"
            title={t("fieldOps.native_btn_lock_now")}
            onClick={onLockNow}
          >
            <Lock className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="px-2"
            title={t("fieldOps.native_btn_signout")}
            onClick={onConfirmSignOut}
          >
            <LogOut className="size-3.5" />
          </Button>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-3 pb-2 flex items-center gap-1.5">
        <Select
          value={fieldSession.selectedProjectId || "__all__"}
          onValueChange={(val) =>
            fieldSession.setSelectedProjectId(val === "__all__" ? "" : val)
          }
        >
          <SelectTrigger className="h-7 text-xs flex-1 min-w-0">
            <SelectValue placeholder={t("fieldOps.all_projects")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">{t("fieldOps.all_projects")}</SelectItem>
            {projects.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={dutyStatus} onValueChange={(v) => onDutyStatusChange(v as DutyStatus)}>
          <SelectTrigger className="h-7 text-xs w-[118px] shrink-0">
            <Navigation className="size-3 mr-1 shrink-0" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="OFF_DUTY">{t("fieldOps.native_duty_off")}</SelectItem>
            <SelectItem value="ON_DUTY">{t("fieldOps.native_duty_on")}</SelectItem>
            <SelectItem value="EN_ROUTE">{t("fieldOps.native_duty_en_route")}</SelectItem>
            <SelectItem value="ON_SITE">{t("fieldOps.native_duty_on_site")}</SelectItem>
          </SelectContent>
        </Select>

        <Button
          type="button"
          size="sm"
          variant="outline"
          className="shrink-0 font-mono"
          disabled={!fieldSession.isOnline || fieldSession.isLoadingPack}
          onClick={() => void fieldSession.downloadOfflinePack()}
        >
          {fieldSession.isLoadingPack ? (
            <Loader2 className="size-3.5 mr-1 animate-spin" />
          ) : (
            <RefreshCw className="size-3.5 mr-1" />
          )}
          {compactSyncTime || t("fieldOps.btn_download_pack")}
        </Button>
      </div>
    </header>
  );
}

function MobileFieldMainContent({
  activeTab,
  fieldSession,
  workspace,
  versionChecker,
  isForceUpdateBlocked,
  onSelectTab,
}: {
  activeTab: MobileFieldTabKey;
  fieldSession: ReturnType<typeof useFieldOpsSessionCore>;
  workspace: VerifiedWorkspaceContext;
  versionChecker: ReturnType<typeof useAppVersionChecker>;
  isForceUpdateBlocked: boolean;
  onSelectTab: (tab: MobileFieldTabKey) => void;
}) {
  const { t } = useTranslation();

  if (isForceUpdateBlocked && versionChecker.versionInfo) {
    return <ForceUpdateBlockingGate versionInfo={versionChecker.versionInfo} />;
  }
  if (fieldSession.entitlementLocked && activeTab !== "app-info") {
    return (
      <Card>
        <CardContent className="py-10 px-6 text-center space-y-2">
          <Lock className="size-7 mx-auto text-muted-foreground" />
          <h2 className="text-sm font-semibold">{t("fieldOps.entitlement_locked_title")}</h2>
          <p className="text-xs text-muted-foreground">{t("fieldOps.entitlement_locked_desc")}</p>
        </CardContent>
      </Card>
    );
  }
  if (activeTab === "work-orders") {
    return (
      <FieldWorkOrdersTab
        session={fieldSession}
        onOpenSyncTab={() => onSelectTab("sync")}
      />
    );
  }
  if (activeTab === "odp-map") return <FieldOdpMapTab session={fieldSession} />;
  if (activeTab === "scanner") return <FieldOntScannerTab session={fieldSession} />;
  if (activeTab === "sync") return <FieldSyncQueueTab session={fieldSession} />;
  return (
    <AppVersionTab
      workspace={workspace}
      installedPatch={versionChecker.installedPatch}
      versionInfo={versionChecker.versionInfo}
      isOnline={fieldSession.isOnline}
      isChecking={versionChecker.isCheckingVersion}
      onCheckUpdates={() => versionChecker.runVersionCheck(true)}
      onPatchApplied={(p) => versionChecker.setInstalledPatch(p)}
    />
  );
}

export function MobileFieldShell({
  workspace,
  oidcSession,
  deviceId,
  clientPolicy,
  initialTab = "work-orders",
  onLockNow,
  onSignOutAndWipe,
  onReauthRequired,
}: {
  workspace: VerifiedWorkspaceContext;
  oidcSession: StoredOidcSession;
  deviceId: string | null;
  clientPolicy: FieldClientPolicyDto | null;
  initialTab?: MobileFieldTabKey;
  onLockNow: () => void;
  onSignOutAndWipe: () => void;
  onReauthRequired: () => void;
}) {
  const { t } = useTranslation();
  const fieldSession = useFieldOpsSessionCore({
    liveActorId: oidcSession.userId,
    tenantSlug: workspace.slug,
  });

  const [activeTab, setActiveTab] = React.useState<MobileFieldTabKey>(initialTab);
  const [dutyStatus, setDutyStatus] = React.useState<DutyStatus>("OFF_DUTY");
  const [showMapBundles, setShowMapBundles] = React.useState(false);
  const versionChecker = useAppVersionChecker(fieldSession.isOnline);

  React.useEffect(() => {
    bindOfflinePmtilesProvider(() => setShowMapBundles(true));
    return () => bindOfflinePmtilesProvider(undefined);
  }, []);

  React.useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const activeProjectForPing =
    fieldSession.selectedProjectId || fieldSession.offlinePack?.projects?.[0]?.id || "";

  useLiveDutyGpsPing({
    dutyStatus,
    projectId: activeProjectForPing,
    deviceId,
    policy: clientPolicy,
    isOnline: fieldSession.isOnline,
  });

  const pendingCount = fieldSession.storageEstimate?.pendingCount ?? 0;
  const driverName = getActiveFieldStorageDriverName();
  const storageBadgeLabel =
    driverName === "capacitor-sqlite"
      ? t("fieldOps.native_storage_badge_sqlite")
      : t("fieldOps.native_storage_badge_idb");
  const isForceUpdateBlocked =
    versionChecker.versionInfo?.updateStatus === "FORCE_UPDATE_REQUIRED";
  const hasUpdateAvailable =
    versionChecker.versionInfo?.updateStatus !== undefined &&
    versionChecker.versionInfo.updateStatus !== "UP_TO_DATE";

  const handleConfirmSignOut = () => {
    if (window.confirm(t("fieldOps.native_signout_confirm"))) {
      onSignOutAndWipe();
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <MobileFieldHeader
        workspaceName={fieldSession.offlinePack?.organizationName || workspace.organizationName}
        actorLabel={oidcSession.actorLabel}
        storageBadgeLabel={storageBadgeLabel}
        fieldSession={fieldSession}
        dutyStatus={dutyStatus}
        onDutyStatusChange={setDutyStatus}
        onOpenSync={() => setActiveTab("sync")}
        onLockNow={onLockNow}
        onConfirmSignOut={handleConfirmSignOut}
      />

      <main className="flex-1 max-w-4xl w-full mx-auto px-3 py-3 pb-24 space-y-3">
        {versionChecker.versionInfo && activeTab !== "app-info" && (
          <UpdateAvailableBanner
            versionInfo={versionChecker.versionInfo}
            onOpenVersionTab={() => setActiveTab("app-info")}
          />
        )}

        {fieldSession.syncMeta?.reauthRequired && (
          <Card className="border-destructive/40 bg-destructive/5">
            <CardContent className="p-3 flex items-center justify-between gap-2.5">
              <div className="flex items-start gap-2">
                <AlertTriangle className="size-4 text-destructive shrink-0 mt-0.5" />
                <p className="text-xs text-foreground">{t("fieldOps.reauth_banner_title")}</p>
              </div>
              <Button type="button" size="sm" onClick={onReauthRequired}>
                {t("fieldOps.btn_reauth")}
              </Button>
            </CardContent>
          </Card>
        )}

        <MobileFieldMainContent
          activeTab={activeTab}
          fieldSession={fieldSession}
          workspace={workspace}
          versionChecker={versionChecker}
          isForceUpdateBlocked={isForceUpdateBlocked}
          onSelectTab={setActiveTab}
        />
      </main>

      <MobileFieldBottomNav
        activeTab={activeTab}
        pendingCount={pendingCount}
        hasUpdateAvailable={hasUpdateAvailable}
        onSelectTab={setActiveTab}
      />

      <OfflineMapBundlesSheet
        open={showMapBundles}
        projectId={fieldSession.selectedProjectId || undefined}
        isOnline={fieldSession.isOnline}
        onOpenChange={setShowMapBundles}
      />
    </div>
  );
}
