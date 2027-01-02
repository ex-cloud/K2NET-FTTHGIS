import * as React from "react";
import {
  AlertTriangle,
  ClipboardList,
  CloudUpload,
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
import {
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  registerAvatarAuthResolver,
  subscribeAvatarUpdatedEvent,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { App as CapacitorApp } from "@capacitor/app";
import { apiClient, getApiAuthToken, getApiBaseOrigin } from "@tenant-field/lib/api-client";
import { useFieldOpsSessionCore } from "@tenant-field/pages/field/useFieldOpsSession";
import { FieldWorkOrdersTab } from "@tenant-field/pages/field/FieldWorkOrdersTab";
import {
  bindOfflinePmtilesProvider,
  isNativeMobilePlatform,
  type FieldClientPolicyDto,
  type StoredOidcSession,
  type VerifiedWorkspaceContext,
} from "../native";
import { ForceUpdateBlockingGate, UpdateAvailableBanner } from "./AppVersionTab";
import { MobileAccountTab, type AccountSubTab } from "./MobileAccountTab";
import { MobileAvatarMenu } from "./MobileAvatarMenu";
import { OfflineMapBundlesSheet } from "./OfflineMapBundlesSheet";
import {
  useAppVersionChecker,
  useLiveDutyGpsPing,
  type DutyStatus,
} from "./useMobileFieldHooks";

const LazyFieldOdpMapTab = React.lazy(() =>
  import("@tenant-field/pages/field/FieldOdpMapTab").then((m) => ({ default: m.FieldOdpMapTab }))
);
const LazyFieldOntScannerTab = React.lazy(() =>
  import("@tenant-field/pages/field/FieldOntScannerTab").then((m) => ({
    default: m.FieldOntScannerTab,
  }))
);
const LazyFieldSyncQueueTab = React.lazy(() =>
  import("@tenant-field/pages/field/FieldSyncQueueTab").then((m) => ({
    default: m.FieldSyncQueueTab,
  }))
);

export type MobileFieldTabKey = "work-orders" | "odp-map" | "scanner" | "sync" | "app-info";

function formatCompactSyncTime(isoOrMs: string | number | null): string | null {
  if (!isoOrMs) return null;
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function MobileFieldBottomNav({
  activeTab,
  pendingCount,
  onSelectTab,
}: {
  activeTab: MobileFieldTabKey;
  pendingCount: number;
  onSelectTab: (tab: MobileFieldTabKey) => void;
}) {
  const { t } = useTranslation();
  return (
    <nav
      aria-label="Field navigation"
      className="fixed bottom-0 inset-x-0 z-30 pointer-events-none px-3 pb-[max(0.625rem,env(safe-area-inset-bottom))]"
    >
      <div className="max-w-md mx-auto pointer-events-auto rounded-2xl border border-border/80 bg-card/90 backdrop-blur-xl shadow-sm p-1.5 grid grid-cols-4 gap-1">
        {(
          [
            ["work-orders", ClipboardList, "fieldOps.tab_work_orders"],
            ["odp-map", MapPin, "fieldOps.tab_odp_map"],
            ["scanner", QrCode, "fieldOps.tab_ont_scanner"],
            ["sync", CloudUpload, "fieldOps.tab_sync_queue"],
          ] as const
        ).map(([key, Icon, labelKey]) => {
          const active = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelectTab(key)}
              className={`min-h-12 rounded-xl flex flex-col items-center justify-center gap-0.5 px-1.5 py-1.5 text-[10px] font-medium transition-colors cursor-pointer relative ${
                active
                  ? "bg-foreground/10 text-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
              }`}
            >
              <div className="relative">
                <Icon className="size-4" />
                {key === "sync" && pendingCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-primary text-primary-foreground text-[9px] font-mono flex items-center justify-center">
                    {pendingCount}
                  </span>
                )}
              </div>
              <span className="truncate max-w-full leading-tight">{t(labelKey)}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function MobileFieldHeader({
  workspace,
  workspaceName,
  actorLabel,
  avatarUrl,
  fieldSession,
  dutyStatus,
  hasUpdateAvailable,
  onDutyStatusChange,
  onOpenSync,
  onOpenAccountSection,
  onOpenOfflineMaps,
  onLockNow,
  onSwitchWorkspace,
  onRequestSignOut,
}: {
  workspace: VerifiedWorkspaceContext;
  workspaceName: string;
  actorLabel: string;
  avatarUrl?: string | null;
  fieldSession: ReturnType<typeof useFieldOpsSessionCore>;
  dutyStatus: DutyStatus;
  hasUpdateAvailable: boolean;
  onDutyStatusChange: (status: DutyStatus) => void;
  onOpenSync: () => void;
  onOpenAccountSection: (section: AccountSubTab) => void;
  onOpenOfflineMaps: () => void;
  onLockNow: () => void;
  onSwitchWorkspace: () => void;
  onRequestSignOut: () => void;
}) {
  const { t } = useTranslation();
  const projects = fieldSession.offlinePack?.projects ?? [];
  const compactSyncTime = formatCompactSyncTime(fieldSession.packDownloadedAt);
  const isDutyActive = dutyStatus !== "OFF_DUTY";

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur pt-[max(env(safe-area-inset-top),0.75rem)]">
      {/* Row 1: Workspace brand + Online pill + Web-Parity Account Avatar Popover */}
      <div className="max-w-4xl mx-auto px-3.5 py-2 flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h1 className="text-sm font-semibold leading-tight truncate">{workspaceName}</h1>
          <p className="text-[11px] font-mono text-muted-foreground leading-tight truncate">
            {actorLabel}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenSync}
            className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md border text-[11px] font-mono transition-colors cursor-pointer ${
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

          <MobileAvatarMenu
            workspace={workspace}
            actorLabel={actorLabel}
            avatarUrl={avatarUrl}
            hasUpdateAvailable={hasUpdateAvailable}
            onOpenAccountSection={onOpenAccountSection}
            onOpenOfflineMaps={onOpenOfflineMaps}
            onLockNow={onLockNow}
            onSwitchWorkspace={onSwitchWorkspace}
            onRequestSignOut={onRequestSignOut}
          />
        </div>
      </div>

      {/* Row 2: Project selector + Sync pack button (zero horizontal overflow) */}
      <div className="max-w-4xl mx-auto px-3.5 pb-2 space-y-1.5">
        <div className="flex items-center gap-1.5">
          <Select
            value={fieldSession.selectedProjectId || "__all__"}
            onValueChange={(val) =>
              fieldSession.setSelectedProjectId(val === "__all__" ? "" : val)
            }
          >
            <SelectTrigger className="h-8 text-xs flex-1 min-w-0">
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

          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 shrink-0 font-mono"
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

        {/* Row 3: Full-width On-Duty GPS status selector (readable on narrow 360px screens) */}
        <Select value={dutyStatus} onValueChange={(v) => onDutyStatusChange(v as DutyStatus)}>
          <SelectTrigger
            className={`h-8 text-xs w-full ${
              isDutyActive ? "border-foreground/50 bg-muted/40" : ""
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`size-2 rounded-full shrink-0 ${
                  isDutyActive ? "bg-foreground animate-pulse" : "bg-muted-foreground/40"
                }`}
              />
              <Navigation className="size-3 shrink-0 text-muted-foreground" />
              <SelectValue />
            </div>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="OFF_DUTY">{t("fieldOps.native_duty_off")}</SelectItem>
            <SelectItem value="ON_DUTY">{t("fieldOps.native_duty_on")}</SelectItem>
            <SelectItem value="EN_ROUTE">{t("fieldOps.native_duty_en_route")}</SelectItem>
            <SelectItem value="ON_SITE">{t("fieldOps.native_duty_on_site")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </header>
  );
}

function MobileFieldMainContent({
  activeTab,
  accountSubTab,
  fieldSession,
  workspace,
  oidcSession,
  clientPolicy,
  dutyStatus,
  onDutyStatusChange,
  versionChecker,
  isForceUpdateBlocked,
  onSelectTab,
  onOpenOfflineMaps,
  onLockNow,
  onSwitchWorkspace,
  onRequestSignOut,
}: {
  activeTab: MobileFieldTabKey;
  accountSubTab: AccountSubTab;
  fieldSession: ReturnType<typeof useFieldOpsSessionCore>;
  workspace: VerifiedWorkspaceContext;
  oidcSession: StoredOidcSession;
  clientPolicy: FieldClientPolicyDto | null;
  dutyStatus: DutyStatus;
  onDutyStatusChange: (status: DutyStatus) => void;
  versionChecker: ReturnType<typeof useAppVersionChecker>;
  isForceUpdateBlocked: boolean;
  onSelectTab: (tab: MobileFieldTabKey) => void;
  onOpenOfflineMaps: () => void;
  onLockNow: () => void;
  onSwitchWorkspace: () => void;
  onRequestSignOut: () => void;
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
  const lazyFallback = (
    <div className="py-12 flex items-center justify-center">
      <Loader2 className="size-5 animate-spin text-muted-foreground" />
    </div>
  );
  if (activeTab === "odp-map") {
    return (
      <React.Suspense fallback={lazyFallback}>
        <LazyFieldOdpMapTab session={fieldSession} />
      </React.Suspense>
    );
  }
  if (activeTab === "scanner") {
    return (
      <React.Suspense fallback={lazyFallback}>
        <LazyFieldOntScannerTab session={fieldSession} />
      </React.Suspense>
    );
  }
  if (activeTab === "sync") {
    return (
      <React.Suspense fallback={lazyFallback}>
        <LazyFieldSyncQueueTab session={fieldSession} />
      </React.Suspense>
    );
  }
  return (
    <MobileAccountTab
      workspace={workspace}
      oidcSession={oidcSession}
      clientPolicy={clientPolicy}
      dutyStatus={dutyStatus}
      onDutyStatusChange={onDutyStatusChange}
      installedPatch={versionChecker.installedPatch}
      versionInfo={versionChecker.versionInfo}
      isOnline={fieldSession.isOnline}
      isCheckingVersion={versionChecker.isCheckingVersion}
      onCheckUpdates={() => versionChecker.runVersionCheck(true)}
      onPatchApplied={(p) => versionChecker.setInstalledPatch(p)}
      onOpenOfflineMaps={onOpenOfflineMaps}
      onLockNow={onLockNow}
      onSwitchWorkspace={onSwitchWorkspace}
      onRequestSignOut={onRequestSignOut}
      initialSubTab={accountSubTab}
      onBackToWorkOrders={() => onSelectTab("work-orders")}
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
  onSwitchWorkspace,
  onSignOutAndWipe,
  onReauthRequired,
}: {
  workspace: VerifiedWorkspaceContext;
  oidcSession: StoredOidcSession;
  deviceId: string | null;
  clientPolicy: FieldClientPolicyDto | null;
  initialTab?: MobileFieldTabKey;
  onLockNow: () => void;
  onSwitchWorkspace: () => void;
  onSignOutAndWipe: () => void;
  onReauthRequired: () => void;
}) {
  const { t } = useTranslation();
  const fieldSession = useFieldOpsSessionCore({
    liveActorId: oidcSession.userId,
    tenantSlug: workspace.slug,
  });

  const [activeTab, setActiveTab] = React.useState<MobileFieldTabKey>(initialTab);
  const [accountSubTab, setAccountSubTab] = React.useState<AccountSubTab>("profile");
  const [dutyStatus, setDutyStatus] = React.useState<DutyStatus>("OFF_DUTY");
  const [showMapBundles, setShowMapBundles] = React.useState(false);
  const [showSignOutDialog, setShowSignOutDialog] = React.useState(false);
  const [avatarUrl, setAvatarUrl] = React.useState<string | null>(null);
  const versionChecker = useAppVersionChecker(fieldSession.isOnline);

  React.useEffect(() => {
    registerAvatarAuthResolver({
      getAuthToken: () => getApiAuthToken(),
      resolveApiUrl: (path) => {
        const origin = getApiBaseOrigin() || workspace.workspaceOrigin;
        return origin ? `${origin.replace(/\/+$/, "")}${path}` : path;
      },
    });
    const unsub = subscribeAvatarUpdatedEvent((next) => setAvatarUrl(next));
    return () => {
      unsub();
    };
  }, [workspace.workspaceOrigin]);

  React.useEffect(() => {
    if (!fieldSession.isOnline) return;
    let active = true;
    void apiClient<{ avatarUrl?: string | null }>("/api/v1/me/security")
      .then((res) => {
        if (active && res && res.avatarUrl !== undefined) {
          setAvatarUrl(res.avatarUrl);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [fieldSession.isOnline]);

  const openAccountSection = React.useCallback((section: AccountSubTab) => {
    setAccountSubTab(section);
    setActiveTab("app-info");
  }, []);

  React.useEffect(() => {
    bindOfflinePmtilesProvider(() => setShowMapBundles(true));
    return () => bindOfflinePmtilesProvider(undefined);
  }, []);

  React.useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Native Android hardware back / swipe-back navigation across tabs and modal sheets
  React.useEffect(() => {
    if (!isNativeMobilePlatform()) return;
    let cleanup: (() => Promise<void>) | null = null;
    void CapacitorApp.addListener("backButton", () => {
      if (showSignOutDialog) {
        setShowSignOutDialog(false);
        return;
      }
      if (showMapBundles) {
        setShowMapBundles(false);
        return;
      }
      if (activeTab !== "work-orders") {
        setActiveTab("work-orders");
        return;
      }
      void CapacitorApp.exitApp();
    }).then((handle) => {
      cleanup = () => handle.remove();
    });
    return () => {
      if (cleanup) void cleanup();
    };
  }, [activeTab, showMapBundles, showSignOutDialog]);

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
  const isForceUpdateBlocked =
    versionChecker.versionInfo?.updateStatus === "FORCE_UPDATE_REQUIRED";
  const hasUpdateAvailable =
    versionChecker.versionInfo?.updateStatus !== undefined &&
    versionChecker.versionInfo.updateStatus !== "UP_TO_DATE";

  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden bg-background text-foreground flex flex-col">
      <MobileFieldHeader
        workspace={workspace}
        workspaceName={fieldSession.offlinePack?.organizationName || workspace.organizationName}
        actorLabel={oidcSession.actorLabel}
        avatarUrl={avatarUrl}
        fieldSession={fieldSession}
        dutyStatus={dutyStatus}
        hasUpdateAvailable={hasUpdateAvailable}
        onDutyStatusChange={setDutyStatus}
        onOpenSync={() => setActiveTab("sync")}
        onOpenAccountSection={openAccountSection}
        onOpenOfflineMaps={() => setShowMapBundles(true)}
        onLockNow={onLockNow}
        onSwitchWorkspace={onSwitchWorkspace}
        onRequestSignOut={() => setShowSignOutDialog(true)}
      />

      <main className="flex-1 max-w-4xl w-full mx-auto px-3.5 py-3 pb-28 space-y-3">
        {versionChecker.versionInfo && activeTab !== "app-info" && (
          <UpdateAvailableBanner
            versionInfo={versionChecker.versionInfo}
            onOpenVersionTab={() => openAccountSection("app")}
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
          accountSubTab={accountSubTab}
          fieldSession={fieldSession}
          workspace={workspace}
          oidcSession={oidcSession}
          clientPolicy={clientPolicy}
          dutyStatus={dutyStatus}
          onDutyStatusChange={setDutyStatus}
          versionChecker={versionChecker}
          isForceUpdateBlocked={isForceUpdateBlocked}
          onSelectTab={setActiveTab}
          onOpenOfflineMaps={() => setShowMapBundles(true)}
          onLockNow={onLockNow}
          onSwitchWorkspace={onSwitchWorkspace}
          onRequestSignOut={() => setShowSignOutDialog(true)}
        />
      </main>

      <MobileFieldBottomNav
        activeTab={activeTab}
        pendingCount={pendingCount}
        onSelectTab={setActiveTab}
      />

      <OfflineMapBundlesSheet
        open={showMapBundles}
        projectId={fieldSession.selectedProjectId || undefined}
        isOnline={fieldSession.isOnline}
        onOpenChange={setShowMapBundles}
      />

      {/* Monochrome Enterprise Sign Out Confirmation Dialog (replaces Android WebView window.confirm) */}
      <Dialog open={showSignOutDialog} onOpenChange={setShowSignOutDialog}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-sm rounded-lg">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold flex items-center gap-2">
              <LogOut className="size-4 text-destructive shrink-0" />
              <span>{t("fieldOps.native_signout_dialog_title")}</span>
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              {t("fieldOps.native_signout_dialog_desc")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-row gap-2 sm:justify-end">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="flex-1 sm:flex-initial"
              onClick={() => setShowSignOutDialog(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              className="flex-1 sm:flex-initial"
              onClick={() => {
                setShowSignOutDialog(false);
                onSignOutAndWipe();
              }}
            >
              {t("fieldOps.native_signout_dialog_confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
