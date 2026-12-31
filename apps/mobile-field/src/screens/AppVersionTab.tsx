import * as React from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, CardContent } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { getActiveFieldStorageDriverName } from "@tenant-field/lib/field-ops";
import {
  applyOtaPatchUpdate,
  getMobilePlatformType,
  getMobileRuntimeConfig,
  openBinaryUpdateDownload,
  type FieldAppVersionCheckDto,
  type VerifiedWorkspaceContext,
} from "../native";

function statusBadgeMeta(status: string | undefined): {
  labelKey: string;
  variant: "outline" | "default" | "destructive";
} {
  if (status === "FORCE_UPDATE_REQUIRED") {
    return { labelKey: "fieldOps.native_update_status_force_required", variant: "destructive" };
  }
  if (status === "BINARY_UPDATE_AVAILABLE") {
    return { labelKey: "fieldOps.native_update_status_binary_available", variant: "default" };
  }
  if (status === "PATCH_AVAILABLE") {
    return { labelKey: "fieldOps.native_update_status_patch_available", variant: "default" };
  }
  return { labelKey: "fieldOps.native_update_status_up_to_date", variant: "outline" };
}

export function AppVersionTab({
  workspace,
  installedPatch,
  versionInfo,
  isOnline,
  isChecking,
  onCheckUpdates,
  onPatchApplied,
}: {
  workspace: VerifiedWorkspaceContext;
  installedPatch: string;
  versionInfo: FieldAppVersionCheckDto | null;
  isOnline: boolean;
  isChecking: boolean;
  onCheckUpdates: () => Promise<void>;
  onPatchApplied: (newPatch: string) => void;
}) {
  const { t } = useTranslation();
  const runtime = getMobileRuntimeConfig();
  const platform = getMobilePlatformType();
  const driver = getActiveFieldStorageDriverName();
  const [isApplying, setIsApplying] = React.useState(false);

  const badge = statusBadgeMeta(versionInfo?.updateStatus);
  const canApplyPatch = versionInfo?.updateStatus === "PATCH_AVAILABLE";
  const needsBinaryDownload =
    versionInfo?.updateStatus === "BINARY_UPDATE_AVAILABLE" ||
    versionInfo?.updateStatus === "FORCE_UPDATE_REQUIRED";

  const handleApplyPatch = async () => {
    if (!versionInfo) return;
    setIsApplying(true);
    try {
      const res = await applyOtaPatchUpdate(versionInfo);
      onPatchApplied(res.appliedPatch);
      toast.success(
        t("fieldOps.native_update_toast_patch_applied", { patch: res.appliedPatch })
      );
      if (res.reloadRequired && typeof window !== "undefined") {
        window.setTimeout(() => window.location.reload(), 900);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg === "PATCH_CHECKSUM_MISMATCH") {
        toast.error(t("fieldOps.native_update_toast_checksum_error"));
      } else {
        toast.error(t("fieldOps.native_update_toast_check_failed"));
      }
    } finally {
      setIsApplying(false);
    }
  };

  const handleDownloadBinary = async () => {
    const opened = await openBinaryUpdateDownload(versionInfo?.storeOrApkUrl);
    if (!opened) {
      toast.warning(t("fieldOps.native_update_toast_no_download_url"));
    }
  };

  const checkedText = versionInfo?.checkedAt
    ? t("fieldOps.native_update_last_checked", {
        time: new Date(versionInfo.checkedAt).toLocaleString(),
      })
    : t("fieldOps.native_update_never_checked");

  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <Info className="size-4 text-foreground shrink-0" />
                <h2 className="text-sm font-semibold">{t("fieldOps.native_update_title")}</h2>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {t("fieldOps.native_update_desc")}
              </p>
            </div>
            <Badge variant={badge.variant} className="text-[10px] font-mono shrink-0">
              {t(badge.labelKey)}
            </Badge>
          </div>

          <div className="rounded-md border border-border divide-y divide-border text-xs">
            <div className="px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{t("fieldOps.native_update_app_version")}</span>
              <span className="font-mono font-medium">v{runtime.appVersion}</span>
            </div>
            <div className="px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{t("fieldOps.native_update_active_patch")}</span>
              <span className="font-mono font-medium">{installedPatch}</span>
            </div>
            {versionInfo?.latestPatch && (
              <div className="px-3 py-2 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t("fieldOps.native_update_latest_patch")}</span>
                <span className="font-mono font-medium">{versionInfo.latestPatch}</span>
              </div>
            )}
            <div className="px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{t("fieldOps.native_update_channel")}</span>
              <span className="font-mono uppercase">{versionInfo?.releaseChannel || "stable"}</span>
            </div>
            <div className="px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{t("fieldOps.native_update_platform")}</span>
              <span className="font-mono">
                {platform} · {driver}
              </span>
            </div>
            <div className="px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{t("fieldOps.native_update_app_id")}</span>
              <span className="font-mono">{runtime.appId}</span>
            </div>
            <div className="px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{t("fieldOps.native_update_workspace")}</span>
              <span className="font-mono truncate">{workspace.workspaceOrigin}</span>
            </div>
          </div>

          {versionInfo?.releaseNotes && (
            <div className="rounded-md border border-border bg-muted/30 px-3 py-2 space-y-1">
              <p className="text-[11px] font-semibold text-foreground">
                {t("fieldOps.native_update_release_notes")}
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {versionInfo.releaseNotes}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] font-mono text-muted-foreground">{checkedText}</span>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!isOnline || isChecking || isApplying}
                onClick={() => void onCheckUpdates()}
              >
                {isChecking ? (
                  <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                ) : (
                  <RefreshCw className="size-3.5 mr-1.5" />
                )}
                {isChecking
                  ? t("fieldOps.native_update_checking")
                  : t("fieldOps.native_update_btn_check")}
              </Button>

              {canApplyPatch && (
                <Button
                  type="button"
                  size="sm"
                  disabled={!isOnline || isApplying}
                  onClick={() => void handleApplyPatch()}
                >
                  {isApplying ? (
                    <Loader2 className="size-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <Sparkles className="size-3.5 mr-1.5" />
                  )}
                  {isApplying
                    ? t("fieldOps.native_update_applying_patch")
                    : t("fieldOps.native_update_btn_apply_patch")}
                </Button>
              )}

              {needsBinaryDownload && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleDownloadBinary()}
                >
                  <Download className="size-3.5 mr-1.5" />
                  {t("fieldOps.native_update_btn_download_binary")}
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function ForceUpdateBlockingGate({
  versionInfo,
}: {
  versionInfo: FieldAppVersionCheckDto;
}) {
  const { t } = useTranslation();

  const handleDownload = async () => {
    const opened = await openBinaryUpdateDownload(versionInfo.storeOrApkUrl);
    if (!opened) {
      toast.warning(t("fieldOps.native_update_toast_no_download_url"));
    }
  };

  return (
    <Card className="border-destructive/40">
      <CardContent className="py-10 px-5 text-center space-y-3">
        <ShieldAlert className="size-8 mx-auto text-destructive" />
        <div className="space-y-1 max-w-sm mx-auto">
          <h2 className="text-sm font-semibold text-foreground">
            {t("fieldOps.native_update_force_title")}
          </h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {t("fieldOps.native_update_force_desc", {
              current: `v${versionInfo.currentVersion}`,
              min: `v${versionInfo.minRequiredVersion}`,
            })}
          </p>
        </div>
        <Button type="button" size="sm" onClick={() => void handleDownload()}>
          <ExternalLink className="size-3.5 mr-1.5" />
          {t("fieldOps.native_update_btn_download_binary")}
        </Button>
      </CardContent>
    </Card>
  );
}

export function UpdateAvailableBanner({
  versionInfo,
  onOpenVersionTab,
}: {
  versionInfo: FieldAppVersionCheckDto;
  onOpenVersionTab: () => void;
}) {
  const { t } = useTranslation();
  if (
    versionInfo.updateStatus !== "PATCH_AVAILABLE" &&
    versionInfo.updateStatus !== "BINARY_UPDATE_AVAILABLE"
  ) {
    return null;
  }

  const label =
    versionInfo.updateStatus === "PATCH_AVAILABLE"
      ? t("fieldOps.native_update_banner_patch", { patch: versionInfo.latestPatch })
      : t("fieldOps.native_update_banner_binary", { version: `v${versionInfo.latestVersion}` });

  return (
    <button
      type="button"
      onClick={onOpenVersionTab}
      className="w-full rounded-md border border-border bg-card hover:bg-muted/40 transition-colors px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer"
    >
      <div className="flex items-center gap-2 min-w-0">
        <CheckCircle2 className="size-3.5 text-foreground shrink-0" />
        <span className="text-xs text-foreground truncate">{label}</span>
      </div>
      <Badge variant="outline" className="text-[10px] font-mono shrink-0">
        {t("fieldOps.native_tab_app_info")}
      </Badge>
    </button>
  );
}
