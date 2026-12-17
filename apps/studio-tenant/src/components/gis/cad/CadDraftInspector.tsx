import * as React from "react";
import {
  Badge,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@k2net/ui";
import { Activity, Crosshair, Loader2, Milestone, Save, Trash2 } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import {
  isCadDraftNode,
  type CadDraftCable,
  type CadDraftItem,
  type CadDraftNode,
  type OpticalBudgetSummary,
} from "./cad-types";

const FIBER_CORE_OPTIONS = [2, 4, 6, 12, 24, 48, 96, 144] as const;
const ODP_PORT_OPTIONS = [8, 16, 24, 32] as const;
const POLE_OWNERSHIP_OPTIONS = ["OWN", "PLN_RENT", "TELKOM_RENT", "JOINT_POLE"] as const;

function formatDraftBadgeLabel(item: CadDraftItem): string {
  if (item.kind === "cable") return `CABLE · ${item.cableTier}`;
  if (item.kind === "move") return `AS-BUILT MOVE · ${item.assetType}`;
  if (item.kind === "split") return `SPLIT · ${item.cableCode}`;
  return item.kind;
}

function formatDraftSubtitle(item: CadDraftItem): string {
  if (item.kind === "cable") return `${item.cableTier.toUpperCase()} · ${item.fiberCount}c · ${item.lengthMeters}m`;
  if (item.kind === "move") return `AS-BUILT MOVE · ${item.assetType}`;
  if (item.kind === "split") return `SPLIT ${item.cableCode} · ${item.closureType}`;
  return `${item.kind.toUpperCase()}${item.parentRefCode ? ` → ${item.parentRefCode}` : ""}`;
}

export function CadDraftInspector({
  items,
  selectedId,
  onSelect,
  onFlyTo,
  onUpdateItem,
  onDeleteItem,
  defaultPoleSpacingM = 50,
  onGeneratePoles,
  opticalBudget,
  totalMeters,
  totalCost,
}: {
  items: CadDraftItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onFlyTo: (coords: [number, number]) => void;
  onUpdateItem: (id: string, patch: Partial<CadDraftItem>) => void;
  onDeleteItem: (id: string) => void;
  defaultPoleSpacingM?: number;
  onGeneratePoles?: (cable: CadDraftCable, spacingM: number, ownership: CadDraftNode["ownershipType"]) => void;
  opticalBudget: OpticalBudgetSummary;
  totalMeters: number;
  totalCost: number;
}) {
  const { t, formatCurrency } = useTranslation();
  const [poleSpacing, setPoleSpacing] = React.useState(defaultPoleSpacingM || 50);
  const [poleOwnership, setPoleOwnership] = React.useState<CadDraftNode["ownershipType"]>("OWN");

  React.useEffect(() => {
    if (defaultPoleSpacingM && defaultPoleSpacingM >= 10) {
      setPoleSpacing(defaultPoleSpacingM);
    }
  }, [defaultPoleSpacingM]);

  const selected = items.find((i) => i.id === selectedId) || null;
  const candidateParents = items.filter((i): i is CadDraftNode => isCadDraftNode(i) && i.id !== selectedId);

  const verdictVariant =
    opticalBudget.verdict === "OVER_BUDGET"
      ? "destructive"
      : opticalBudget.verdict === "MARGINAL"
        ? "secondary"
        : "outline";
  const verdictLabel =
    opticalBudget.verdict === "OVER_BUDGET"
      ? t("gis.cad_optical_fail")
      : opticalBudget.verdict === "MARGINAL"
        ? t("gis.cad_optical_warn")
        : t("gis.cad_optical_pass");

  return (
    <aside className="w-80 shrink-0 border-l border-border bg-card flex flex-col min-h-0 overflow-hidden">
      <div className="px-3 py-2.5 border-b border-border flex items-center justify-between">
        <span className="text-xs font-semibold text-foreground">{t("gis.cad_inspector_title")}</span>
        <Badge variant="outline" className="text-[10px] font-medium font-mono">{items.length}</Badge>
      </div>

      {/* Selected Item Inline Editor */}
      <div className="p-3 border-b border-border space-y-2.5 bg-muted/10">
        {!selected ? (
          <p className="text-[11px] text-muted-foreground leading-relaxed">{t("gis.cad_inspector_empty")}</p>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <Badge variant="outline" className="text-[10px] font-medium font-mono uppercase">
                {formatDraftBadgeLabel(selected)}
              </Badge>
              <Button size="xs" variant="ghost" onClick={() => onDeleteItem(selected.id)} className="h-6 px-2 text-[11px] text-destructive gap-1">
                <Trash2 className="size-3" />
                {t("gis.cad_inspector_delete_item")}
              </Button>
            </div>

            {selected.kind === "move" ? (
              <div className="space-y-1.5 text-[11px] font-mono text-muted-foreground rounded-md border border-border bg-background/60 p-2">
                <div className="flex justify-between">
                  <span>Asset</span>
                  <strong className="text-foreground">{selected.code}</strong>
                </div>
                <div className="flex justify-between">
                  <span>From</span>
                  <span>{selected.fromCoords[1].toFixed(5)}, {selected.fromCoords[0].toFixed(5)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Target</span>
                  <strong className="text-foreground">{selected.coordinates[1].toFixed(5)}, {selected.coordinates[0].toFixed(5)}</strong>
                </div>
              </div>
            ) : selected.kind === "split" ? (
              <div className="space-y-2">
                <div className="space-y-1">
                  <Label className="text-[11px]">{t("gis.cad_split_closure_code")}</Label>
                  <Input
                    value={selected.code}
                    onChange={(e) => onUpdateItem(selected.id, { code: e.target.value })}
                    className="h-7 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">{t("gis.cad_split_closure_type")}</Label>
                  <Select
                    value={selected.closureType}
                    onValueChange={(v) => onUpdateItem(selected.id, { closureType: v as "DOME" | "INLINE" })}
                  >
                    <SelectTrigger className="h-7 text-xs font-mono"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="DOME" className="text-xs font-mono">DOME</SelectItem>
                      <SelectItem value="INLINE" className="text-xs font-mono">INLINE</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-1">
                  <Label className="text-[11px]">{t("gis.cad_inspector_code")}</Label>
                  <Input
                    value={selected.code}
                    onChange={(e) => onUpdateItem(selected.id, { code: e.target.value })}
                    className="h-7 text-xs font-mono"
                  />
                </div>

                {selected.kind === "cable" ? (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[11px]">{t("gis.cad_inspector_cores")}</Label>
                    <Select
                      value={String(selected.fiberCount)}
                      onValueChange={(v) => onUpdateItem(selected.id, { fiberCount: Number.parseInt(v, 10) })}
                    >
                      <SelectTrigger className="h-7 text-xs font-mono"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {FIBER_CORE_OPTIONS.map((c) => <SelectItem key={c} value={String(c)} className="text-xs font-mono">{c} Core</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">Length</Label>
                    <div className="h-7 px-2 rounded-md border border-border bg-muted/30 flex items-center text-xs font-mono text-foreground">
                      {selected.lengthMeters} m
                    </div>
                  </div>
                </div>
                {onGeneratePoles && (
                  <div className="rounded-md border border-border bg-background/60 p-2 space-y-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                      <Milestone className="size-3" />
                      {t("gis.cad_gen_poles_title")}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="space-y-0.5">
                        <Label className="text-[10px]">{t("gis.cad_gen_poles_spacing")}</Label>
                        <Input
                          type="number"
                          min={10}
                          max={200}
                          step={5}
                          value={poleSpacing}
                          onChange={(e) => setPoleSpacing(Number.parseInt(e.target.value, 10) || 50)}
                          className="h-6 text-[11px] font-mono"
                        />
                      </div>
                      <div className="space-y-0.5">
                        <Label className="text-[10px]">{t("gis.cad_inspector_ownership")}</Label>
                        <Select
                          value={poleOwnership || "OWN"}
                          onValueChange={(v) => setPoleOwnership(v as CadDraftNode["ownershipType"])}
                        >
                          <SelectTrigger className="h-6 text-[11px] font-mono"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {POLE_OWNERSHIP_OPTIONS.map((ow) => (
                              <SelectItem key={ow} value={ow} className="text-[11px] font-mono">{ow}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant="secondary"
                      onClick={() => onGeneratePoles(selected, poleSpacing, poleOwnership)}
                      className="w-full h-6 px-2 text-[11px] font-medium gap-1"
                    >
                      <Milestone className="size-3" />
                      {t("gis.cad_gen_poles_btn")}
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <>
                {(selected.kind === "odp" || selected.kind === "odc") && (
                  <div className="space-y-1">
                    <Label className="text-[11px]">{t("gis.cad_inspector_ports")}</Label>
                    <Select
                      value={String(selected.kind === "odp" ? selected.totalPort ?? 16 : selected.capacity ?? 48)}
                      onValueChange={(v) => {
                        const n = Number.parseInt(v, 10);
                        onUpdateItem(selected.id, selected.kind === "odp" ? { totalPort: n } : { capacity: n });
                      }}
                    >
                      <SelectTrigger className="h-7 text-xs font-mono"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {(selected.kind === "odp" ? ODP_PORT_OPTIONS : [24, 48, 96, 144, 288]).map((p) => (
                          <SelectItem key={p} value={String(p)} className="text-xs font-mono">{p} Ports</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {selected.kind === "pole" && (
                  <div className="space-y-1">
                    <Label className="text-[11px]">{t("gis.cad_inspector_ownership")}</Label>
                    <Select
                      value={selected.ownershipType || "OWN"}
                      onValueChange={(v) => onUpdateItem(selected.id, { ownershipType: v as CadDraftNode["ownershipType"] })}
                    >
                      <SelectTrigger className="h-7 text-xs font-mono"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {POLE_OWNERSHIP_OPTIONS.map((ow) => <SelectItem key={ow} value={ow} className="text-xs font-mono">{ow}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {candidateParents.length > 0 && (
                  <div className="space-y-1">
                    <Label className="text-[11px]">{t("gis.cad_inspector_parent")}</Label>
                    <Select
                      value={selected.parentRefId || "NONE"}
                      onValueChange={(v) => {
                        if (v === "NONE") {
                          onUpdateItem(selected.id, { parentRefId: undefined, parentRefCode: undefined });
                        } else {
                          const p = candidateParents.find((x) => x.id === v);
                          onUpdateItem(selected.id, { parentRefId: v, parentRefCode: p?.code });
                        }
                      }}
                    >
                      <SelectTrigger className="h-7 text-xs font-mono"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="NONE" className="text-xs">—</SelectItem>
                        {candidateParents.map((p) => (
                          <SelectItem key={p.id} value={p.id} className="text-xs font-mono">{p.code} ({p.kind.toUpperCase()})</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </>
            )}
              </>
            )}
          </>
        )}
      </div>

      {/* Draft Item List */}
      <div className="flex-1 overflow-y-auto divide-y divide-border/60">
        {items.map((item) => {
          const isSel = item.id === selectedId;
          const targetCoord: [number, number] = item.kind === "cable" ? item.coordinates[0] : item.coordinates;
          return (
            <div
              key={item.id}
              className={`px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                isSel ? "bg-muted/70" : "hover:bg-muted/30"
              }`}
              onClick={() => onSelect(item.id)}
            >
              <div className="min-w-0">
                <div className="text-xs font-mono font-medium text-foreground truncate">{item.code}</div>
                <div className="text-[10px] font-mono text-muted-foreground truncate">
                  {formatDraftSubtitle(item)}
                </div>
              </div>
              <Button
                size="xs"
                variant="ghost"
                onClick={(e) => { e.stopPropagation(); onSelect(item.id); onFlyTo(targetCoord); }}
                className="h-6 w-6 p-0 shrink-0"
              >
                <Crosshair className="size-3" />
              </Button>
            </div>
          );
        })}
      </div>

      {/* ITU-T G.984 Optical Link Budget + Live BOQ Footer */}
      <div className="p-3 border-t border-border bg-muted/20 space-y-2 text-[11px]">
        <div className="flex items-center justify-between gap-1">
          <span className="font-medium text-foreground flex items-center gap-1">
            <Activity className="size-3.5 text-muted-foreground" />
            {t("gis.cad_optical_budget_title")}
          </span>
          <Badge variant={verdictVariant} className="text-[9px] font-medium font-mono">{verdictLabel}</Badge>
        </div>
        <div className="grid grid-cols-2 gap-1 font-mono text-[10px] text-muted-foreground">
          <div>{t("gis.cad_optical_loss_total")}: <strong className="text-foreground">{opticalBudget.totalLossDb} / {opticalBudget.maxAllowedLossDb} dB</strong></div>
          <div>{t("gis.cad_optical_rx_est")}: <strong className="text-foreground">{opticalBudget.estimatedOntRxDbm} dBm</strong></div>
          <div>Span: <strong className="text-foreground">{(totalMeters / 1000).toFixed(2)} km</strong></div>
          <div>BOQ: <strong className="text-foreground">{formatCurrency(totalCost)}</strong></div>
        </div>
      </div>
    </aside>
  );
}

export function CadPreCommitModal({
  open,
  onOpenChange,
  workspaceCode,
  byKind,
  totalMeters,
  totalCost,
  isCommitting,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  workspaceCode: string;
  byKind: Record<string, number>;
  totalMeters: number;
  totalCost: number;
  isCommitting: boolean;
  onConfirm: () => void;
}) {
  const { t, formatCurrency } = useTranslation();
  const entries = Object.entries(byKind).filter(([, count]) => count > 0);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">{t("gis.cad_commit_modal_title")}</DialogTitle>
          <DialogDescription className="text-xs">{t("gis.cad_commit_modal_desc")}</DialogDescription>
        </DialogHeader>
        <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2 text-xs font-mono">
          <div className="text-muted-foreground">Workspace: <strong className="text-foreground">{workspaceCode}</strong></div>
          <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-border/60">
            {entries.map(([kind, count]) => (
              <div key={kind} className="flex items-center justify-between rounded bg-background/60 px-2 py-1 border border-border/60">
                <span className="uppercase text-muted-foreground">{kind}</span>
                <strong className="text-foreground">+{count}</strong>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-border/60 flex items-center justify-between">
            <span className="text-muted-foreground">Total Span: {(totalMeters / 1000).toFixed(2)} km</span>
            <strong className="text-foreground">{formatCurrency(totalCost)}</strong>
          </div>
        </div>
        <DialogFooter className="gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
          <Button type="button" size="sm" disabled={isCommitting} onClick={onConfirm} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            {isCommitting ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            {t("gis.cad_commit_confirm_btn")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
