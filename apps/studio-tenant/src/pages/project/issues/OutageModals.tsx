import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Button,
  Input,
  Label,
  Textarea,
  Checkbox,
  Badge,
  DatePicker,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { AlertTriangle, Loader2, Radio, Send } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";

export interface OutageAssetOption {
  id: string;
  code: string;
  name: string;
  assetType: string;
}

export interface OutageImpactSimResult {
  projectId: string;
  rootAssetType: string;
  rootAssetId: string;
  rootAssetCode: string;
  rootAssetName: string;
  impactedOltCount: number;
  impactedOdcCount: number;
  impactedOdpCount: number;
  affectedCustomersCount: number;
  affectedCorporateCount: number;
  recipientsWithPhoneCount: number;
  affectedSubscribers: Array<{
    customerId: string;
    customerCode: string;
    customerName: string;
    phone?: string | null;
    odpCode?: string | null;
    contractNumber?: string | null;
    planName?: string | null;
    planType?: string | null;
    corporate: boolean;
    subscriptionStatus: string;
  }>;
}

export interface OutageRecord {
  id: string;
  projectId: string;
  rootAssetType: string;
  rootAssetId: string;
  rootAssetCode: string;
  rootAssetName?: string;
  title: string;
  description?: string;
  severity: string;
  status: string;
  affectedCustomersCount: number;
  affectedCorporateCount: number;
  waBroadcastStatus: string;
  waBroadcastCount: number;
  linkedTaskId?: string | null;
  startedAt: string;
  resolvedAt?: string | null;
  durationMinutes: number;
  rootCauseSummary?: string | null;
}

export interface PlannedMaintenanceRecord {
  id: string;
  projectId: string;
  targetAssetType: string;
  targetAssetId?: string | null;
  targetAssetCode: string;
  title: string;
  description?: string;
  scheduledStart: string;
  scheduledEnd: string;
  status: string;
  notifySubscribers: boolean;
  estimatedAffectedCount: number;
}

const ASSET_TYPES = ["POP", "OLT", "PON_PORT", "ODC", "ODP"] as const;

export function OutageFormModal({
  open,
  onOpenChange,
  projectId,
  mode,
  isSubmitting,
  onDeclare,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  projectId: string;
  mode: "simulate" | "declare";
  isSubmitting: boolean;
  onDeclare: (payload: {
    projectId: string;
    rootAssetType: string;
    rootAssetId: string;
    title: string;
    description: string;
    severity: string;
    autoCreateTicket: boolean;
  }) => void;
}) {
  const { t } = useTranslation();
  const [assetType, setAssetType] = React.useState<string>("OLT");
  const [assetId, setAssetId] = React.useState<string>("");
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [severity, setSeverity] = React.useState("MAJOR");
  const [autoCreateTicket, setAutoCreateTicket] = React.useState(true);
  const [simResult, setSimResult] = React.useState<OutageImpactSimResult | null>(null);
  const [simLoading, setSimLoading] = React.useState(false);

  const { data: candidates = [] } = useQuery<OutageAssetOption[]>({
    queryKey: ["outage-asset-candidates", projectId, assetType],
    enabled: open && Boolean(projectId),
    queryFn: () =>
      apiClient<OutageAssetOption[]>(
        `/api/v1/network/outages/assets?projectId=${encodeURIComponent(projectId)}&assetType=${encodeURIComponent(assetType)}`
      ),
    staleTime: 15 * 1000,
  });

  React.useEffect(() => {
    if (!open) return;
    setSimResult(null);
    if (candidates.length > 0 && !candidates.some((c) => c.id === assetId)) {
      setAssetId(candidates[0].id);
    } else if (candidates.length === 0) {
      setAssetId("");
    }
  }, [open, candidates, assetId]);

  const handleRunSimulation = async () => {
    if (!assetId) return;
    setSimLoading(true);
    try {
      const res = await apiClient<OutageImpactSimResult>("/api/v1/network/outages/simulate-impact", {
        method: "POST",
        body: JSON.stringify({ projectId, rootAssetType: assetType, rootAssetId: assetId }),
      });
      setSimResult(res);
    } finally {
      setSimLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assetId) return;
    if (mode === "simulate") {
      void handleRunSimulation();
      return;
    }
    if (!title.trim()) return;
    onDeclare({
      projectId,
      rootAssetType: assetType,
      rootAssetId: assetId,
      title: title.trim(),
      description: description.trim(),
      severity,
      autoCreateTicket,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl border-border bg-card flex flex-col max-h-[88vh] overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <Radio className="size-4 text-muted-foreground" />
            {mode === "simulate" ? t("inventory.outage_sim_title") : t("inventory.outage_btn_declare")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {mode === "simulate" ? t("inventory.outage_sim_desc") : t("inventory.outage_subtitle")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3.5 min-w-0 flex-1 overflow-y-auto pr-0.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.outage_field_asset_type")}</Label>
              <Select value={assetType} onValueChange={(v) => { setAssetType(v); setAssetId(""); setSimResult(null); }}>
                <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue className="truncate" /></SelectTrigger>
                <SelectContent>
                  {ASSET_TYPES.map((tp) => (
                    <SelectItem key={tp} value={tp} className="text-xs font-mono">{tp}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.outage_field_asset")}</Label>
              <Select value={assetId} onValueChange={(v) => { setAssetId(v); setSimResult(null); }}>
                <SelectTrigger className="w-full h-8 text-xs font-mono">
                  <SelectValue className="truncate" placeholder="—" />
                </SelectTrigger>
                <SelectContent>
                  {candidates.map((c) => (
                    <SelectItem key={c.id} value={c.id} className="text-xs font-mono">
                      {c.code}{c.name && c.name !== c.code ? ` — ${c.name}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/30 px-3 py-2">
            <div className="text-xs text-muted-foreground min-w-0">
              {simResult
                ? t("inventory.outage_sim_result_summary", {
                    customers: simResult.affectedCustomersCount,
                    corporate: simResult.affectedCorporateCount,
                    phones: simResult.recipientsWithPhoneCount,
                    olts: simResult.impactedOltCount,
                    odcs: simResult.impactedOdcCount,
                    odps: simResult.impactedOdpCount,
                  })
                : t("inventory.outage_sim_desc")}
            </div>
            <Button type="button" size="sm" variant="outline" disabled={!assetId || simLoading} onClick={() => void handleRunSimulation()} className="h-7 px-2.5 text-xs font-medium shrink-0 gap-1.5">
              {simLoading && <Loader2 className="size-3.5 animate-spin" />}
              {t("inventory.outage_btn_simulate")}
            </Button>
          </div>

          {simResult && simResult.affectedSubscribers.length > 0 && (
            <div className="rounded-md border border-border bg-muted/20 p-2.5 max-h-40 overflow-y-auto space-y-1.5">
              {simResult.affectedSubscribers.map((sub) => (
                <div key={sub.customerId} className="flex items-center justify-between gap-2 text-xs border-b border-border/50 pb-1 last:border-0 last:pb-0">
                  <div className="min-w-0">
                    <span className="font-medium text-foreground">{sub.customerName}</span>{" "}
                    <span className="font-mono text-[11px] text-muted-foreground">({sub.customerCode})</span>
                    <div className="text-[11px] text-muted-foreground font-mono truncate">
                      {sub.odpCode || "—"} · {sub.planName || "—"} · {sub.phone || "—"}
                    </div>
                  </div>
                  {sub.corporate && <Badge variant="secondary" className="text-[10px] font-medium shrink-0">CORPORATE</Badge>}
                </div>
              ))}
            </div>
          )}

          {mode === "declare" && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1 min-w-0">
                  <Label className="text-xs">{t("inventory.outage_field_title")}</Label>
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} className="h-8 text-xs" required />
                </div>
                <div className="space-y-1 min-w-0">
                  <Label className="text-xs">{t("inventory.outage_field_severity")}</Label>
                  <Select value={severity} onValueChange={setSeverity}>
                    <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CRITICAL" className="text-xs font-mono">CRITICAL</SelectItem>
                      <SelectItem value="MAJOR" className="text-xs font-mono">MAJOR</SelectItem>
                      <SelectItem value="MINOR" className="text-xs font-mono">MINOR</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{t("inventory.outage_field_desc")}</Label>
                <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="text-xs" />
              </div>
              <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                <Checkbox checked={autoCreateTicket} onCheckedChange={(v) => setAutoCreateTicket(Boolean(v))} />
                <span>{t("inventory.outage_field_auto_ticket")}</span>
              </label>
            </>
          )}

          <DialogFooter className="gap-2 pt-2 border-t border-border/60">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">
              {t("common.close")}
            </Button>
            {mode === "declare" && (
              <Button type="submit" size="sm" variant="destructive" disabled={isSubmitting || !assetId || !title.trim()} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
                {t("inventory.outage_btn_declare")}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ResolveOutageDialog({
  outage,
  onClose,
  isSubmitting,
  onConfirm,
}: {
  outage: OutageRecord | null;
  onClose: () => void;
  isSubmitting: boolean;
  onConfirm: (id: string, rca: string) => void;
}) {
  const { t } = useTranslation();
  const [rca, setRca] = React.useState("");

  React.useEffect(() => {
    if (outage) setRca(outage.rootCauseSummary || "");
  }, [outage]);

  return (
    <Dialog open={Boolean(outage)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">{t("inventory.outage_resolve_title")}</DialogTitle>
          <DialogDescription className="text-xs">
            {t("inventory.outage_resolve_desc", { title: outage?.title || "" })}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label className="text-xs">{t("inventory.outage_field_rca")}</Label>
          <Textarea value={rca} onChange={(e) => setRca(e.target.value)} rows={3} className="text-xs" />
        </div>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
          <Button type="button" size="sm" disabled={isSubmitting} onClick={() => outage && onConfirm(outage.id, rca)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
            {t("inventory.outage_btn_resolve")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ConfirmWaBlastDialog({
  outage,
  onClose,
  isSubmitting,
  onConfirm,
}: {
  outage: OutageRecord | null;
  onClose: () => void;
  isSubmitting: boolean;
  onConfirm: (id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(outage)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <Send className="size-4 text-muted-foreground" />
            {t("inventory.outage_wa_confirm_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("inventory.outage_wa_confirm_desc", {
              count: outage?.affectedCustomersCount ?? 0,
              asset: outage?.rootAssetCode || "",
            })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
          <Button type="button" size="sm" disabled={isSubmitting} onClick={() => outage && onConfirm(outage.id)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
            {t("inventory.outage_btn_wa_blast")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MaintenanceFormModal({
  open,
  onOpenChange,
  projectId,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  projectId: string;
  isSubmitting: boolean;
  onSubmit: (payload: {
    projectId: string;
    targetAssetType: string;
    targetAssetId?: string;
    targetAssetCode: string;
    title: string;
    description: string;
    scheduledStart: string;
    scheduledEnd: string;
    notifySubscribers: boolean;
  }) => void;
}) {
  const { t } = useTranslation();
  const [assetType, setAssetType] = React.useState("OLT");
  const [assetId, setAssetId] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [startDate, setStartDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = React.useState("01:00");
  const [endDate, setEndDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [endTime, setEndTime] = React.useState("04:00");
  const [notifySubscribers, setNotifySubscribers] = React.useState(true);

  const { data: candidates = [] } = useQuery<OutageAssetOption[]>({
    queryKey: ["maint-asset-candidates", projectId, assetType],
    enabled: open && Boolean(projectId),
    queryFn: () =>
      apiClient<OutageAssetOption[]>(
        `/api/v1/network/outages/assets?projectId=${encodeURIComponent(projectId)}&assetType=${encodeURIComponent(assetType)}`
      ),
    staleTime: 15 * 1000,
  });

  React.useEffect(() => {
    if (!open) return;
    if (candidates.length > 0 && !candidates.some((c) => c.id === assetId)) {
      setAssetId(candidates[0].id);
    }
  }, [open, candidates, assetId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !startDate || !endDate) return;
    const chosen = candidates.find((c) => c.id === assetId);
    onSubmit({
      projectId,
      targetAssetType: assetType,
      targetAssetId: chosen?.id,
      targetAssetCode: chosen?.code || assetType,
      title: title.trim(),
      description: description.trim(),
      scheduledStart: `${startDate}T${startTime}:00`,
      scheduledEnd: `${endDate}T${endTime}:00`,
      notifySubscribers,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{t("inventory.outage_btn_schedule_maint")}</DialogTitle>
            <DialogDescription className="text-xs">{t("inventory.outage_kpi_maint_sub")}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.outage_field_asset_type")}</Label>
              <Select value={assetType} onValueChange={(v) => { setAssetType(v); setAssetId(""); }}>
                <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ASSET_TYPES.map((tp) => <SelectItem key={tp} value={tp} className="text-xs font-mono">{tp}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.outage_field_asset")}</Label>
              <Select value={assetId} onValueChange={setAssetId}>
                <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue className="truncate" placeholder="—" /></SelectTrigger>
                <SelectContent>
                  {candidates.map((c) => <SelectItem key={c.id} value={c.id} className="text-xs font-mono">{c.code}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.outage_field_title")}</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} className="h-8 text-xs" required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.maint_field_start_date")}</Label>
              <DatePicker value={startDate} onChange={setStartDate} />
            </div>
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.maint_field_start_time")}</Label>
              <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="h-8 text-xs font-mono" required />
            </div>
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.maint_field_end_date")}</Label>
              <DatePicker value={endDate} onChange={setEndDate} />
            </div>
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.maint_field_end_time")}</Label>
              <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="h-8 text-xs font-mono" required />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.outage_field_desc")}</Label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="text-xs" />
          </div>
          <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
            <Checkbox checked={notifySubscribers} onCheckedChange={(v) => setNotifySubscribers(Boolean(v))} />
            <span>{t("inventory.outage_btn_wa_blast")}</span>
          </label>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="submit" size="sm" disabled={isSubmitting || !title.trim()} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteMaintenanceDialog({
  item,
  onClose,
  isSubmitting,
  onConfirm,
}: {
  item: PlannedMaintenanceRecord | null;
  onClose: () => void;
  isSubmitting: boolean;
  onConfirm: (id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(item)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="size-4 text-destructive" />
            {t("inventory.maint_delete_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("inventory.maint_delete_desc", { title: item?.title || "" })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
          <Button type="button" size="sm" variant="destructive" disabled={isSubmitting} onClick={() => item && onConfirm(item.id)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
            {t("common.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
