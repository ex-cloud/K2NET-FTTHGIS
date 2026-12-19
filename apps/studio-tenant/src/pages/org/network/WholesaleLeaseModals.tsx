import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Cable, Loader2, Lock, Unlock } from "lucide-react";
import {
  Button,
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
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import {
  getTia598ColorHex,
  type Tia598CoreCell,
  type UpsertWholesaleLeaseInput,
  type WholesaleCableSummary,
  type WholesaleLease,
  type WholesaleLeaseStatus,
  type WholesaleLeaseType,
} from "./wholesale-types";

export function WholesaleLeaseFormModal({
  open,
  onOpenChange,
  editing,
  isSaving,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: WholesaleLease | null;
  isSaving: boolean;
  onSubmit: (payload: UpsertWholesaleLeaseInput) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [contractNumber, setContractNumber] = React.useState("");
  const [lesseeCompanyName, setLesseeCompanyName] = React.useState("");
  const [lesseeContactName, setLesseeContactName] = React.useState("");
  const [lesseeContactEmail, setLesseeContactEmail] = React.useState("");
  const [lesseeContactPhone, setLesseeContactPhone] = React.useState("");
  const [leaseType, setLeaseType] = React.useState<WholesaleLeaseType>("DARK_FIBER");
  const [ductSpaceMeters, setDuctSpaceMeters] = React.useState("");
  const [aEndLabel, setAEndLabel] = React.useState("");
  const [zEndLabel, setZEndLabel] = React.useState("");
  const [slaAvailabilityPct, setSlaAvailabilityPct] = React.useState("99.90");
  const [monthlyRecurringIdr, setMonthlyRecurringIdr] = React.useState("15000000");
  const [otcIdr, setOtcIdr] = React.useState("5000000");
  const [startDate, setStartDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = React.useState("");
  const [status, setStatus] = React.useState<WholesaleLeaseStatus>("ACTIVE");
  const [notes, setNotes] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    if (editing) {
      setContractNumber(editing.contractNumber || "");
      setLesseeCompanyName(editing.lesseeCompanyName || "");
      setLesseeContactName(editing.lesseeContactName || "");
      setLesseeContactEmail(editing.lesseeContactEmail || "");
      setLesseeContactPhone(editing.lesseeContactPhone || "");
      setLeaseType(editing.leaseType || "DARK_FIBER");
      setDuctSpaceMeters(editing.ductSpaceMeters != null ? String(editing.ductSpaceMeters) : "");
      setAEndLabel(editing.aEndLabel || "");
      setZEndLabel(editing.zEndLabel || "");
      setSlaAvailabilityPct(String(editing.slaAvailabilityPct ?? 99.9));
      setMonthlyRecurringIdr(String(editing.monthlyRecurringIdr ?? 0));
      setOtcIdr(String(editing.otcIdr ?? 0));
      setStartDate(editing.startDate || new Date().toISOString().slice(0, 10));
      setEndDate(editing.endDate || "");
      setStatus(editing.status || "ACTIVE");
      setNotes(editing.notes || "");
    } else {
      const codeSuffix = String(Math.floor(100 + Math.random() * 900));
      setContractNumber(`DF-${new Date().getFullYear()}-${codeSuffix}`);
      setLesseeCompanyName("");
      setLesseeContactName("");
      setLesseeContactEmail("");
      setLesseeContactPhone("");
      setLeaseType("DARK_FIBER");
      setDuctSpaceMeters("");
      setAEndLabel("");
      setZEndLabel("");
      setSlaAvailabilityPct("99.90");
      setMonthlyRecurringIdr("15000000");
      setOtcIdr("5000000");
      setStartDate(new Date().toISOString().slice(0, 10));
      setEndDate("");
      setStatus("ACTIVE");
      setNotes("");
    }
  }, [editing, open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({
      contractNumber: contractNumber.trim(),
      lesseeCompanyName: lesseeCompanyName.trim(),
      lesseeContactName: lesseeContactName.trim() || undefined,
      lesseeContactEmail: lesseeContactEmail.trim() || undefined,
      lesseeContactPhone: lesseeContactPhone.trim() || undefined,
      leaseType,
      ductSpaceMeters: ductSpaceMeters ? Number(ductSpaceMeters) : null,
      aEndLabel: aEndLabel.trim() || undefined,
      zEndLabel: zEndLabel.trim() || undefined,
      slaAvailabilityPct: Number(slaAvailabilityPct) || 99.9,
      monthlyRecurringIdr: Number(monthlyRecurringIdr) || 0,
      otcIdr: Number(otcIdr) || 0,
      startDate,
      endDate: endDate || null,
      status,
      notes: notes.trim() || undefined,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl border-border/80 bg-card max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">
            {editing ? t("gis.wholesale_modal_edit_title") : t("gis.wholesale_modal_create_title")}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {t("gis.wholesale_modal_desc")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-medium">{t("gis.wholesale_field_contract")}</Label>
              <Input
                required
                value={contractNumber}
                onChange={(e) => setContractNumber(e.target.value)}
                placeholder={t("gis.wholesale_field_contract_placeholder")}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">{t("gis.wholesale_field_lessee")}</Label>
              <Input
                required
                value={lesseeCompanyName}
                onChange={(e) => setLesseeCompanyName(e.target.value)}
                placeholder={t("gis.wholesale_field_lessee_placeholder")}
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-medium">{t("gis.wholesale_field_lease_type")}</Label>
              <Select value={leaseType} onValueChange={(v) => setLeaseType(v as WholesaleLeaseType)}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="DARK_FIBER">{t("gis.wholesale_type_dark_fiber")}</SelectItem>
                  <SelectItem value="SUB_DUCT">{t("gis.wholesale_type_sub_duct")}</SelectItem>
                  <SelectItem value="BACKHAUL_LAMBDA">{t("gis.wholesale_type_backhaul_lambda")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">{t("gis.wholesale_field_status")}</Label>
              <Select value={status} onValueChange={(v) => setStatus(v as WholesaleLeaseStatus)}>
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE">{t("gis.wholesale_status_active")}</SelectItem>
                  <SelectItem value="DRAFT">{t("gis.wholesale_status_draft")}</SelectItem>
                  <SelectItem value="SUSPENDED">{t("gis.wholesale_status_suspended")}</SelectItem>
                  <SelectItem value="TERMINATED">{t("gis.wholesale_status_terminated")}</SelectItem>
                  <SelectItem value="EXPIRED">{t("gis.wholesale_status_expired")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">{t("gis.wholesale_field_sla")}</Label>
              <Input
                type="number"
                step="0.01"
                min="90"
                max="100"
                value={slaAvailabilityPct}
                onChange={(e) => setSlaAvailabilityPct(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-medium">{t("gis.wholesale_field_a_end")}</Label>
              <Input value={aEndLabel} onChange={(e) => setAEndLabel(e.target.value)} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">{t("gis.wholesale_field_z_end")}</Label>
              <Input value={zEndLabel} onChange={(e) => setZEndLabel(e.target.value)} className="h-8 text-xs" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-medium">{t("gis.wholesale_field_mrr")}</Label>
              <Input
                type="number"
                min="0"
                value={monthlyRecurringIdr}
                onChange={(e) => setMonthlyRecurringIdr(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">{t("gis.wholesale_field_otc")}</Label>
              <Input
                type="number"
                min="0"
                value={otcIdr}
                onChange={(e) => setOtcIdr(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
            {leaseType === "SUB_DUCT" ? (
              <div className="space-y-1">
                <Label className="text-xs font-medium">{t("gis.wholesale_field_duct_meters")}</Label>
                <Input
                  type="number"
                  min="0"
                  value={ductSpaceMeters}
                  onChange={(e) => setDuctSpaceMeters(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
            ) : (
              <div className="space-y-1">
                <Label className="text-xs font-medium">{t("gis.wholesale_field_contact_name")}</Label>
                <Input
                  value={lesseeContactName}
                  onChange={(e) => setLesseeContactName(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-medium">{t("gis.wholesale_field_contact_email")}</Label>
              <Input
                type="email"
                value={lesseeContactEmail}
                onChange={(e) => setLesseeContactEmail(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">{t("gis.wholesale_field_contact_phone")}</Label>
              <Input
                value={lesseeContactPhone}
                onChange={(e) => setLesseeContactPhone(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs font-medium">{t("gis.wholesale_field_start_date")}</Label>
              <Input
                required
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium">{t("gis.wholesale_field_end_date")}</Label>
              <Input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-medium">{t("gis.wholesale_field_notes")}</Label>
            <Textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="text-xs"
            />
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
              {t("gis.wholesale_btn_cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSaving || !contractNumber.trim() || !lesseeCompanyName.trim()}
              className="gap-1.5"
            >
              {isSaving && <Loader2 className="size-3.5 animate-spin" />}
              {isSaving ? t("gis.wholesale_btn_saving") : t("gis.wholesale_btn_save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function WholesaleCoreAllocatorModal({
  lease,
  cables,
  isBusy,
  onClose,
  onAllocate,
  onRelease,
}: {
  lease: WholesaleLease | null;
  cables: WholesaleCableSummary[];
  isBusy: boolean;
  onClose: () => void;
  onAllocate: (leaseId: string, cableId: string, coreNumbers: number[]) => Promise<void>;
  onRelease: (leaseId: string, allocationId: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [selectedCableId, setSelectedCableId] = React.useState("");
  const [selectedCores, setSelectedCores] = React.useState<number[]>([]);

  React.useEffect(() => {
    if (!lease) {
      setSelectedCores([]);
      return;
    }
    if (!selectedCableId && cables.length > 0) {
      setSelectedCableId(cables[0].id);
    }
    setSelectedCores([]);
  }, [cables, lease, selectedCableId]);

  const { data: coreCells = [], isLoading: loadingCores } = useQuery<Tia598CoreCell[]>({
    queryKey: ["wholesale-cable-cores", selectedCableId],
    queryFn: () =>
      apiClient<Tia598CoreCell[]>(
        `/api/v1/commercial/wholesale-leases/cables/${encodeURIComponent(selectedCableId)}/cores`
      ),
    enabled: Boolean(lease && selectedCableId),
  });

  const toggleCore = (num: number) => {
    setSelectedCores((prev) =>
      prev.includes(num) ? prev.filter((item) => item !== num) : [...prev, num].sort((a, b) => a - b)
    );
  };

  const handleLock = async () => {
    if (!lease || !selectedCableId || selectedCores.length === 0) return;
    await onAllocate(lease.id, selectedCableId, selectedCores);
    setSelectedCores([]);
  };

  const lockedList = lease?.allocatedCores || [];

  return (
    <Dialog open={Boolean(lease)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl border-border/80 bg-card max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-2">
            <Cable className="size-4 text-primary" />
            {t("gis.wholesale_alloc_title", { contract: lease?.contractNumber || "" })}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {t("gis.wholesale_alloc_desc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-md border border-border/50 bg-muted/20 p-3 space-y-2">
            <div className="text-xs font-medium text-foreground">
              {t("gis.wholesale_alloc_active_heading", { count: lockedList.length })}
            </div>
            {lockedList.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("gis.wholesale_alloc_none")}</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {lockedList.map((alloc) => (
                  <div
                    key={alloc.id}
                    className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2 py-1 text-[11px] font-mono text-foreground"
                  >
                    <span>
                      {alloc.cableCode} #{alloc.coreNumber} ({alloc.coreColor})
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={isBusy}
                      onClick={() => lease && onRelease(lease.id, alloc.id)}
                      className="h-5 px-1.5 text-[10px] text-destructive hover:text-destructive"
                    >
                      <Unlock className="size-3 mr-0.5" />
                      {t("gis.wholesale_alloc_btn_release")}
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-medium">{t("gis.wholesale_alloc_select_cable")}</Label>
            <Select
              value={selectedCableId}
              onValueChange={(val) => {
                setSelectedCableId(val);
                setSelectedCores([]);
              }}
            >
              <SelectTrigger className="h-8 text-xs font-mono">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {cables.map((c) => (
                  <SelectItem key={c.id} value={c.id} className="font-mono text-xs">
                    {c.code} · {c.fiberCount}c · {c.availableCores}/{c.totalCores} avail · {Math.round(c.lengthMeters)}m
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {loadingCores ? (
            <div className="py-8 flex items-center justify-center">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
              {coreCells.map((cell) => {
                const isAvail = cell.status === "AVAILABLE";
                const isPicked = selectedCores.includes(cell.coreNumber);
                return (
                  <button
                    key={cell.fiberCoreId}
                    type="button"
                    disabled={!isAvail || isBusy}
                    onClick={() => isAvail && toggleCore(cell.coreNumber)}
                    title={
                      cell.contractNumber
                        ? `${cell.contractNumber} — ${cell.lesseeCompanyName || ""}`
                        : `Core #${cell.coreNumber} (${cell.coreColor}) — ${cell.status}`
                    }
                    className={`rounded-md border px-2 py-1.5 text-left text-[11px] font-mono transition-colors ${
                      isPicked
                        ? "border-primary bg-primary text-primary-foreground"
                        : isAvail
                        ? "border-border/70 bg-background hover:border-primary/60 cursor-pointer"
                        : cell.status === "LEASED"
                        ? "border-primary/30 bg-primary/10 text-muted-foreground opacity-80 cursor-not-allowed"
                        : "border-border/40 bg-muted/40 text-muted-foreground opacity-60 cursor-not-allowed"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1 font-medium">
                        <span
                          className="size-2 rounded-full border border-border/70 shrink-0"
                          style={{ backgroundColor: getTia598ColorHex(cell.coreColor) }}
                          aria-hidden="true"
                        />
                        #{cell.coreNumber}
                      </span>
                      <span className="text-[9px] truncate">{cell.coreColor}</span>
                    </div>
                    <div className="text-[9px] truncate opacity-80">
                      {cell.contractNumber || cell.status}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose}>
            {t("gis.wholesale_btn_cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={isBusy || selectedCores.length === 0}
            onClick={handleLock}
            className="gap-1.5"
          >
            {isBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Lock className="size-3.5" />}
            {t("gis.wholesale_alloc_btn_lock", { count: selectedCores.length })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function WholesaleDeleteLeaseDialog({
  target,
  isBusy,
  onClose,
  onConfirm,
}: {
  target: WholesaleLease | null;
  isBusy: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md border-border/80 bg-card">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">{t("gis.wholesale_delete_title")}</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {t("gis.wholesale_delete_desc", {
              contract: target?.contractNumber || "",
              lessee: target?.lesseeCompanyName || "",
              count: target?.allocatedCoreCount ?? 0,
            })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} disabled={isBusy}>
            {t("gis.wholesale_btn_cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={isBusy}
            onClick={onConfirm}
            className="gap-1.5"
          >
            {isBusy && <Loader2 className="size-3.5 animate-spin" />}
            {t("gis.wholesale_delete_confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
