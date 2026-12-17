import * as React from "react";
import {
  Badge,
  Button,
  Checkbox,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import {
  Activity,
  ArrowLeftRight,
  Crosshair,
  Milestone,
  Scan,
  Trash2,
} from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { formatAreaLabel, getItemAnchorCoord, isPointInPolygon } from "./cad-geometry";
import { CadAnnotationInspector } from "./CadAnnotationInspector";
import {
  expectedParentAssetType,
  isCadDraftNode,
  isValidLogicalParent,
  type CadDraftCable,
  type CadDraftItem,
  type CadDraftNode,
  type CadDraftZone,
  type CadZoneType,
  type OpticalBudgetSummary,
} from "./cad-types";

const FIBER_CORE_OPTIONS = [2, 4, 6, 12, 24, 48, 96, 144] as const;
const ODP_PORT_OPTIONS = [8, 16, 24, 32] as const;
const POLE_OWNERSHIP_OPTIONS = ["OWN", "PLN_RENT", "TELKOM_RENT", "JOINT_POLE"] as const;
const ZONE_TYPE_OPTIONS: CadZoneType[] = [
  "CLUSTER_BOUNDARY",
  "FDH_AREA",
  "FAT_AREA",
  "RESTRICTED_ROW",
  "SURVEY_AREA",
];
const ZONE_COLOR_PRESETS = ["#38bdf8", "#10b981", "#f59e0b", "#a855f7", "#ef4444"] as const;

function formatDraftBadgeLabel(item: CadDraftItem): string {
  if (item.kind === "cable") return `CABLE · ${item.cableTier}`;
  if (item.kind === "move") return `AS-BUILT MOVE · ${item.assetType}`;
  if (item.kind === "split") return `SPLIT · ${item.cableCode}`;
  if (item.kind === "zone") return `ZONE · ${item.zoneType}`;
  return item.kind;
}

function formatDraftSubtitle(item: CadDraftItem): string {
  if (item.kind === "cable") return `${item.cableTier.toUpperCase()} · ${item.fiberCount}c · ${item.lengthMeters}m`;
  if (item.kind === "move") return `AS-BUILT MOVE · ${item.assetType}`;
  if (item.kind === "split") return `SPLIT ${item.cableCode} · ${item.closureType}`;
  if (item.kind === "zone") return `${item.zoneType} · ${formatAreaLabel(item.areaSqm)}`;
  if (item.kind === "annotation") return `${item.category}${item.photoObjectKey ? " · 📷" : ""}`;
  return `${item.kind.toUpperCase()}${item.parentRefCode ? ` → ${item.parentRefCode}` : ""}`;
}

function ZoneInspectorFields({
  zone,
  items,
  onUpdateItem,
  onSelectInsideZone,
}: {
  zone: CadDraftZone;
  items: CadDraftItem[];
  onUpdateItem: (id: string, patch: Partial<CadDraftItem>) => void;
  onSelectInsideZone: (zone: CadDraftZone) => void;
}) {
  const { t } = useTranslation();
  const homepassCount = React.useMemo(
    () =>
      items.filter((i) => i.kind === "homepass" && isPointInPolygon(i.coordinates, zone.coordinates)).length,
    [items, zone.coordinates]
  );

  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <Label className="text-[11px]">{t("gis.cad_zone_name")}</Label>
        <Input
          value={zone.name}
          onChange={(e) => onUpdateItem(zone.id, { name: e.target.value })}
          className="h-7 text-xs"
        />
      </div>
      <div className="space-y-1">
        <Label className="text-[11px]">{t("gis.cad_zone_type")}</Label>
        <Select
          value={zone.zoneType}
          onValueChange={(v) => onUpdateItem(zone.id, { zoneType: v as CadZoneType })}
        >
          <SelectTrigger className="h-7 text-xs font-mono"><SelectValue /></SelectTrigger>
          <SelectContent>
            {ZONE_TYPE_OPTIONS.map((zt) => (
              <SelectItem key={zt} value={zt} className="text-xs font-mono">{zt}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label className="text-[11px]">{t("gis.cad_zone_color")}</Label>
        <div className="flex items-center gap-1.5">
          {ZONE_COLOR_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => onUpdateItem(zone.id, { fillColor: preset })}
              aria-label={preset}
              className={`h-5 w-5 rounded-full border-2 transition-transform ${
                zone.fillColor === preset ? "border-foreground scale-110" : "border-border"
              }`}
              style={{ backgroundColor: preset }}
            />
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono rounded-md border border-border bg-background/60 p-2 text-muted-foreground">
        <div>
          <span>{t("gis.cad_zone_area")}:</span>
          <div className="text-xs font-semibold text-foreground">{formatAreaLabel(zone.areaSqm)}</div>
        </div>
        <div>
          <span>{t("gis.cad_zone_perimeter")}:</span>
          <div className="text-xs font-semibold text-foreground">{zone.perimeterM.toFixed(1)} m</div>
        </div>
        <div className="col-span-2 pt-1 border-t border-border/60 flex items-center justify-between">
          <span>{t("gis.cad_zone_homepasses")}</span>
          <strong className="text-foreground">{homepassCount}</strong>
        </div>
      </div>
      <Button
        type="button"
        size="xs"
        variant="secondary"
        onClick={() => onSelectInsideZone(zone)}
        className="w-full h-6 px-2 text-[11px] font-medium gap-1"
      >
        <Scan className="size-3" />
        {t("gis.cad_zone_select_inside")}
      </Button>
    </div>
  );
}

function CableInspectorFields({
  cable,
  poleSpacing,
  poleOwnership,
  onPoleSpacingChange,
  onPoleOwnershipChange,
  onUpdateItem,
  onGeneratePoles,
  onReverseCable,
  onOffsetCable,
}: {
  cable: CadDraftCable;
  poleSpacing: number;
  poleOwnership: CadDraftNode["ownershipType"];
  onPoleSpacingChange: (n: number) => void;
  onPoleOwnershipChange: (v: CadDraftNode["ownershipType"]) => void;
  onUpdateItem: (id: string, patch: Partial<CadDraftItem>) => void;
  onGeneratePoles?: (cable: CadDraftCable, spacingM: number, ownership: CadDraftNode["ownershipType"]) => void;
  onReverseCable?: (cableId: string) => void;
  onOffsetCable?: (cableId: string, meters: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label className="text-[11px]">{t("gis.cad_inspector_cores")}</Label>
          <Select
            value={String(cable.fiberCount)}
            onValueChange={(v) => onUpdateItem(cable.id, { fiberCount: Number.parseInt(v, 10) })}
          >
            <SelectTrigger className="h-7 text-xs font-mono"><SelectValue /></SelectTrigger>
            <SelectContent>
              {FIBER_CORE_OPTIONS.map((c) => <SelectItem key={c} value={String(c)} className="text-xs font-mono">{c} Core</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">{t("gis.cad_inspector_length")}</Label>
          <div className="h-7 px-2 rounded-md border border-border bg-muted/30 flex items-center text-xs font-mono text-foreground">
            {cable.lengthMeters} m
          </div>
        </div>
      </div>
      {(onReverseCable || onOffsetCable) && (
        <div className="flex flex-wrap items-center gap-1">
          {onReverseCable && (
            <Button type="button" size="xs" variant="outline" onClick={() => onReverseCable(cable.id)} className="h-6 px-2 text-[11px] font-medium gap-1">
              <ArrowLeftRight className="size-3" />
              {t("gis.cad_cable_reverse")}
            </Button>
          )}
          {onOffsetCable && (
            <>
              <Button type="button" size="xs" variant="outline" onClick={() => onOffsetCable(cable.id, -3)} className="h-6 px-1.5 text-[11px] font-mono">-3m</Button>
              <Button type="button" size="xs" variant="outline" onClick={() => onOffsetCable(cable.id, 3)} className="h-6 px-1.5 text-[11px] font-mono">+3m</Button>
            </>
          )}
        </div>
      )}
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
                onChange={(e) => onPoleSpacingChange(Number.parseInt(e.target.value, 10) || 50)}
                className="h-6 text-[11px] font-mono"
              />
            </div>
            <div className="space-y-0.5">
              <Label className="text-[10px]">{t("gis.cad_inspector_ownership")}</Label>
              <Select
                value={poleOwnership || "OWN"}
                onValueChange={(v) => onPoleOwnershipChange(v as CadDraftNode["ownershipType"])}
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
            onClick={() => onGeneratePoles(cable, poleSpacing, poleOwnership)}
            className="w-full h-6 px-2 text-[11px] font-medium gap-1"
          >
            <Milestone className="size-3" />
            {t("gis.cad_gen_poles_btn")}
          </Button>
        </div>
      )}
    </div>
  );
}

function NodeInspectorFields({
  node,
  candidateParents,
  onUpdateItem,
}: {
  node: CadDraftNode;
  candidateParents: CadDraftNode[];
  onUpdateItem: (id: string, patch: Partial<CadDraftItem>) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {(node.kind === "odp" || node.kind === "odc") && (
        <div className="space-y-1">
          <Label className="text-[11px]">{t("gis.cad_inspector_ports")}</Label>
          <Select
            value={String(node.kind === "odp" ? node.totalPort ?? 16 : node.capacity ?? 48)}
            onValueChange={(v) => {
              const n = Number.parseInt(v, 10);
              onUpdateItem(node.id, node.kind === "odp" ? { totalPort: n } : { capacity: n });
            }}
          >
            <SelectTrigger className="h-7 text-xs font-mono"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(node.kind === "odp" ? ODP_PORT_OPTIONS : [24, 48, 96, 144, 288]).map((p) => (
                <SelectItem key={p} value={String(p)} className="text-xs font-mono">{p} Ports</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {node.kind === "pole" && (
        <div className="space-y-1">
          <Label className="text-[11px]">{t("gis.cad_inspector_ownership")}</Label>
          <Select
            value={node.ownershipType || "OWN"}
            onValueChange={(v) => onUpdateItem(node.id, { ownershipType: v as CadDraftNode["ownershipType"] })}
          >
            <SelectTrigger className="h-7 text-xs font-mono"><SelectValue /></SelectTrigger>
            <SelectContent>
              {POLE_OWNERSHIP_OPTIONS.map((ow) => <SelectItem key={ow} value={ow} className="text-xs font-mono">{ow}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}
      {expectedParentAssetType(node.kind) && (candidateParents.length > 0 || Boolean(node.parentRefId)) && (
        <div className="space-y-1">
          <Label className="text-[11px]">{t("gis.cad_inspector_parent")}</Label>
          <Select
            value={node.parentRefId || "NONE"}
            onValueChange={(v) => {
              if (v === "NONE") {
                onUpdateItem(node.id, { parentRefId: undefined, parentRefCode: undefined });
              } else {
                const p = candidateParents.find((x) => x.id === v);
                if (p) onUpdateItem(node.id, { parentRefId: v, parentRefCode: p.code });
              }
            }}
          >
            <SelectTrigger className="h-7 text-xs font-mono"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="NONE" className="text-xs">—</SelectItem>
              {node.parentRefId && !candidateParents.some((p) => p.id === node.parentRefId) && (
                <SelectItem value={node.parentRefId} className="text-xs font-mono">
                  {node.parentRefCode || node.parentRefId.slice(0, 8)} (LIVE)
                </SelectItem>
              )}
              {candidateParents.map((p) => (
                <SelectItem key={p.id} value={p.id} className="text-xs font-mono">{p.code} ({p.kind.toUpperCase()})</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </>
  );
}

export function CadDraftInspector({
  projectId,
  items,
  selectedIds,
  onSelectIds,
  onToggleSelect,
  onSelectInsideZone,
  onFlyTo,
  onUpdateItem,
  onDeleteItem,
  defaultPoleSpacingM = 50,
  onGeneratePoles,
  onReverseCable,
  onOffsetCable,
  opticalBudget,
  totalMeters,
  totalCost,
}: {
  projectId?: string;
  items: CadDraftItem[];
  selectedIds: string[];
  onSelectIds: (ids: string[]) => void;
  onToggleSelect: (id: string) => void;
  onSelectInsideZone: (zone: CadDraftZone) => void;
  onFlyTo: (coords: [number, number]) => void;
  onUpdateItem: (id: string, patch: Partial<CadDraftItem>) => void;
  onDeleteItem: (id: string) => void;
  defaultPoleSpacingM?: number;
  onGeneratePoles?: (cable: CadDraftCable, spacingM: number, ownership: CadDraftNode["ownershipType"]) => void;
  onReverseCable?: (cableId: string) => void;
  onOffsetCable?: (cableId: string, meters: number) => void;
  opticalBudget: OpticalBudgetSummary;
  totalMeters: number;
  totalCost: number;
}) {
  const { t, formatCurrency } = useTranslation();
  const [poleSpacing, setPoleSpacing] = React.useState(defaultPoleSpacingM || 50);
  const [poleOwnership, setPoleOwnership] = React.useState<CadDraftNode["ownershipType"]>("OWN");

  React.useEffect(() => {
    if (defaultPoleSpacingM && defaultPoleSpacingM >= 10) setPoleSpacing(defaultPoleSpacingM);
  }, [defaultPoleSpacingM]);

  const selSet = React.useMemo(() => new Set(selectedIds), [selectedIds]);
  const primaryId = selectedIds.length === 1 ? selectedIds[0] : null;
  const selected = primaryId ? items.find((i) => i.id === primaryId) || null : null;
  const candidateParents =
    selected && isCadDraftNode(selected)
      ? items.filter((i): i is CadDraftNode => isCadDraftNode(i) && i.id !== primaryId && isValidLogicalParent(selected.kind, i.kind))
      : [];
  const allSelected = items.length > 0 && selectedIds.length === items.length;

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
      <div className="px-3 py-2 border-b border-border flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground truncate">{t("gis.cad_inspector_title")}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          {items.length > 0 && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => onSelectIds(allSelected ? [] : items.map((i) => i.id))}
              className="h-6 px-1.5 text-[11px] font-medium"
            >
              {allSelected ? t("gis.cad_bulk_clear") : t("gis.cad_bulk_select_all")}
            </Button>
          )}
          <Badge variant="outline" className="text-[10px] font-medium font-mono">{items.length}</Badge>
        </div>
      </div>

      {/* Selected Item Inline Editor */}
      <div className="p-3 border-b border-border space-y-2.5 bg-muted/10 max-h-96 overflow-y-auto">
        {selectedIds.length > 1 ? (
          <div className="flex items-center justify-between gap-2">
            <Badge variant="secondary" className="text-[11px] font-mono">
              {t("gis.cad_bulk_selected", { count: selectedIds.length })}
            </Badge>
            <Button size="xs" variant="ghost" onClick={() => onSelectIds([])} className="h-6 px-2 text-[11px]">
              {t("gis.cad_bulk_clear")}
            </Button>
          </div>
        ) : !selected ? (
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
                  <span>{t("gis.cad_move_asset")}</span>
                  <strong className="text-foreground">{selected.code}</strong>
                </div>
                <div className="flex justify-between">
                  <span>{t("gis.cad_move_from")}</span>
                  <span>{selected.fromCoords[1].toFixed(5)}, {selected.fromCoords[0].toFixed(5)}</span>
                </div>
                <div className="flex justify-between">
                  <span>{t("gis.cad_move_target")}</span>
                  <strong className="text-foreground">{selected.coordinates[1].toFixed(5)}, {selected.coordinates[0].toFixed(5)}</strong>
                </div>
              </div>
            ) : selected.kind === "split" ? (
              <div className="space-y-2">
                <div className="space-y-1">
                  <Label className="text-[11px]">{t("gis.cad_split_closure_code")}</Label>
                  <Input value={selected.code} onChange={(e) => onUpdateItem(selected.id, { code: e.target.value })} className="h-7 text-xs font-mono" />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">{t("gis.cad_split_closure_type")}</Label>
                  <Select value={selected.closureType} onValueChange={(v) => onUpdateItem(selected.id, { closureType: v as "DOME" | "INLINE" })}>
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
                  <Input value={selected.code} onChange={(e) => onUpdateItem(selected.id, { code: e.target.value })} className="h-7 text-xs font-mono" />
                </div>
                {selected.kind === "zone" && (
                  <ZoneInspectorFields
                    zone={selected}
                    items={items}
                    onUpdateItem={onUpdateItem}
                    onSelectInsideZone={onSelectInsideZone}
                  />
                )}
                {selected.kind === "annotation" && (
                  <CadAnnotationInspector
                    projectId={projectId || ""}
                    item={selected}
                    onUpdate={(patch) => onUpdateItem(selected.id, patch)}
                  />
                )}
                {selected.kind === "cable" && (
                  <CableInspectorFields
                    cable={selected}
                    poleSpacing={poleSpacing}
                    poleOwnership={poleOwnership}
                    onPoleSpacingChange={setPoleSpacing}
                    onPoleOwnershipChange={setPoleOwnership}
                    onUpdateItem={onUpdateItem}
                    onGeneratePoles={onGeneratePoles}
                    onReverseCable={onReverseCable}
                    onOffsetCable={onOffsetCable}
                  />
                )}
                {isCadDraftNode(selected) && (
                  <NodeInspectorFields
                    node={selected}
                    candidateParents={candidateParents}
                    onUpdateItem={onUpdateItem}
                  />
                )}
              </>
            )}
          </>
        )}
      </div>

      {/* Draft Item List with Multi-Select Checkboxes */}
      <div className="flex-1 overflow-y-auto divide-y divide-border/60">
        {items.map((item) => {
          const isSel = selSet.has(item.id);
          const targetCoord = getItemAnchorCoord(item);
          return (
            <div
              key={item.id}
              className={`px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                isSel ? "bg-muted/70" : "hover:bg-muted/30"
              }`}
              onClick={(e) => {
                if (e.shiftKey) onToggleSelect(item.id);
                else onSelectIds([item.id]);
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <div onClick={(e) => e.stopPropagation()} className="shrink-0 flex items-center">
                  <Checkbox checked={isSel} onCheckedChange={() => onToggleSelect(item.id)} />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-mono font-medium text-foreground truncate">{item.code}</div>
                  <div className="text-[10px] font-mono text-muted-foreground truncate">
                    {formatDraftSubtitle(item)}
                  </div>
                </div>
              </div>
              <Button
                size="xs"
                variant="ghost"
                onClick={(e) => { e.stopPropagation(); onSelectIds([item.id]); onFlyTo(targetCoord); }}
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

export { CadPreCommitModal } from "./CadPreCommitModal";
