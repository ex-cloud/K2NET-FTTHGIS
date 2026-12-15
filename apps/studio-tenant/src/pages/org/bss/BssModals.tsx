import * as React from "react";
import { useTranslation } from "@k2net/i18n";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@k2net/ui";
import { Loader2 } from "lucide-react";

export interface IspServicePlanRecord {
  id: string;
  code: string;
  name: string;
  description?: string;
  planType: string;
  downloadMbps: number;
  uploadMbps: number;
  burstDownloadMbps?: number | null;
  burstUploadMbps?: number | null;
  fupQuotaGb?: number | null;
  monthlyPrice: number;
  currency: string;
  billingCycle: string;
  graceDays: number;
  radiusProfileName?: string;
  isolationProfileName?: string;
  isActive: boolean;
  activeSubscriberCount?: number;
}

export interface SubscriberSubscriptionRecord {
  id: string;
  projectId: string;
  projectName?: string;
  projectCode?: string;
  customerId: string;
  customerCode?: string;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  odpCode?: string;
  splitterPortNumber?: number | null;
  planId: string;
  planCode?: string;
  planName?: string;
  downloadMbps?: number;
  uploadMbps?: number;
  planMonthlyPrice?: number;
  effectiveMonthlyPrice?: number;
  monthlyPriceOverride?: number | null;
  currency?: string;
  billingCycle?: string;
  contractNumber: string;
  pppoeUsername?: string;
  hasPppoePassword?: boolean;
  ontSerialNumber?: string;
  vlanId?: number | null;
  staticIp?: string;
  billingDay?: number;
  activatedAt?: string | null;
  nextBillingDate?: string | null;
  isolatedAt?: string | null;
  terminatedAt?: string | null;
  status: string;
  notes?: string;
}

export interface CustomerOption {
  id: string;
  code: string;
  name?: string;
  projectId?: string;
  projectName?: string;
}

export function ServicePlanFormModal({
  open,
  onOpenChange,
  editingPlan,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingPlan: IspServicePlanRecord | null;
  isSubmitting: boolean;
  onSubmit: (payload: Record<string, unknown>, editId?: string) => void;
}) {
  const { t } = useTranslation();
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [planType, setPlanType] = React.useState("RESIDENTIAL");
  const [downloadMbps, setDownloadMbps] = React.useState("30");
  const [uploadMbps, setUploadMbps] = React.useState("15");
  const [burstDown, setBurstDown] = React.useState("");
  const [burstUp, setBurstUp] = React.useState("");
  const [fupGb, setFupGb] = React.useState("");
  const [monthlyPrice, setMonthlyPrice] = React.useState("250000");
  const [billingCycle, setBillingCycle] = React.useState("MONTHLY");
  const [graceDays, setGraceDays] = React.useState("7");
  const [radiusProfile, setRadiusProfile] = React.useState("");
  const [isolirProfile, setIsolirProfile] = React.useState("ISOLIR_DEFAULT");
  const [isActive, setIsActive] = React.useState(true);
  const [description, setDescription] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    if (editingPlan) {
      setCode(editingPlan.code);
      setName(editingPlan.name);
      setPlanType(editingPlan.planType || "RESIDENTIAL");
      setDownloadMbps(String(editingPlan.downloadMbps ?? 20));
      setUploadMbps(String(editingPlan.uploadMbps ?? 10));
      setBurstDown(editingPlan.burstDownloadMbps != null ? String(editingPlan.burstDownloadMbps) : "");
      setBurstUp(editingPlan.burstUploadMbps != null ? String(editingPlan.burstUploadMbps) : "");
      setFupGb(editingPlan.fupQuotaGb != null ? String(editingPlan.fupQuotaGb) : "");
      setMonthlyPrice(String(editingPlan.monthlyPrice ?? 0));
      setBillingCycle(editingPlan.billingCycle || "MONTHLY");
      setGraceDays(String(editingPlan.graceDays ?? 7));
      setRadiusProfile(editingPlan.radiusProfileName || "");
      setIsolirProfile(editingPlan.isolationProfileName || "ISOLIR_DEFAULT");
      setIsActive(Boolean(editingPlan.isActive));
      setDescription(editingPlan.description || "");
      return;
    }
    setCode("");
    setName("");
    setPlanType("RESIDENTIAL");
    setDownloadMbps("30");
    setUploadMbps("15");
    setBurstDown("");
    setBurstUp("");
    setFupGb("");
    setMonthlyPrice("250000");
    setBillingCycle("MONTHLY");
    setGraceDays("7");
    setRadiusProfile("");
    setIsolirProfile("ISOLIR_DEFAULT");
    setIsActive(true);
    setDescription("");
  }, [open, editingPlan]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return;
    onSubmit(
      {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        description: description.trim() || undefined,
        planType,
        downloadMbps: Number.parseInt(downloadMbps, 10) || 20,
        uploadMbps: Number.parseInt(uploadMbps, 10) || 10,
        burstDownloadMbps: burstDown.trim() ? Number.parseInt(burstDown, 10) : null,
        burstUploadMbps: burstUp.trim() ? Number.parseInt(burstUp, 10) : null,
        fupQuotaGb: fupGb.trim() ? Number.parseInt(fupGb, 10) : null,
        monthlyPrice: Number.parseFloat(monthlyPrice) || 0,
        currency: "IDR",
        billingCycle,
        graceDays: Number.parseInt(graceDays, 10) || 7,
        radiusProfileName: radiusProfile.trim() || undefined,
        isolationProfileName: isolirProfile.trim() || "ISOLIR_DEFAULT",
        isActive,
      },
      editingPlan?.id
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">
              {editingPlan ? t("billing.bss_plans_edit_btn") : t("billing.bss_plans_add_btn")}
            </DialogTitle>
            <DialogDescription className="text-xs">{t("billing.bss_plans_subtitle")}</DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_plan_code")}</Label>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="HOME-30M"
                className="h-8 text-xs font-mono"
                required
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_plan_name")}</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Home Fiber 30 Mbps"
                className="h-8 text-xs"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_plan_type")}</Label>
              <Select value={planType} onValueChange={setPlanType}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="RESIDENTIAL" className="text-xs">RESIDENTIAL</SelectItem>
                  <SelectItem value="BUSINESS" className="text-xs">BUSINESS</SelectItem>
                  <SelectItem value="DEDICATED" className="text-xs">DEDICATED</SelectItem>
                  <SelectItem value="HOTSPOT" className="text-xs">HOTSPOT</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_plan_download")}</Label>
              <Input
                type="number"
                min={1}
                value={downloadMbps}
                onChange={(e) => setDownloadMbps(e.target.value)}
                className="h-8 text-xs font-mono"
                required
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_plan_upload")}</Label>
              <Input
                type="number"
                min={1}
                value={uploadMbps}
                onChange={(e) => setUploadMbps(e.target.value)}
                className="h-8 text-xs font-mono"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_plan_price")}</Label>
              <Input
                type="number"
                min={0}
                step={1000}
                placeholder="250000"
                value={monthlyPrice}
                onChange={(e) => setMonthlyPrice(e.target.value)}
                className="h-8 text-xs font-mono"
                required
              />
              <p className="text-[10px] text-muted-foreground leading-tight">{t("billing.bss_plan_price_hint")}</p>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_plan_cycle")}</Label>
              <Select value={billingCycle} onValueChange={setBillingCycle}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MONTHLY" className="text-xs">MONTHLY</SelectItem>
                  <SelectItem value="QUARTERLY" className="text-xs">QUARTERLY</SelectItem>
                  <SelectItem value="ANNUAL" className="text-xs">ANNUAL</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_plan_grace_days")}</Label>
              <Input
                type="number"
                min={0}
                max={60}
                value={graceDays}
                onChange={(e) => setGraceDays(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_plan_burst_down")}</Label>
              <Input type="number" min={1} value={burstDown} onChange={(e) => setBurstDown(e.target.value)} placeholder="—" className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_plan_burst_up")}</Label>
              <Input type="number" min={1} value={burstUp} onChange={(e) => setBurstUp(e.target.value)} placeholder="—" className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_plan_fup_gb")}</Label>
              <Input type="number" min={1} value={fupGb} onChange={(e) => setFupGb(e.target.value)} placeholder="—" className="h-8 text-xs font-mono" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_plan_radius_profile")}</Label>
              <Input value={radiusProfile} onChange={(e) => setRadiusProfile(e.target.value)} placeholder="30M/15M" className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_plan_isolir_profile")}</Label>
              <Input value={isolirProfile} onChange={(e) => setIsolirProfile(e.target.value)} placeholder="ISOLIR_DEFAULT" className="h-8 text-xs font-mono" />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">{t("common.notes")}</Label>
            <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className="text-xs" />
          </div>

          <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
            <Checkbox checked={isActive} onCheckedChange={(v) => setIsActive(Boolean(v))} />
            <span>{t("billing.bss_plan_active_toggle")}</span>
          </label>

          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={isSubmitting} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SubscriptionAssignModal({
  open,
  onOpenChange,
  customers,
  plans,
  fixedCustomerId,
  editingSub,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customers: CustomerOption[];
  plans: IspServicePlanRecord[];
  fixedCustomerId?: string;
  editingSub: SubscriberSubscriptionRecord | null;
  isSubmitting: boolean;
  onSubmit: (payload: Record<string, unknown>, editId?: string) => void;
}) {
  const { t } = useTranslation();
  const [customerId, setCustomerId] = React.useState("");
  const [planId, setPlanId] = React.useState("");
  const [pppoeUsername, setPppoeUsername] = React.useState("");
  const [pppoePassword, setPppoePassword] = React.useState("");
  const [ontSerialNumber, setOntSerialNumber] = React.useState("");
  const [vlanId, setVlanId] = React.useState("");
  const [staticIp, setStaticIp] = React.useState("");
  const [billingDay, setBillingDay] = React.useState("1");
  const [priceOverride, setPriceOverride] = React.useState("");
  const [status, setStatus] = React.useState("ACTIVE");
  const [notes, setNotes] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    if (editingSub) {
      setCustomerId(editingSub.customerId);
      setPlanId(editingSub.planId);
      setPppoeUsername(editingSub.pppoeUsername || "");
      setPppoePassword("");
      setOntSerialNumber(editingSub.ontSerialNumber || "");
      setVlanId(editingSub.vlanId != null ? String(editingSub.vlanId) : "");
      setStaticIp(editingSub.staticIp || "");
      setBillingDay(String(editingSub.billingDay ?? 1));
      setPriceOverride(editingSub.monthlyPriceOverride != null ? String(editingSub.monthlyPriceOverride) : "");
      setStatus(editingSub.status || "ACTIVE");
      setNotes(editingSub.notes || "");
      return;
    }
    setCustomerId(fixedCustomerId || customers[0]?.id || "");
    setPlanId(plans.find((p) => p.isActive)?.id || plans[0]?.id || "");
    setPppoeUsername("");
    setPppoePassword("");
    setOntSerialNumber("");
    setVlanId("");
    setStaticIp("");
    setBillingDay("1");
    setPriceOverride("");
    setStatus("ACTIVE");
    setNotes("");
  }, [open, editingSub, fixedCustomerId, customers, plans]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId || !planId) return;
    const targetCustomer = customers.find((c) => c.id === customerId);
    onSubmit(
      {
        customerId,
        projectId: targetCustomer?.projectId || editingSub?.projectId,
        planId,
        pppoeUsername: pppoeUsername.trim() || undefined,
        pppoePassword: pppoePassword.trim() || undefined,
        ontSerialNumber: ontSerialNumber.trim() || undefined,
        vlanId: vlanId.trim() ? Number.parseInt(vlanId, 10) : null,
        staticIp: staticIp.trim() || undefined,
        billingDay: Number.parseInt(billingDay, 10) || 1,
        monthlyPriceOverride: priceOverride.trim() ? Number.parseFloat(priceOverride) : null,
        status,
        notes: notes.trim() || undefined,
      },
      editingSub?.id
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">
              {editingSub ? t("billing.bss_subs_edit_btn") : t("billing.bss_subs_assign_btn")}
            </DialogTitle>
            <DialogDescription className="text-xs">{t("billing.bss_subs_subtitle")}</DialogDescription>
          </DialogHeader>

          {!editingSub && (
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_sub_customer_select")}</Label>
              <Select value={customerId} onValueChange={setCustomerId} disabled={Boolean(fixedCustomerId)}>
                <SelectTrigger className="h-8 text-xs font-mono">
                  <SelectValue placeholder={t("billing.bss_sub_customer_select")} />
                </SelectTrigger>
                <SelectContent>
                  {customers.map((c) => (
                    <SelectItem key={c.id} value={c.id} className="text-xs font-mono">
                      {c.code} — {c.name || c.code}{c.projectName ? ` (${c.projectName})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1">
            <Label className="text-xs">{t("billing.bss_sub_plan_select")}</Label>
            <Select value={planId} onValueChange={setPlanId}>
              <SelectTrigger className="h-8 text-xs font-mono">
                <SelectValue placeholder={t("billing.bss_sub_plan_select")} />
              </SelectTrigger>
              <SelectContent>
                {plans
                  .filter((p) => p.isActive || p.id === planId)
                  .map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs font-mono">
                      {p.code} — {p.name} ({p.downloadMbps}/{p.uploadMbps} Mbps)
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_sub_pppoe_user")}</Label>
              <Input
                value={pppoeUsername}
                onChange={(e) => setPppoeUsername(e.target.value)}
                placeholder="cust001@isp.net"
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_sub_pppoe_pass")}</Label>
              <Input
                type="password"
                value={pppoePassword}
                onChange={(e) => setPppoePassword(e.target.value)}
                placeholder={editingSub?.hasPppoePassword ? t("billing.bss_sub_pppoe_pass_hint") : "••••••••"}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_sub_ont_sn")}</Label>
              <Input
                value={ontSerialNumber}
                onChange={(e) => setOntSerialNumber(e.target.value)}
                placeholder="ZTEG1234ABCD"
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_sub_vlan")}</Label>
              <Input
                type="number"
                min={1}
                max={4094}
                value={vlanId}
                onChange={(e) => setVlanId(e.target.value)}
                placeholder="210"
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_sub_static_ip")}</Label>
              <Input
                value={staticIp}
                onChange={(e) => setStaticIp(e.target.value)}
                placeholder="10.20.1.50"
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_sub_billing_day")}</Label>
              <Input
                type="number"
                min={1}
                max={28}
                value={billingDay}
                onChange={(e) => setBillingDay(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("billing.bss_sub_price_override")}</Label>
              <Input
                type="number"
                min={0}
                value={priceOverride}
                onChange={(e) => setPriceOverride(e.target.value)}
                placeholder="—"
                className="h-8 text-xs font-mono"
              />
            </div>
            {!editingSub && (
              <div className="space-y-1">
                <Label className="text-xs">{t("common.status")}</Label>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ACTIVE" className="text-xs">ACTIVE</SelectItem>
                    <SelectItem value="PENDING_INSTALL" className="text-xs">PENDING_INSTALL</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <Label className="text-xs">{t("common.notes")}</Label>
            <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="text-xs" />
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="h-7 px-2.5 text-xs font-medium"
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting || !customerId || !planId}
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
