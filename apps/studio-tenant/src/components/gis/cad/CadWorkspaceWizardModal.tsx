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
  Badge,
  DatePicker,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Compass, Loader2, Rocket } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import type {
  CadBasemapEnum,
  CadDesignStage,
  CadOpticalBudgetClass,
  CadWorkspaceRecord,
} from "./cad-types";

const STAGES: CadDesignStage[] = ["HLD", "LLD", "AS_BUILT", "EXPANSION"];
const BASEMAPS: CadBasemapEnum[] = ["SATELLITE_HYBRID", "SATELLITE", "DARK", "LIGHT"];
const BUDGETS: CadOpticalBudgetClass[] = ["CLASS_B_PLUS", "CLASS_C_PLUS"];

interface PopOption {
  id: string;
  code: string;
  name: string;
}

interface OltOption {
  id: string;
  code: string;
  name: string;
}

export function CadWorkspaceWizardModal({
  open,
  onOpenChange,
  projectId,
  editing,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  editing: CadWorkspaceRecord | null;
  isSubmitting: boolean;
  onSubmit: (payload: Record<string, unknown>, launchAfterCreate: boolean) => void;
}) {
  const { t } = useTranslation();
  const [step, setStep] = React.useState<1 | 2 | 3>(1);

  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [designStage, setDesignStage] = React.useState<CadDesignStage>("HLD");
  const [surveyorName, setSurveyorName] = React.useState("");
  const [surveyDate, setSurveyDate] = React.useState("");
  const [surveyNotes, setSurveyNotes] = React.useState("");

  const [targetPopId, setTargetPopId] = React.useState<string>("NONE");
  const [targetOltId, setTargetOltId] = React.useState<string>("NONE");
  const [defaultBasemap, setDefaultBasemap] = React.useState<CadBasemapEnum>("SATELLITE_HYBRID");
  const [odpRadius, setOdpRadius] = React.useState("150");
  const [budgetClass, setBudgetClass] = React.useState<CadOpticalBudgetClass>("CLASS_B_PLUS");
  const [poleSpacing, setPoleSpacing] = React.useState("40");

  const { data: popsRaw } = useQuery<PopOption[] | { content?: PopOption[] }>({
    queryKey: ["cad-wizard-pops", projectId],
    queryFn: () => apiClient<PopOption[] | { content?: PopOption[] }>(`/api/v1/network/pops?projectId=${encodeURIComponent(projectId)}`).catch(() => []),
    enabled: open && Boolean(projectId),
    staleTime: 30 * 1000,
  });

  const { data: oltsRaw } = useQuery<OltOption[] | { content?: OltOption[] }>({
    queryKey: ["cad-wizard-olts", projectId],
    queryFn: () => apiClient<OltOption[] | { content?: OltOption[] }>(`/api/v1/network/olts?projectId=${encodeURIComponent(projectId)}`).catch(() => []),
    enabled: open && Boolean(projectId),
    staleTime: 30 * 1000,
  });

  const pops: PopOption[] = Array.isArray(popsRaw) ? popsRaw : popsRaw?.content || [];
  const olts: OltOption[] = Array.isArray(oltsRaw) ? oltsRaw : oltsRaw?.content || [];

  React.useEffect(() => {
    if (!open) return;
    setStep(1);
    if (editing) {
      setCode(editing.code);
      setName(editing.name);
      setDesignStage(editing.designStage);
      setSurveyorName(editing.surveyorName || "");
      setSurveyDate(editing.surveyDate || "");
      setSurveyNotes(editing.surveyNotes || "");
      setTargetPopId(editing.targetPopId || "NONE");
      setTargetOltId(editing.targetOltId || "NONE");
      setDefaultBasemap(editing.defaultBasemap || "SATELLITE_HYBRID");
      setOdpRadius(String(editing.odpCoverageRadiusM || 150));
      setBudgetClass(editing.opticalBudgetClass || "CLASS_B_PLUS");
      setPoleSpacing(String(editing.defaultPoleSpacingM || 40));
    } else {
      const year = new Date().getFullYear();
      const suffix = String(Date.now()).slice(-3);
      setCode(`DES-${year}-${suffix}`);
      setName("");
      setDesignStage("HLD");
      setSurveyorName("");
      setSurveyDate(new Date().toISOString().slice(0, 10));
      setSurveyNotes("");
      setTargetPopId("NONE");
      setTargetOltId("NONE");
      setDefaultBasemap("SATELLITE_HYBRID");
      setOdpRadius("150");
      setBudgetClass("CLASS_B_PLUS");
      setPoleSpacing("40");
    }
  }, [open, editing]);

  const buildPayload = () => ({
    projectId,
    code: code.trim().toUpperCase(),
    name: name.trim(),
    designStage,
    surveyorName: surveyorName.trim() || null,
    surveyDate: surveyDate || null,
    surveyNotes: surveyNotes.trim() || null,
    targetPopId: targetPopId !== "NONE" ? targetPopId : null,
    targetOltId: targetOltId !== "NONE" ? targetOltId : null,
    defaultBasemap,
    odpCoverageRadiusM: Number.parseInt(odpRadius, 10) || 150,
    opticalBudgetClass: budgetClass,
    defaultPoleSpacingM: Number.parseInt(poleSpacing, 10) || 40,
  });

  const handleNext = () => {
    if (step === 1 && (!code.trim() || !name.trim())) {
      toast.error(t("gis.cad_ws_err_required"));
      return;
    }
    setStep((s) => (s < 3 ? ((s + 1) as 1 | 2 | 3) : s));
  };

  const handleFinalSubmit = (launch: boolean) => {
    if (!code.trim() || !name.trim()) {
      toast.error(t("gis.cad_ws_err_required"));
      setStep(1);
      return;
    }
    onSubmit(buildPayload(), launch);
  };

  const selectedPop = pops.find((p) => p.id === targetPopId);
  const selectedOlt = olts.find((o) => o.id === targetOltId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl border-border bg-card max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <Compass className="size-4 text-muted-foreground" />
            {editing ? t("gis.cad_ws_wiz_edit_title") : t("gis.cad_ws_wiz_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">{t("gis.cad_ws_wiz_subtitle")}</DialogDescription>
        </DialogHeader>

        {/* 3-Step Indicator */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          {([1, 2, 3] as const).map((s) => {
            const label = s === 1 ? t("gis.cad_ws_wiz_step1") : s === 2 ? t("gis.cad_ws_wiz_step2") : t("gis.cad_ws_wiz_step3");
            const active = step === s;
            const done = step > s;
            return (
              <button
                key={s}
                type="button"
                onClick={() => (s < step ? setStep(s) : undefined)}
                className={`rounded-md border px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors ${
                  active
                    ? "border-foreground/40 bg-muted text-foreground"
                    : done
                      ? "border-border bg-muted/30 text-foreground"
                      : "border-border/60 bg-background text-muted-foreground"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Step 1: Survey & Identity */}
        {step === 1 && (
          <div className="space-y-3 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1 min-w-0">
                <Label className="text-xs">{t("gis.cad_ws_field_code")} <span className="text-destructive">*</span></Label>
                <Input value={code} onChange={(e) => setCode(e.target.value)} disabled={Boolean(editing)} placeholder="e.g. DES-2026-DGO01" className="h-8 text-xs font-mono" />
              </div>
              <div className="space-y-1 min-w-0">
                <Label className="text-xs">{t("gis.cad_ws_field_stage")}</Label>
                <Select value={designStage} onValueChange={(v) => setDesignStage(v as CadDesignStage)}>
                  <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {STAGES.map((st) => <SelectItem key={st} value={st} className="text-xs font-mono">{st}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("gis.cad_ws_field_name")} <span className="text-destructive">*</span></Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. HLD Cluster Dago Utara Phase 1" className="h-8 text-xs" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1 min-w-0">
                <Label className="text-xs">{t("gis.cad_ws_field_surveyor")}</Label>
                <Input value={surveyorName} onChange={(e) => setSurveyorName(e.target.value)} placeholder="e.g. Tim Survey Lapangan A" className="h-8 text-xs" />
              </div>
              <div className="space-y-1 min-w-0">
                <Label className="text-xs">{t("gis.cad_ws_field_survey_date")}</Label>
                <DatePicker value={surveyDate} onChange={setSurveyDate} />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("gis.cad_ws_field_survey_notes")}</Label>
              <Textarea value={surveyNotes} onChange={(e) => setSurveyNotes(e.target.value)} rows={3} placeholder="Ref. berita acara survei, target 120 homepass, izin tiang RT 03–05..." className="text-xs" />
            </div>
          </div>
        )}

        {/* Step 2: Network Hierarchy & Engineering Standards */}
        {step === 2 && (
          <div className="space-y-3 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1 min-w-0">
                <Label className="text-xs">{t("gis.cad_ws_field_pop")}</Label>
                <Select value={targetPopId} onValueChange={setTargetPopId}>
                  <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE" className="text-xs">—</SelectItem>
                    {pops.map((p) => <SelectItem key={p.id} value={p.id} className="text-xs font-mono">{p.code} — {p.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 min-w-0">
                <Label className="text-xs">{t("gis.cad_ws_field_olt")}</Label>
                <Select value={targetOltId} onValueChange={setTargetOltId}>
                  <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE" className="text-xs">—</SelectItem>
                    {olts.map((o) => <SelectItem key={o.id} value={o.id} className="text-xs font-mono">{o.code} — {o.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1 min-w-0">
                <Label className="text-xs">{t("gis.cad_ws_field_basemap")}</Label>
                <Select value={defaultBasemap} onValueChange={(v) => setDefaultBasemap(v as CadBasemapEnum)}>
                  <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {BASEMAPS.map((b) => <SelectItem key={b} value={b} className="text-xs font-mono">{b}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1 min-w-0">
                <Label className="text-xs">{t("gis.cad_ws_field_budget")}</Label>
                <Select value={budgetClass} onValueChange={(v) => setBudgetClass(v as CadOpticalBudgetClass)}>
                  <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {BUDGETS.map((b) => <SelectItem key={b} value={b} className="text-xs font-mono">{b === "CLASS_B_PLUS" ? "ITU-T Class B+ (28 dB)" : "ITU-T Class C+ (32 dB)"}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1 min-w-0">
                <Label className="text-xs">{t("gis.cad_ws_field_odp_radius")}</Label>
                <Input type="number" min={50} max={500} step={25} value={odpRadius} onChange={(e) => setOdpRadius(e.target.value)} className="h-8 text-xs font-mono" />
              </div>
              <div className="space-y-1 min-w-0">
                <Label className="text-xs">{t("gis.cad_ws_field_pole_spacing")}</Label>
                <Input type="number" min={20} max={100} step={5} value={poleSpacing} onChange={(e) => setPoleSpacing(e.target.value)} className="h-8 text-xs font-mono" />
              </div>
            </div>
          </div>
        )}

        {/* Step 3: Review & Launch */}
        {step === 3 && (
          <div className="space-y-3 pt-1">
            <div className="rounded-lg border border-border bg-muted/20 p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono font-semibold text-foreground">{code.trim().toUpperCase()}</span>
                <Badge variant="outline" className="text-[10px] font-medium font-mono">{designStage}</Badge>
              </div>
              <div className="text-sm font-medium text-foreground">{name}</div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/60 text-[11px] font-mono text-muted-foreground">
                <div>Surveyor: {surveyorName || "—"}</div>
                <div>Survey Date: {surveyDate || "—"}</div>
                <div>POP: {selectedPop ? selectedPop.code : "—"}</div>
                <div>OLT: {selectedOlt ? selectedOlt.code : "—"}</div>
                <div>Basemap: {defaultBasemap}</div>
                <div>ODP Ring: {odpRadius}m · Pole: {poleSpacing}m</div>
                <div className="col-span-2">Optical Budget: {budgetClass === "CLASS_B_PLUS" ? "ITU-T G.984 Class B+ (28 dB)" : "ITU-T G.984 Class C+ (32 dB)"}</div>
              </div>
              {surveyNotes && (
                <div className="pt-2 border-t border-border/60 text-[11px] text-muted-foreground whitespace-pre-wrap">{surveyNotes}</div>
              )}
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 pt-2 flex-wrap">
          {step > 1 ? (
            <Button type="button" size="sm" variant="outline" onClick={() => setStep((s) => ((s - 1) as 1 | 2 | 3))} className="h-7 px-2.5 text-xs font-medium gap-1">
              <ArrowLeft className="size-3.5" />
              {t("gis.cad_ws_btn_prev")}
            </Button>
          ) : (
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
          )}
          {step < 3 ? (
            <Button type="button" size="sm" onClick={handleNext} className="h-7 px-2.5 text-xs font-medium gap-1">
              {t("gis.cad_ws_btn_next")}
              <ArrowRight className="size-3.5" />
            </Button>
          ) : editing ? (
            <Button type="button" size="sm" disabled={isSubmitting} onClick={() => handleFinalSubmit(false)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
              {t("common.save")}
            </Button>
          ) : (
            <>
              <Button type="button" size="sm" variant="outline" disabled={isSubmitting} onClick={() => handleFinalSubmit(false)} className="h-7 px-2.5 text-xs font-medium">
                {t("gis.cad_ws_btn_save_draft")}
              </Button>
              <Button type="button" size="sm" disabled={isSubmitting} onClick={() => handleFinalSubmit(true)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                {isSubmitting ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
                {t("gis.cad_ws_btn_create_launch")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteCadWorkspaceDialog({
  workspace,
  onClose,
  isSubmitting,
  onConfirm,
}: {
  workspace: CadWorkspaceRecord | null;
  onClose: () => void;
  isSubmitting: boolean;
  onConfirm: (id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(workspace)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="size-4 text-destructive" />
            {t("gis.cad_ws_delete_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("gis.cad_ws_delete_desc", { code: workspace?.code || "", name: workspace?.name || "" })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
          <Button type="button" size="sm" variant="destructive" disabled={isSubmitting} onClick={() => workspace && onConfirm(workspace.id)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
            {t("common.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
