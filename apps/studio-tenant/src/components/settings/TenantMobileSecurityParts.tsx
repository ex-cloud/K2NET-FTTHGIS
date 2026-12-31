import * as React from "react";
import { Copy, Download, Loader2, QrCode, Save, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  QrSvg,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type {
  RegisteredFieldDeviceDto,
  TenantFieldNativePolicyDto,
  TenantOnboardingQrDto,
  UpdateTenantFieldNativePolicyRequest,
} from "../../lib/field-ops";

export function MobileOnboardingQrPanel({
  qrPayload,
  isLoading,
}: {
  qrPayload: TenantOnboardingQrDto | null;
  isLoading: boolean;
}) {
  const { t } = useTranslation();
  const qrContainerRef = React.useRef<HTMLDivElement | null>(null);

  const handleCopyDeepLink = async () => {
    if (!qrPayload?.deepLinkOnboardingUri) return;
    try {
      await navigator.clipboard.writeText(qrPayload.deepLinkOnboardingUri);
      toast.success(t("fieldOps.mdm_qr_copied"));
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadQrSvg = () => {
    const svgEl = qrContainerRef.current?.querySelector("svg");
    if (!svgEl || !qrPayload) return;
    const svgMarkup = new XMLSerializer().serializeToString(svgEl);
    const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `k2net-field-onboarding-${qrPayload.tenantSlug}.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rounded-lg border border-border/60 bg-muted/20 p-4 flex flex-col sm:flex-row items-start sm:items-center gap-4">
      <div ref={qrContainerRef} className="shrink-0">
        {isLoading ? (
          <div className="size-[144px] rounded-md border border-border bg-muted/40 flex items-center justify-center">
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          </div>
        ) : qrPayload ? (
          <QrSvg value={qrPayload.deepLinkOnboardingUri} size={144} />
        ) : (
          <div className="size-[144px] rounded-md border border-border bg-muted/40 flex items-center justify-center">
            <QrCode className="size-6 text-muted-foreground" />
          </div>
        )}
      </div>

      <div className="min-w-0 flex-1 space-y-2">
        <div className="space-y-0.5">
          <h4 className="text-xs font-semibold text-foreground">{t("fieldOps.mdm_qr_title")}</h4>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {t("fieldOps.mdm_qr_desc")}
          </p>
        </div>

        {qrPayload && (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline" className="text-[10px] font-mono">
                {qrPayload.workspaceUrl}
              </Badge>
              <Badge variant="secondary" className="text-[10px] font-mono">
                {qrPayload.appId}
              </Badge>
            </div>
            <p className="text-[11px] font-mono text-muted-foreground break-all">
              {qrPayload.deepLinkOnboardingUri}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="button" size="sm" variant="outline" onClick={() => void handleCopyDeepLink()}>
                <Copy className="size-3.5 mr-1.5" />
                {t("fieldOps.mdm_qr_copy_uri")}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={handleDownloadQrSvg}>
                <Download className="size-3.5 mr-1.5" />
                {t("fieldOps.mdm_qr_download_svg")}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function MobilePolicyEditorPanel({
  policy,
  canManage,
  isSaving,
  onSave,
}: {
  policy: TenantFieldNativePolicyDto;
  canManage: boolean;
  isSaving: boolean;
  onSave: (req: UpdateTenantFieldNativePolicyRequest) => void;
}) {
  const { t } = useTranslation();
  const [rootPolicy, setRootPolicy] = React.useState(policy.rootJailbreakPolicy);
  const [mockGpsPolicy, setMockGpsPolicy] = React.useState(policy.mockGpsPolicy);
  const [requireScreenLock, setRequireScreenLock] = React.useState(policy.requireScreenLock);
  const [requireBiometric, setRequireBiometric] = React.useState(policy.requireBiometricUnlock);
  const [minAndroidSdk, setMinAndroidSdk] = React.useState(String(policy.minAndroidSdk));
  const [minIosMajor, setMinIosMajor] = React.useState(String(policy.minIosMajor));
  const [gpsIntervalSec, setGpsIntervalSec] = React.useState(String(policy.gpsPingIntervalSeconds));

  React.useEffect(() => {
    setRootPolicy(policy.rootJailbreakPolicy);
    setMockGpsPolicy(policy.mockGpsPolicy);
    setRequireScreenLock(policy.requireScreenLock);
    setRequireBiometric(policy.requireBiometricUnlock);
    setMinAndroidSdk(String(policy.minAndroidSdk));
    setMinIosMajor(String(policy.minIosMajor));
    setGpsIntervalSec(String(policy.gpsPingIntervalSeconds));
  }, [policy]);

  const handleSubmit = () => {
    onSave({
      rootJailbreakPolicy: rootPolicy === "BLOCK" ? "BLOCK" : "WARN_AND_AUDIT",
      mockGpsPolicy: mockGpsPolicy === "WARN_AND_AUDIT" ? "WARN_AND_AUDIT" : "BLOCK",
      requireScreenLock,
      requireBiometricUnlock: requireBiometric,
      minAndroidSdk: Number.parseInt(minAndroidSdk, 10) || 28,
      minIosMajor: Number.parseInt(minIosMajor, 10) || 15,
      gpsPingIntervalSeconds: Number.parseInt(gpsIntervalSec, 10) || 60,
    });
  };

  return (
    <div className="rounded-lg border border-border/60 bg-card p-4 space-y-3.5">
      <h4 className="text-xs font-semibold text-foreground">{t("fieldOps.mdm_policy_title")}</h4>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label className="text-xs">{t("fieldOps.mdm_policy_root")}</Label>
          <Select value={rootPolicy} onValueChange={setRootPolicy} disabled={!canManage}>
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="WARN_AND_AUDIT" className="text-xs">
                {t("fieldOps.mdm_policy_root_warn")}
              </SelectItem>
              <SelectItem value="BLOCK" className="text-xs">
                {t("fieldOps.mdm_policy_root_block")}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs">{t("fieldOps.mdm_policy_mock_gps")}</Label>
          <Select value={mockGpsPolicy} onValueChange={setMockGpsPolicy} disabled={!canManage}>
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="BLOCK" className="text-xs">
                {t("fieldOps.mdm_policy_mock_block")}
              </SelectItem>
              <SelectItem value="WARN_AND_AUDIT" className="text-xs">
                {t("fieldOps.mdm_policy_mock_warn")}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1">
          <Label className="text-xs">{t("fieldOps.mdm_policy_min_android")}</Label>
          <Input
            type="number"
            min={24}
            max={40}
            value={minAndroidSdk}
            disabled={!canManage}
            onChange={(e) => setMinAndroidSdk(e.target.value)}
            className="h-8 text-xs font-mono"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{t("fieldOps.mdm_policy_min_ios")}</Label>
          <Input
            type="number"
            min={13}
            max={30}
            value={minIosMajor}
            disabled={!canManage}
            onChange={(e) => setMinIosMajor(e.target.value)}
            className="h-8 text-xs font-mono"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{t("fieldOps.mdm_policy_gps_interval")}</Label>
          <Input
            type="number"
            min={15}
            max={600}
            value={gpsIntervalSec}
            disabled={!canManage}
            onChange={(e) => setGpsIntervalSec(e.target.value)}
            className="h-8 text-xs font-mono"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        <div className="flex items-center justify-between rounded-md border border-border/60 px-3 py-2">
          <span className="text-xs text-foreground">{t("fieldOps.mdm_policy_screen_lock")}</span>
          <Switch
            checked={requireScreenLock}
            disabled={!canManage}
            onCheckedChange={setRequireScreenLock}
          />
        </div>
        <div className="flex items-center justify-between rounded-md border border-border/60 px-3 py-2">
          <span className="text-xs text-foreground">{t("fieldOps.mdm_policy_biometric")}</span>
          <Switch
            checked={requireBiometric}
            disabled={!canManage}
            onCheckedChange={setRequireBiometric}
          />
        </div>
      </div>

      {canManage && (
        <div className="flex justify-end pt-1">
          <Button type="button" size="sm" disabled={isSaving} onClick={handleSubmit}>
            {isSaving ? (
              <Loader2 className="size-3.5 mr-1.5 animate-spin" />
            ) : (
              <Save className="size-3.5 mr-1.5" />
            )}
            {t("common.save_changes")}
          </Button>
        </div>
      )}
    </div>
  );
}

export function RevokeMobileDeviceDialog({
  target,
  isPending,
  onClose,
  onConfirm,
}: {
  target: RegisteredFieldDeviceDto | null;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = React.useState("");

  React.useEffect(() => {
    if (target) setReason("");
  }, [target]);

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-1.5">
            <ShieldAlert className="size-4 text-destructive" />
            {t("fieldOps.mdm_revoke_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("fieldOps.mdm_revoke_desc")}
          </DialogDescription>
        </DialogHeader>

        {target && (
          <div className="space-y-3 py-1">
            <div className="rounded-md border border-border bg-muted/20 p-2.5 text-xs">
              <div className="font-semibold text-foreground">{target.deviceName}</div>
              <div className="font-mono text-[11px] text-muted-foreground">
                {target.actorLabel} · {target.platform} {target.osVersion || ""}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("fieldOps.mdm_revoke_reason_label")}</Label>
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t("fieldOps.mdm_revoke_reason_placeholder")}
                className="h-8 text-xs"
              />
            </div>
          </div>
        )}

        <DialogFooter>
          <Button type="button" size="sm" variant="outline" disabled={isPending} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={isPending}
            onClick={() => onConfirm(reason)}
          >
            {isPending && <Loader2 className="size-3.5 mr-1.5 animate-spin" />}
            {t("fieldOps.mdm_revoke_confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
