import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeft,
  ClipboardList,
  CloudUpload,
  Download,
  Loader2,
  Lock,
  MapPin,
  QrCode,
  RefreshCw,
  Wifi,
  WifiOff,
} from "lucide-react";
import {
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
import { useFieldOpsSession } from "./useFieldOpsSession";
import { FieldWorkOrdersTab } from "./FieldWorkOrdersTab";
import { FieldOdpMapTab } from "./FieldOdpMapTab";
import { FieldOntScannerTab } from "./FieldOntScannerTab";
import { FieldSyncQueueTab } from "./FieldSyncQueueTab";

type FieldTabKey = "work-orders" | "odp-map" | "scanner" | "sync";

function resolveInitialTab(): FieldTabKey {
  if (typeof window === "undefined") return "work-orders";
  const tab = new URLSearchParams(window.location.search).get("tab");
  if (tab === "odp-map" || tab === "scanner" || tab === "sync") return tab;
  return "work-orders";
}

function formatCompactSyncTime(isoOrMs: string | number | null): string | null {
  if (!isoOrMs) return null;
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function FieldOpsHeader({
  session,
  pendingCount,
  onBack,
  onOpenSync,
}: {
  session: ReturnType<typeof useFieldOpsSession>;
  pendingCount: number;
  onBack: () => void;
  onOpenSync: () => void;
}) {
  const { t } = useTranslation();
  const projects = session.offlinePack?.projects ?? [];
  const compactSyncTime = formatCompactSyncTime(session.packDownloadedAt);
  const packTitle = session.packDownloadedAt
    ? t("fieldOps.pack_last_updated", {
        time: new Date(session.packDownloadedAt).toLocaleString(),
      })
    : t("fieldOps.pack_not_downloaded");

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
      <div className="max-w-4xl mx-auto px-3 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="px-2 shrink-0"
            aria-label={t("fieldOps.back_to_portal")}
            onClick={onBack}
          >
            <ArrowLeft className="size-3.5" />
            <span className="hidden sm:inline ml-1">{t("fieldOps.back_to_portal")}</span>
          </Button>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold leading-tight truncate">
              {t("fieldOps.title")}
            </h1>
            <p className="text-[11px] text-muted-foreground leading-tight truncate">
              {session.offlinePack?.organizationName || session.tenantSlug}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenSync}
            className={`inline-flex items-center gap-1.5 h-7 px-2 rounded-md border text-[11px] font-mono transition-colors cursor-pointer ${
              session.isOnline
                ? "border-border bg-background text-foreground hover:bg-muted/50"
                : "border-destructive/50 bg-destructive/10 text-destructive"
            }`}
          >
            {session.isOnline ? <Wifi className="size-3" /> : <WifiOff className="size-3" />}
            <span>
              {session.isOnline ? t("fieldOps.status_online") : t("fieldOps.status_offline")}
            </span>
            {pendingCount > 0 && (
              <>
                <span className="text-muted-foreground">·</span>
                <span>{t("fieldOps.pending_badge", { count: pendingCount })}</span>
              </>
            )}
          </button>

          {session.canInstallPwa && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void session.installPwa()}
            >
              <Download className="size-3.5" />
              <span className="hidden sm:inline ml-1">{t("fieldOps.btn_install_app")}</span>
            </Button>
          )}
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-3 pb-2 flex items-center gap-1.5">
        <Select
          value={session.selectedProjectId || "__all__"}
          onValueChange={(val) =>
            session.setSelectedProjectId(val === "__all__" ? "" : val)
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

        <Button
          type="button"
          size="sm"
          variant="outline"
          className="shrink-0 font-mono"
          disabled={!session.isOnline || session.isLoadingPack}
          title={packTitle}
          onClick={() => void session.downloadOfflinePack()}
        >
          {session.isLoadingPack ? (
            <Loader2 className="size-3.5 mr-1 animate-spin" />
          ) : (
            <RefreshCw className="size-3.5 mr-1" />
          )}
          {compactSyncTime ? compactSyncTime : t("fieldOps.btn_download_pack")}
        </Button>
      </div>
    </header>
  );
}

function FieldOpsBottomNav({
  activeTab,
  pendingCount,
  onSelectTab,
}: {
  activeTab: FieldTabKey;
  pendingCount: number;
  onSelectTab: (tab: FieldTabKey) => void;
}) {
  const { t } = useTranslation();
  return (
    <nav className="fixed bottom-0 inset-x-0 z-30 border-t border-border bg-card/95 backdrop-blur pb-[env(safe-area-inset-bottom)]">
      <div className="max-w-4xl mx-auto grid grid-cols-4">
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
              className={`min-h-13 flex flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium transition-colors cursor-pointer relative ${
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
              </div>
              <span className="truncate max-w-full">{t(labelKey)}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function FieldOpsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const session = useFieldOpsSession();
  const [activeTab, setActiveTab] = React.useState<FieldTabKey>(resolveInitialTab);

  const pendingCount = session.storageEstimate?.pendingCount ?? 0;

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <FieldOpsHeader
        session={session}
        pendingCount={pendingCount}
        onBack={() => void navigate({ to: "/projects" })}
        onOpenSync={() => setActiveTab("sync")}
      />

      <main className="flex-1 max-w-4xl w-full mx-auto px-3 py-3 pb-24 space-y-3">
        {session.syncMeta?.reauthRequired && (
          <Card className="border-destructive/40 bg-destructive/5">
            <CardContent className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-start gap-2">
                <AlertTriangle className="size-4 text-destructive shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-foreground">
                    {t("fieldOps.reauth_banner_title")}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {t("fieldOps.reauth_banner_desc")}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  window.location.href = `/login?redirect=${encodeURIComponent("/field")}`;
                }}
              >
                {t("fieldOps.btn_reauth")}
              </Button>
            </CardContent>
          </Card>
        )}

        {!session.entitlementLocked && !session.packDownloadedAt && (
          <div className="rounded-md border border-border bg-card px-3 py-2 text-[11px] text-muted-foreground">
            {t("fieldOps.pack_not_downloaded")}
          </div>
        )}

        {session.entitlementLocked ? (
          <Card>
            <CardContent className="py-12 px-6 text-center space-y-3">
              <Lock className="size-8 mx-auto text-muted-foreground" />
              <div className="space-y-1 max-w-md mx-auto">
                <h2 className="text-sm font-semibold text-foreground">
                  {t("fieldOps.entitlement_locked_title")}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {t("fieldOps.entitlement_locked_desc")}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => void navigate({ to: "/billing/marketplace" })}
              >
                {t("fieldOps.entitlement_open_marketplace")}
              </Button>
            </CardContent>
          </Card>
        ) : (
          <>
            {activeTab === "work-orders" && (
              <FieldWorkOrdersTab
                session={session}
                onOpenSyncTab={() => setActiveTab("sync")}
              />
            )}
            {activeTab === "odp-map" && <FieldOdpMapTab session={session} />}
            {activeTab === "scanner" && <FieldOntScannerTab session={session} />}
            {activeTab === "sync" && <FieldSyncQueueTab session={session} />}
          </>
        )}
      </main>

      <FieldOpsBottomNav
        activeTab={activeTab}
        pendingCount={pendingCount}
        onSelectTab={setActiveTab}
      />
    </div>
  );
}
