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
import { AlertTriangle, ExternalLink, Loader2, Radio } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import type { OutageAssetOption, OutageRecord, PlannedMaintenanceRecord } from "./OutageModals";

const ASSET_TYPES = ["POP", "OLT", "PON_PORT", "ODC", "ODP"] as const;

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

export function OutageDetailModal({
  outage,
  onClose,
  onOpenTickets,
}: {
  outage: OutageRecord | null;
  onClose: () => void;
  onOpenTickets: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(outage)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg border-border bg-card max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <Radio className="size-4 text-muted-foreground" />
            {outage?.title || t("inventory.outage_detail_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("inventory.outage_detail_desc")}
          </DialogDescription>
        </DialogHeader>
        {outage && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={outage.severity === "CRITICAL" ? "destructive" : "secondary"} className="text-[10px] font-medium">
                {outage.severity}
              </Badge>
              <Badge variant={outage.status === "RESOLVED" ? "outline" : "destructive"} className="text-[10px] font-medium">
                {outage.status}
              </Badge>
              <Badge variant="outline" className="text-[10px] font-mono">
                {outage.rootAssetType} · {outage.rootAssetCode}
              </Badge>
              <Badge variant="outline" className="text-[10px] font-mono">
                WA: {outage.waBroadcastStatus}
              </Badge>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-md border border-border/70 bg-muted/20 p-2.5 font-mono text-[11px]">
              <div>
                <div className="text-muted-foreground">{t("inventory.outage_detail_started")}</div>
                <div className="text-foreground">{new Date(outage.startedAt).toLocaleString()}</div>
              </div>
              <div>
                <div className="text-muted-foreground">{t("inventory.outage_detail_resolved")}</div>
                <div className="text-foreground">{outage.resolvedAt ? new Date(outage.resolvedAt).toLocaleString() : "—"}</div>
              </div>
              <div>
                <div className="text-muted-foreground">{t("inventory.outage_detail_duration")}</div>
                <div className="text-foreground">{outage.durationMinutes} min</div>
              </div>
              <div>
                <div className="text-muted-foreground">{t("inventory.outage_col_impact")}</div>
                <div className="text-foreground">
                  {outage.affectedCustomersCount} ({outage.affectedCorporateCount} Corp)
                </div>
              </div>
              {outage.waBroadcastAt && (
                <div className="col-span-2 pt-1 border-t border-border/50">
                  <div className="text-muted-foreground">{t("inventory.outage_detail_wa_last")}</div>
                  <div className="text-foreground">{new Date(outage.waBroadcastAt).toLocaleString()}</div>
                </div>
              )}
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">{t("inventory.outage_field_desc")}</div>
              <div className="rounded-md border border-border/70 bg-muted/10 p-2.5 text-xs text-foreground whitespace-pre-wrap">
                {outage.description?.trim() ? outage.description : t("inventory.outage_detail_no_desc")}
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">{t("inventory.outage_field_rca")}</div>
              <div className="rounded-md border border-border/70 bg-muted/10 p-2.5 text-xs text-foreground whitespace-pre-wrap">
                {outage.rootCauseSummary?.trim() ? outage.rootCauseSummary : t("inventory.outage_detail_no_rca")}
              </div>
            </div>
          </div>
        )}
        <DialogFooter className="gap-2 pt-2 border-t border-border/60">
          {outage?.linkedTaskId && (
            <Button type="button" size="sm" variant="outline" onClick={() => { onClose(); onOpenTickets(); }} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              <ExternalLink className="size-3.5" />
              {t("inventory.outage_detail_open_tickets")}
            </Button>
          )}
          <Button type="button" size="sm" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
