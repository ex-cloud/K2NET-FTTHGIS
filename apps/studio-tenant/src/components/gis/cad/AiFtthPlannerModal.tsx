import * as React from "react";
import { Link } from "@tanstack/react-router";
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  Lock,
  Sparkles,
  RotateCcw,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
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
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  formatPlannerIdr,
  getOpticalStatusTone,
  type AiDesignRunDetail,
  type AiScenarioSummary,
  type DesignerContextResponse,
  type RunAiPlanRequest,
} from "./ai-planner-types";

function ScenarioCompareCard({
  scenario,
  isRecommended,
  isSelected,
}: {
  scenario: AiScenarioSummary;
  isRecommended: boolean;
  isSelected: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Card
      className={`p-3.5 space-y-2.5 border ${
        isSelected ? "border-primary/60 bg-primary/5" : "border-border/70 bg-card"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold font-mono text-foreground">
          Splitter {scenario.splitterRatio}
        </span>
        <div className="flex items-center gap-1">
          {isSelected && (
            <Badge variant="outline" className="text-[10px] border-primary/40 text-primary">
              {t("gis.ai_planner_selected_badge")}
            </Badge>
          )}
          {isRecommended && (
            <Badge variant="secondary" className="text-[10px] gap-1">
              <CheckCircle2 className="size-2.5" />
              {t("gis.ai_planner_recommended_badge")}
            </Badge>
          )}
        </div>
      </div>
      <div className="space-y-1.5 text-xs">
        <div className="flex justify-between">
          <span className="text-muted-foreground">{t("gis.ai_planner_row_odps")}</span>
          <span className="font-mono font-medium">{scenario.odpCount} ODP</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">{t("gis.ai_planner_row_poles")}</span>
          <span className="font-mono">{scenario.poleCount} poles</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">{t("gis.ai_planner_row_dist_m")}</span>
          <span className="font-mono">{Math.round(scenario.distributionCableMeters)} m</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">{t("gis.ai_planner_row_drop_m")}</span>
          <span className="font-mono">{Math.round(scenario.dropCableMeters)} m</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">{t("gis.ai_planner_row_max_drop")}</span>
          <span className="font-mono">{Math.round(scenario.maxDropMeters)} m</span>
        </div>
        <div className="flex justify-between items-center">
          <span className="text-muted-foreground">{t("gis.ai_planner_row_rx")}</span>
          <span className="inline-flex items-center gap-1.5 font-mono">
            <span>{scenario.worstOntRxDbm} dBm</span>
            <Badge
              variant="outline"
              className={`text-[10px] ${getOpticalStatusTone(scenario.linkBudgetStatus)}`}
            >
              {scenario.linkBudgetStatus}
            </Badge>
          </span>
        </div>
        <div className="pt-1.5 border-t border-border/60 flex justify-between">
          <span className="text-muted-foreground">{t("gis.ai_planner_row_capex")}</span>
          <span className="font-mono font-semibold text-foreground">
            {formatPlannerIdr(scenario.estimatedCapexIdr)}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">{t("gis.ai_planner_row_cost_hp")}</span>
          <span className="font-mono text-muted-foreground">
            {formatPlannerIdr(scenario.capexPerHomepassIdr)}
          </span>
        </div>
      </div>
    </Card>
  );
}

function AiPlanResultPanel({
  result,
  isOpeningCad,
  onReset,
  onOpenCadDraft,
}: {
  result: AiDesignRunDetail;
  isOpeningCad: boolean;
  onReset: () => void;
  onOpenCadDraft: (runId: string) => void;
}) {
  const { t } = useTranslation();
  const s = result.summary;
  const s8 = result.scenarios?.ratio_1_8;
  const s16 = result.scenarios?.ratio_1_16;

  return (
    <div className="space-y-4">
      {s.recommendationReason && (
        <div className="rounded-md border border-primary/40 bg-primary/5 p-3 flex items-start gap-2.5">
          <Sparkles className="size-4 text-primary shrink-0 mt-0.5" />
          <div className="space-y-0.5 text-xs">
            <div className="font-medium text-foreground">
              {t("gis.ai_planner_recommended_badge")}: Splitter {s.recommendedRatio} · {s.runCode}
            </div>
            <p className="text-muted-foreground">{s.recommendationReason}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <Card className="p-3 border-border/70">
          <div className="text-[11px] text-muted-foreground">{t("gis.ai_planner_metric_hp")}</div>
          <div className="text-base font-semibold font-mono">{s.homepassCount}</div>
        </Card>
        <Card className="p-3 border-border/70">
          <div className="text-[11px] text-muted-foreground">{t("gis.ai_planner_metric_odp_poles")}</div>
          <div className="text-base font-semibold font-mono">
            {s.odpCount} / {s.poleCount}
          </div>
        </Card>
        <Card className="p-3 border-border/70">
          <div className="text-[11px] text-muted-foreground">{t("gis.ai_planner_metric_rx")}</div>
          <div className="flex items-center gap-1.5">
            <span className="text-base font-semibold font-mono">{s.worstOntRxDbm} dBm</span>
            <Badge variant="outline" className={`text-[10px] ${getOpticalStatusTone(s.linkBudgetStatus)}`}>
              {s.linkBudgetStatus}
            </Badge>
          </div>
        </Card>
        <Card className="p-3 border-border/70">
          <div className="text-[11px] text-muted-foreground">{t("gis.ai_planner_metric_capex")}</div>
          <div className="text-sm font-semibold font-mono truncate">
            {formatPlannerIdr(s.estimatedCapexIdr)}
          </div>
        </Card>
      </div>

      {s8 && s16 && (
        <div className="space-y-2">
          <div className="text-xs font-medium text-muted-foreground">
            {t("gis.ai_planner_compare_title")}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <ScenarioCompareCard
              scenario={s8}
              isRecommended={s.recommendedRatio === "1:8"}
              isSelected={s.splitterRatio === 8}
            />
            <ScenarioCompareCard
              scenario={s16}
              isRecommended={s.recommendedRatio === "1:16"}
              isSelected={s.splitterRatio === 16}
            />
          </div>
        </div>
      )}

      <DialogFooter className="gap-2 pt-2">
        <Button type="button" size="sm" variant="outline" onClick={onReset} className="gap-1.5">
          <RotateCcw className="size-3.5" />
          {t("gis.ai_planner_btn_new_sim")}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={isOpeningCad}
          onClick={() => onOpenCadDraft(s.id)}
          className="gap-1.5"
        >
          {isOpeningCad ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <ExternalLink className="size-3.5" />
          )}
          {isOpeningCad ? t("gis.ai_planner_btn_opening_cad") : t("gis.ai_planner_btn_open_cad")}
        </Button>
      </DialogFooter>
    </div>
  );
}

export function AiFtthPlannerModal({
  open,
  onOpenChange,
  context,
  initialResult,
  isRunning,
  isOpeningCad,
  onRun,
  onOpenCadDraft,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context?: DesignerContextResponse;
  initialResult: AiDesignRunDetail | null;
  isRunning: boolean;
  isOpeningCad: boolean;
  onRun: (payload: RunAiPlanRequest) => void;
  onOpenCadDraft: (runId: string) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = React.useState("");
  const [zoneId, setZoneId] = React.useState<string>("ALL");
  const [inputMode, setInputMode] = React.useState<"EXISTING_HOMEPASSES" | "SYNTHETIC_POLYGON_GRID">(
    "EXISTING_HOMEPASSES"
  );
  const [syntheticCount, setSyntheticCount] = React.useState("32");
  const [odcAnchorId, setOdcAnchorId] = React.useState<string>("AUTO");
  const [splitterRatio, setSplitterRatio] = React.useState<"8" | "16">("8");
  const [sparePorts, setSparePorts] = React.useState("2");
  const [maxDropMeters, setMaxDropMeters] = React.useState("150");
  const [poleSpacingMeters, setPoleSpacingMeters] = React.useState("45");
  const [opticalClass, setOpticalClass] = React.useState<"CLASS_B_PLUS" | "CLASS_C_PLUS">("CLASS_B_PLUS");
  const [codePrefix, setCodePrefix] = React.useState("AI");
  const [activeResult, setActiveResult] = React.useState<AiDesignRunDetail | null>(initialResult);

  React.useEffect(() => {
    setActiveResult(initialResult);
  }, [initialResult, open]);

  React.useEffect(() => {
    if (!open || !context) return;
    if (zoneId === "ALL" && context.zones.length > 0 && context.totalLiveHomepasses < 8) {
      setZoneId(context.zones[0].id);
      setInputMode("SYNTHETIC_POLYGON_GRID");
      setCodePrefix(context.zones[0].code.slice(0, 8));
    }
  }, [context, open, zoneId]);

  const handleZoneChange = (val: string) => {
    setZoneId(val);
    const chosen = context?.zones.find((z) => z.id === val);
    if (chosen) {
      setCodePrefix(chosen.code.slice(0, 8));
      if (chosen.liveHomepassCount === 0) {
        setInputMode("SYNTHETIC_POLYGON_GRID");
      }
    } else {
      setInputMode("EXISTING_HOMEPASSES");
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onRun({
      name: name.trim() || undefined,
      zoneId: zoneId === "ALL" ? null : zoneId,
      odcAnchorId: odcAnchorId === "AUTO" ? null : odcAnchorId,
      inputMode,
      syntheticHomepassCount:
        inputMode === "SYNTHETIC_POLYGON_GRID" ? Math.max(4, Math.min(2000, Number(syntheticCount) || 24)) : 0,
      splitterRatio: splitterRatio === "16" ? 16 : 8,
      sparePorts: Math.max(0, Math.min(8, Number(sparePorts) || 2)),
      maxDropMeters: Math.max(30, Math.min(300, Number(maxDropMeters) || 150)),
      poleSpacingMeters: Math.max(25, Math.min(80, Number(poleSpacingMeters) || 45)),
      opticalBudgetClass: opticalClass,
      codePrefix: codePrefix.trim() || "AI",
    });
  };

  const isLocked = context ? !context.entitled : false;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto border-border/80 bg-card">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            {t("gis.ai_planner_modal_title")}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {t("gis.ai_planner_modal_desc")}
          </DialogDescription>
        </DialogHeader>

        {isLocked ? (
          <div className="rounded-md border border-border/70 bg-muted/20 p-4 flex items-start gap-3">
            <Lock className="size-4 text-muted-foreground shrink-0 mt-0.5" />
            <div className="space-y-2 text-xs">
              <div className="font-semibold text-foreground">{t("gis.ai_planner_locked_title")}</div>
              <p className="text-muted-foreground">{t("gis.ai_planner_locked_desc")}</p>
              <Button asChild size="sm" variant="outline">
                <Link to="/billing/marketplace">{t("gis.ai_planner_open_marketplace")}</Link>
              </Button>
            </div>
          </div>
        ) : activeResult ? (
          <AiPlanResultPanel
            result={activeResult}
            isOpeningCad={isOpeningCad}
            onReset={() => setActiveResult(null)}
            onOpenCadDraft={onOpenCadDraft}
          />
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-medium">{t("gis.ai_planner_field_name")}</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Cluster Dago HLD Auto-Plan"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-medium">{t("gis.ai_planner_field_zone")}</Label>
                <Select value={zoneId} onValueChange={handleZoneChange}>
                  <SelectTrigger className="h-8 text-xs font-mono">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL" className="text-xs">
                      {t("gis.ai_planner_zone_all")} ({context?.totalLiveHomepasses ?? 0} HP)
                    </SelectItem>
                    {(context?.zones || []).map((z) => (
                      <SelectItem key={z.id} value={z.id} className="text-xs font-mono">
                        {z.code} · {z.name} ({Math.round(z.areaSqm)} m² · {z.liveHomepassCount} HP)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-medium">{t("gis.ai_planner_field_input_mode")}</Label>
                <Select
                  value={inputMode}
                  onValueChange={(v) => setInputMode(v as "EXISTING_HOMEPASSES" | "SYNTHETIC_POLYGON_GRID")}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="EXISTING_HOMEPASSES" className="text-xs">
                      {t("gis.ai_planner_mode_existing")}
                    </SelectItem>
                    <SelectItem value="SYNTHETIC_POLYGON_GRID" disabled={zoneId === "ALL"} className="text-xs">
                      {t("gis.ai_planner_mode_synthetic")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {inputMode === "SYNTHETIC_POLYGON_GRID" ? (
                <div className="space-y-1">
                  <Label className="text-xs font-medium">{t("gis.ai_planner_field_synthetic_count")}</Label>
                  <Input
                    type="number"
                    min="4"
                    max="2000"
                    value={syntheticCount}
                    onChange={(e) => setSyntheticCount(e.target.value)}
                    className="h-8 text-xs font-mono"
                  />
                </div>
              ) : (
                <div className="space-y-1">
                  <Label className="text-xs font-medium">{t("gis.ai_planner_field_odc_anchor")}</Label>
                  <Select value={odcAnchorId} onValueChange={setOdcAnchorId}>
                    <SelectTrigger className="h-8 text-xs font-mono">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="AUTO" className="text-xs">
                        {t("gis.ai_planner_odc_auto")}
                      </SelectItem>
                      {(context?.odcAnchors || []).map((o) => (
                        <SelectItem key={o.id} value={o.id} className="text-xs font-mono">
                          {o.code} · {o.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-medium">{t("gis.ai_planner_field_splitter")}</Label>
                <Select value={splitterRatio} onValueChange={(v) => setSplitterRatio(v as "8" | "16")}>
                  <SelectTrigger className="h-8 text-xs font-mono">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="8" className="text-xs font-mono">1:8</SelectItem>
                    <SelectItem value="16" className="text-xs font-mono">1:16</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-medium">{t("gis.ai_planner_field_spare_ports")}</Label>
                <Input
                  type="number"
                  min="0"
                  max="8"
                  value={sparePorts}
                  onChange={(e) => setSparePorts(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-medium">{t("gis.ai_planner_field_max_drop")}</Label>
                <Input
                  type="number"
                  min="30"
                  max="300"
                  value={maxDropMeters}
                  onChange={(e) => setMaxDropMeters(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-medium">{t("gis.ai_planner_field_pole_spacing")}</Label>
                <Input
                  type="number"
                  min="25"
                  max="80"
                  value={poleSpacingMeters}
                  onChange={(e) => setPoleSpacingMeters(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-medium">{t("gis.ai_planner_field_optical_class")}</Label>
                <Select
                  value={opticalClass}
                  onValueChange={(v) => setOpticalClass(v as "CLASS_B_PLUS" | "CLASS_C_PLUS")}
                >
                  <SelectTrigger className="h-8 text-xs font-mono">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CLASS_B_PLUS" className="text-xs font-mono">CLASS_B_PLUS (28 dB)</SelectItem>
                    <SelectItem value="CLASS_C_PLUS" className="text-xs font-mono">CLASS_C_PLUS (32 dB)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-medium">{t("gis.ai_planner_field_prefix")}</Label>
                <Input
                  value={codePrefix}
                  onChange={(e) => setCodePrefix(e.target.value.toUpperCase())}
                  maxLength={10}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
                {t("common.close")}
              </Button>
              <Button type="submit" size="sm" disabled={isRunning} className="gap-1.5">
                {isRunning ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                {isRunning ? t("gis.ai_planner_btn_running") : t("gis.ai_planner_btn_run")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
