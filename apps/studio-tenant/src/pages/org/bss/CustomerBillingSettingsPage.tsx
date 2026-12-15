import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Input,
  Label,
  PageHero,
  PageLayout,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@k2net/ui";
import { Copy, CreditCard, Loader2, Lock, MessageSquare, Save, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { useTenantSubscription } from "../../../hooks/useTenantSubscription";

interface BillingConfigRecord {
  id?: string;
  provider: string;
  isActive: boolean;
  isSandbox: boolean;
  merchantCode?: string | null;
  hasApiKey: boolean;
  hasPrivateKey: boolean;
  hasWebhookSecret: boolean;
  taxRatePercent: number;
  lateFeeAmount: number;
  invoiceDueDays: number;
  invoicePrefix: string;
  autoGenerateEnabled: boolean;
  autoIsolateOnOverdue: boolean;
  waBillingEnabled: boolean;
  waPhoneNumberId?: string | null;
  waWabaId?: string | null;
  hasWaAccessToken: boolean;
  waReminderDaysBefore: number;
  bankTransferInstructions?: string | null;
  organizationSlug?: string;
  webhookCallbackUrl?: string;
  hasBssSuiteFeature: boolean;
}

interface BillingFormState {
  provider: string;
  isActive: boolean;
  isSandbox: boolean;
  merchantCode: string;
  apiKey: string;
  privateKey: string;
  webhookSecret: string;
  taxRatePercent: string;
  lateFeeAmount: string;
  invoiceDueDays: string;
  invoicePrefix: string;
  autoGenerateEnabled: boolean;
  autoIsolateOnOverdue: boolean;
  waBillingEnabled: boolean;
  waPhoneNumberId: string;
  waWabaId: string;
  waAccessToken: string;
  waReminderDaysBefore: string;
  bankTransferInstructions: string;
}

const DEFAULT_FORM: BillingFormState = {
  provider: "XENDIT",
  isActive: false,
  isSandbox: true,
  merchantCode: "",
  apiKey: "",
  privateKey: "",
  webhookSecret: "",
  taxRatePercent: "11",
  lateFeeAmount: "0",
  invoiceDueDays: "7",
  invoicePrefix: "INV",
  autoGenerateEnabled: true,
  autoIsolateOnOverdue: true,
  waBillingEnabled: false,
  waPhoneNumberId: "",
  waWabaId: "",
  waAccessToken: "",
  waReminderDaysBefore: "3",
  bankTransferInstructions: "",
};

function ByoPaymentGatewayCard({
  t,
  form,
  setForm,
  cfg,
  disabled,
}: {
  t: ReturnType<typeof useTranslation>["t"];
  form: BillingFormState;
  setForm: React.Dispatch<React.SetStateAction<BillingFormState>>;
  cfg: BillingConfigRecord | undefined;
  disabled: boolean;
}) {
  const computedWebhook = cfg?.organizationSlug
    ? `${window.location.origin}/api/v1/webhooks/customer-billing/${cfg.organizationSlug}/${form.provider.toLowerCase()}`
    : cfg?.webhookCallbackUrl || "";

  const handleCopy = () => {
    if (!computedWebhook) return;
    void navigator.clipboard.writeText(computedWebhook);
    toast.success(t("billing.bss_cfg_webhook_copied"));
  };

  return (
    <Card className="border-border/60 bg-card">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <CreditCard className="size-4 text-muted-foreground" />
          {t("billing.bss_cfg_pg_section")}
        </CardTitle>
        <CardDescription className="text-xs">{t("billing.bss_cfg_pg_section_desc")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <Label className="text-xs">{t("billing.bss_cfg_provider_label")}</Label>
            <Select
              value={form.provider}
              disabled={disabled}
              onValueChange={(v) => setForm((prev) => ({ ...prev, provider: v }))}
            >
              <SelectTrigger className="h-8 text-xs font-mono">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="XENDIT" className="text-xs font-mono">XENDIT</SelectItem>
                <SelectItem value="MIDTRANS" className="text-xs font-mono">MIDTRANS (Snap)</SelectItem>
                <SelectItem value="TRIPAY" className="text-xs font-mono">TRIPAY</SelectItem>
                <SelectItem value="DUITKU" className="text-xs font-mono">DUITKU</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">{t("billing.bss_cfg_merchant_code")}</Label>
            <Input
              value={form.merchantCode}
              disabled={disabled}
              onChange={(e) => setForm((prev) => ({ ...prev, merchantCode: e.target.value }))}
              placeholder="T12345 / DS12345"
              className="h-8 text-xs font-mono"
            />
          </div>
          <div className="flex flex-col justify-end gap-2 pb-1">
            <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
              <Checkbox
                checked={form.isActive}
                disabled={disabled}
                onCheckedChange={(v) => setForm((prev) => ({ ...prev, isActive: Boolean(v) }))}
              />
              <span>{t("billing.bss_cfg_active_toggle")}</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
              <Checkbox
                checked={form.isSandbox}
                disabled={disabled}
                onCheckedChange={(v) => setForm((prev) => ({ ...prev, isSandbox: Boolean(v) }))}
              />
              <span>{t("billing.bss_cfg_sandbox_toggle")}</span>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs">{t("billing.bss_cfg_api_key")}</Label>
              {cfg?.hasApiKey && <Badge variant="secondary" className="text-[9px] font-mono">SAVED</Badge>}
            </div>
            <Input
              type="password"
              value={form.apiKey}
              disabled={disabled}
              onChange={(e) => setForm((prev) => ({ ...prev, apiKey: e.target.value }))}
              placeholder={cfg?.hasApiKey ? t("billing.bss_cfg_secret_saved_hint") : "xnd_... / SB-Mid-server-..."}
              className="h-8 text-xs font-mono"
            />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs">{t("billing.bss_cfg_private_key")}</Label>
              {cfg?.hasPrivateKey && <Badge variant="secondary" className="text-[9px] font-mono">SAVED</Badge>}
            </div>
            <Input
              type="password"
              value={form.privateKey}
              disabled={disabled}
              onChange={(e) => setForm((prev) => ({ ...prev, privateKey: e.target.value }))}
              placeholder={cfg?.hasPrivateKey ? t("billing.bss_cfg_secret_saved_hint") : "••••••••"}
              className="h-8 text-xs font-mono"
            />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs">{t("billing.bss_cfg_webhook_secret")}</Label>
              {cfg?.hasWebhookSecret && <Badge variant="secondary" className="text-[9px] font-mono">SAVED</Badge>}
            </div>
            <Input
              type="password"
              value={form.webhookSecret}
              disabled={disabled}
              onChange={(e) => setForm((prev) => ({ ...prev, webhookSecret: e.target.value }))}
              placeholder={cfg?.hasWebhookSecret ? t("billing.bss_cfg_secret_saved_hint") : "whsec_..."}
              className="h-8 text-xs font-mono"
            />
          </div>
        </div>

        <div className="space-y-1.5 pt-2 border-t border-border/60">
          <Label className="text-xs">{t("billing.bss_cfg_webhook_url_label")}</Label>
          <div className="flex items-center gap-2">
            <Input readOnly value={computedWebhook} className="h-8 text-xs font-mono bg-muted/40" />
            <Button type="button" size="sm" variant="outline" onClick={handleCopy} className="h-7 px-2.5 text-xs font-medium gap-1.5 shrink-0">
              <Copy className="size-3.5" />
              {t("common.copy")}
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">{t("billing.bss_cfg_webhook_url_desc")}</p>
        </div>
      </CardContent>
    </Card>
  );
}

export function CustomerBillingSettingsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const { canAccessBssSuite } = useTenantSubscription();
  const canManage = canAccess("subscribers.billing.manage") || canAccess("billing.manage");

  const [form, setForm] = React.useState<BillingFormState>(DEFAULT_FORM);

  const { data: cfg, isLoading } = useQuery<BillingConfigRecord>({
    queryKey: ["bss-billing-config"],
    queryFn: () => apiClient<BillingConfigRecord>("/api/v1/bss/billing-config"),
    staleTime: 20 * 1000,
  });

  React.useEffect(() => {
    if (!cfg) return;
    setForm({
      provider: cfg.provider || "XENDIT",
      isActive: Boolean(cfg.isActive),
      isSandbox: Boolean(cfg.isSandbox),
      merchantCode: cfg.merchantCode || "",
      apiKey: "",
      privateKey: "",
      webhookSecret: "",
      taxRatePercent: String(cfg.taxRatePercent ?? 11),
      lateFeeAmount: String(cfg.lateFeeAmount ?? 0),
      invoiceDueDays: String(cfg.invoiceDueDays ?? 7),
      invoicePrefix: cfg.invoicePrefix || "INV",
      autoGenerateEnabled: Boolean(cfg.autoGenerateEnabled),
      autoIsolateOnOverdue: Boolean(cfg.autoIsolateOnOverdue),
      waBillingEnabled: Boolean(cfg.waBillingEnabled),
      waPhoneNumberId: cfg.waPhoneNumberId || "",
      waWabaId: cfg.waWabaId || "",
      waAccessToken: "",
      waReminderDaysBefore: String(cfg.waReminderDaysBefore ?? 3),
      bankTransferInstructions: cfg.bankTransferInstructions || "",
    });
  }, [cfg]);

  const saveMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiClient<BillingConfigRecord>("/api/v1/bss/billing-config", {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast.success(t("billing.bss_cfg_saved"));
      void queryClient.invalidateQueries({ queryKey: ["bss-billing-config"] });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const suiteUnlocked = Boolean(cfg?.hasBssSuiteFeature || canAccessBssSuite);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveMutation.mutate({
      provider: form.provider,
      isActive: form.isActive,
      isSandbox: form.isSandbox,
      merchantCode: form.merchantCode.trim() || null,
      apiKey: form.apiKey.trim() || undefined,
      privateKey: form.privateKey.trim() || undefined,
      webhookSecret: form.webhookSecret.trim() || undefined,
      taxRatePercent: Number.parseFloat(form.taxRatePercent) || 0,
      lateFeeAmount: Number.parseFloat(form.lateFeeAmount) || 0,
      invoiceDueDays: Number.parseInt(form.invoiceDueDays, 10) || 7,
      invoicePrefix: form.invoicePrefix.trim() || "INV",
      autoGenerateEnabled: form.autoGenerateEnabled,
      autoIsolateOnOverdue: form.autoIsolateOnOverdue,
      waBillingEnabled: form.waBillingEnabled,
      waPhoneNumberId: form.waPhoneNumberId.trim() || null,
      waWabaId: form.waWabaId.trim() || null,
      waAccessToken: form.waAccessToken.trim() || undefined,
      waReminderDaysBefore: Number.parseInt(form.waReminderDaysBefore, 10) || 3,
      bankTransferInstructions: form.bankTransferInstructions.trim() || null,
    });
  };

  return (
    <PageLayout maxWidth="6xl" className="space-y-6">
      <PageHero
        title={t("billing.bss_cfg_title")}
        subtitle={t("billing.bss_cfg_subtitle")}
        actions={
          canManage && suiteUnlocked ? (
            <Button
              size="sm"
              disabled={saveMutation.isPending || isLoading}
              onClick={handleSubmit}
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              {saveMutation.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
              {t("common.save")}
            </Button>
          ) : undefined
        }
      />

      {!suiteUnlocked ? (
        <Card className="p-8 border-border/60 bg-card flex flex-col items-center text-center gap-3">
          <Lock className="size-8 text-muted-foreground" />
          <div className="space-y-1 max-w-md">
            <h3 className="text-sm font-semibold text-foreground">{t("billing.bss_suite_locked_title")}</h3>
            <p className="text-xs text-muted-foreground">{t("billing.bss_suite_locked_desc")}</p>
          </div>
          <Button size="sm" onClick={() => void navigate({ to: "/billing/marketplace" })} className="h-7 px-2.5 text-xs font-medium">
            {t("nav.billing_marketplace")}
          </Button>
        </Card>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="rounded-md border border-border/60 bg-muted/30 px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-muted-foreground">
            <ShieldCheck className="size-4 text-foreground shrink-0" />
            <span>{t("billing.bss_cfg_sudo_notice")}</span>
          </div>

          <ByoPaymentGatewayCard t={t} form={form} setForm={setForm} cfg={cfg} disabled={!canManage || isLoading} />

          <Card className="border-border/60 bg-card">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <SlidersHorizontal className="size-4 text-muted-foreground" />
                {t("billing.bss_cfg_policy_section")}
              </CardTitle>
              <CardDescription className="text-xs">{t("billing.bss_cfg_policy_section_desc")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("billing.bss_cfg_tax_rate")}</Label>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    disabled={!canManage}
                    value={form.taxRatePercent}
                    onChange={(e) => setForm((p) => ({ ...p, taxRatePercent: e.target.value }))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("billing.bss_cfg_late_fee")}</Label>
                  <Input
                    type="number"
                    min={0}
                    step={1000}
                    disabled={!canManage}
                    value={form.lateFeeAmount}
                    onChange={(e) => setForm((p) => ({ ...p, lateFeeAmount: e.target.value }))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("billing.bss_cfg_due_days")}</Label>
                  <Input
                    type="number"
                    min={1}
                    max={60}
                    disabled={!canManage}
                    value={form.invoiceDueDays}
                    onChange={(e) => setForm((p) => ({ ...p, invoiceDueDays: e.target.value }))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("billing.bss_cfg_prefix")}</Label>
                  <Input
                    disabled={!canManage}
                    value={form.invoicePrefix}
                    onChange={(e) => setForm((p) => ({ ...p, invoicePrefix: e.target.value }))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-6 pt-1">
                <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                  <Checkbox
                    checked={form.autoGenerateEnabled}
                    disabled={!canManage}
                    onCheckedChange={(v) => setForm((p) => ({ ...p, autoGenerateEnabled: Boolean(v) }))}
                  />
                  <span>{t("billing.bss_cfg_auto_generate")}</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                  <Checkbox
                    checked={form.autoIsolateOnOverdue}
                    disabled={!canManage}
                    onCheckedChange={(v) => setForm((p) => ({ ...p, autoIsolateOnOverdue: Boolean(v) }))}
                  />
                  <span>{t("billing.bss_cfg_auto_isolate")}</span>
                </label>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">{t("billing.bss_cfg_bank_instructions")}</Label>
                <Textarea
                  rows={3}
                  disabled={!canManage}
                  value={form.bankTransferInstructions}
                  onChange={(e) => setForm((p) => ({ ...p, bankTransferInstructions: e.target.value }))}
                  placeholder={t("billing.bss_cfg_bank_instructions_placeholder")}
                  className="text-xs"
                />
              </div>
            </CardContent>
          </Card>

          <Card className="border-border/60 bg-card">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <MessageSquare className="size-4 text-muted-foreground" />
                {t("billing.bss_cfg_wa_section")}
              </CardTitle>
              <CardDescription className="text-xs">{t("billing.bss_cfg_wa_section_desc")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                <Checkbox
                  checked={form.waBillingEnabled}
                  disabled={!canManage}
                  onCheckedChange={(v) => setForm((p) => ({ ...p, waBillingEnabled: Boolean(v) }))}
                />
                <span>{t("billing.bss_cfg_wa_enabled")}</span>
              </label>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("billing.bss_cfg_wa_phone_id")}</Label>
                  <Input
                    disabled={!canManage}
                    value={form.waPhoneNumberId}
                    onChange={(e) => setForm((p) => ({ ...p, waPhoneNumberId: e.target.value }))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("billing.bss_cfg_wa_waba_id")}</Label>
                  <Input
                    disabled={!canManage}
                    value={form.waWabaId}
                    onChange={(e) => setForm((p) => ({ ...p, waWabaId: e.target.value }))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs">{t("billing.bss_cfg_wa_token")}</Label>
                    {cfg?.hasWaAccessToken && <Badge variant="secondary" className="text-[9px] font-mono">SAVED</Badge>}
                  </div>
                  <Input
                    type="password"
                    disabled={!canManage}
                    value={form.waAccessToken}
                    onChange={(e) => setForm((p) => ({ ...p, waAccessToken: e.target.value }))}
                    placeholder={cfg?.hasWaAccessToken ? t("billing.bss_cfg_secret_saved_hint") : "EAAG..."}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">{t("billing.bss_cfg_wa_days_before")}</Label>
                  <Input
                    type="number"
                    min={0}
                    max={14}
                    disabled={!canManage}
                    value={form.waReminderDaysBefore}
                    onChange={(e) => setForm((p) => ({ ...p, waReminderDaysBefore: e.target.value }))}
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        </form>
      )}
    </PageLayout>
  );
}
