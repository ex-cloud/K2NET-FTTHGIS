import * as React from "react";
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Checkbox,
} from "@k2net/ui";
import {
  MousePointer2,
  Hand,
  Ruler,
  Network,
  Building2,
  Milestone,
  GitMerge,
  Layers,
  Radio,
  Home,
  Magnet,
  CircleDot,
  Undo,
  Redo,
  Check,
  Trash2,
  Download,
  Map as MapIcon,
  Eye,
  Route,
  Move,
  Scissors,
  Loader2,
  LocateFixed,
} from "lucide-react";
import type { BasemapMode } from "@k2net/map";
import { useTranslation } from "@k2net/i18n";
import type { CadTool, RedlinePickTarget, SnapTarget } from "./cad-types";

export interface MvtLayerToggleState {
  cables: boolean;
  pop: boolean;
  olt: boolean;
  odc: boolean;
  odp: boolean;
  pole: boolean;
  closure: boolean;
  homepass: boolean;
  customer: boolean;
}

export function CadStudioToolbar({
  selectedTool,
  onSelectTool,
  snapEnabled,
  onToggleSnap,
  followRoad,
  onToggleFollowRoad,
  isSnappingRoad,
  showOdpRings,
  onToggleOdpRings,
  odpRadiusM,
  basemapMode,
  onChangeBasemap,
  layers,
  onToggleLayer,
  hasActiveLine,
  canUndo,
  canRedo,
  hasDrafts,
  onFinishLine,
  onUndo,
  onRedo,
  onFitDraft,
  onClear,
  onExportGeoJson,
  onExportKml,
}: {
  selectedTool: CadTool;
  onSelectTool: (t: CadTool) => void;
  snapEnabled: boolean;
  onToggleSnap: () => void;
  followRoad: boolean;
  onToggleFollowRoad: () => void;
  isSnappingRoad: boolean;
  showOdpRings: boolean;
  onToggleOdpRings: () => void;
  odpRadiusM: number;
  basemapMode: BasemapMode;
  onChangeBasemap: (m: BasemapMode) => void;
  layers: MvtLayerToggleState;
  onToggleLayer: (k: keyof MvtLayerToggleState) => void;
  hasActiveLine: boolean;
  canUndo: boolean;
  canRedo: boolean;
  hasDrafts: boolean;
  onFinishLine: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onFitDraft: () => void;
  onClear: () => void;
  onExportGeoJson: () => void;
  onExportKml: () => void;
}) {
  const { t } = useTranslation();
  const [layersOpen, setLayersOpen] = React.useState(false);

  const tools: Array<{ id: CadTool; label: string; icon: React.ReactNode }> = [
    { id: "select", label: t("gis.cad_tool_select"), icon: <MousePointer2 className="size-3.5" /> },
    { id: "pan", label: t("gis.cad_tool_pan"), icon: <Hand className="size-3.5" /> },
    { id: "measure", label: t("gis.cad_tool_measure"), icon: <Ruler className="size-3.5" /> },
    { id: "feeder", label: t("gis.cad_tool_feeder"), icon: <Network className="size-3.5" /> },
    { id: "distribution", label: t("gis.cad_tool_distribution"), icon: <Network className="size-3.5" /> },
    { id: "drop", label: t("gis.cad_tool_drop"), icon: <Network className="size-3.5" /> },
    { id: "pop", label: t("gis.cad_tool_pop"), icon: <Building2 className="size-3.5" /> },
    { id: "pole", label: t("gis.cad_tool_pole"), icon: <Milestone className="size-3.5" /> },
    { id: "closure", label: t("gis.cad_tool_closure"), icon: <GitMerge className="size-3.5" /> },
    { id: "odc", label: t("gis.cad_tool_odc"), icon: <Layers className="size-3.5" /> },
    { id: "odp", label: t("gis.cad_tool_odp"), icon: <Radio className="size-3.5" /> },
    { id: "homepass", label: t("gis.cad_tool_homepass"), icon: <Home className="size-3.5" /> },
    { id: "redline", label: t("gis.cad_tool_redline"), icon: <Move className="size-3.5" /> },
    { id: "split", label: t("gis.cad_tool_split"), icon: <Scissors className="size-3.5" /> },
  ];

  const layerLabels: Array<{ key: keyof MvtLayerToggleState; label: string }> = [
    { key: "cables", label: t("gis.layer_cables") },
    { key: "pop", label: t("gis.layer_pops") },
    { key: "olt", label: t("gis.layer_olts") },
    { key: "odc", label: t("gis.layer_odcs") },
    { key: "odp", label: t("gis.layer_odps") },
    { key: "pole", label: t("gis.layer_poles") },
    { key: "closure", label: t("gis.layer_closures") },
    { key: "homepass", label: t("gis.layer_homepasses") },
    { key: "customer", label: t("gis.layer_customers") },
  ];

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-border bg-card">
      <div className="flex flex-wrap items-center gap-1">
        {tools.map((tool) => (
          <Button
            key={tool.id}
            size="sm"
            variant={selectedTool === tool.id ? "default" : "outline"}
            onClick={() => onSelectTool(tool.id)}
            className="h-7 px-2 text-xs font-medium gap-1"
          >
            {tool.icon}
            {tool.label}
          </Button>
        ))}
        {hasActiveLine && (
          <Button size="sm" variant="secondary" onClick={onFinishLine} className="h-7 px-2.5 text-xs font-medium gap-1">
            <Check className="size-3.5" />
            {t("gis.cad_finish_line")}
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant={snapEnabled ? "secondary" : "outline"} onClick={onToggleSnap} className="h-7 px-2 text-xs font-medium gap-1">
          <Magnet className="size-3.5" />
          {snapEnabled ? t("gis.cad_snap_on") : t("gis.cad_snap_off")}
        </Button>
        <Button size="sm" variant={followRoad ? "secondary" : "outline"} onClick={onToggleFollowRoad} className="h-7 px-2 text-xs font-medium gap-1">
          {isSnappingRoad ? <Loader2 className="size-3.5 animate-spin" /> : <Route className="size-3.5" />}
          {followRoad ? t("gis.cad_follow_road_on") : t("gis.cad_follow_road_off")}
        </Button>
        <Button size="sm" variant={showOdpRings ? "secondary" : "outline"} onClick={onToggleOdpRings} className="h-7 px-2 text-xs font-medium gap-1">
          <CircleDot className="size-3.5" />
          {t("gis.cad_odp_ring", { meters: odpRadiusM })}
        </Button>

        <Select value={basemapMode} onValueChange={(v) => onChangeBasemap(v as BasemapMode)}>
          <SelectTrigger className="h-7 w-36 text-xs font-medium gap-1">
            <MapIcon className="size-3.5 shrink-0" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="satellite-hybrid" className="text-xs">{t("gis.cad_basemap_sat_hybrid")}</SelectItem>
            <SelectItem value="satellite" className="text-xs">{t("gis.cad_basemap_satellite")}</SelectItem>
            <SelectItem value="dark" className="text-xs">{t("gis.cad_basemap_dark")}</SelectItem>
            <SelectItem value="light" className="text-xs">{t("gis.cad_basemap_light")}</SelectItem>
          </SelectContent>
        </Select>

        <div className="relative">
          <Button size="sm" variant={layersOpen ? "secondary" : "outline"} onClick={() => setLayersOpen((v) => !v)} className="h-7 px-2 text-xs font-medium gap-1">
            <Eye className="size-3.5" />
            {t("gis.layers")}
          </Button>
          {layersOpen && (
            <div className="absolute right-0 mt-1.5 z-30 w-60 rounded-lg border border-border bg-card p-3 space-y-2 shadow-md">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">{t("gis.layers")}</span>
                <button type="button" onClick={() => setLayersOpen(false)} className="text-[11px] text-muted-foreground hover:text-foreground">✕</button>
              </div>
              {layerLabels.map((l) => (
                <label key={l.key} className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                  <Checkbox checked={layers[l.key]} onCheckedChange={() => onToggleLayer(l.key)} />
                  <span className="truncate">{l.label}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        <Button variant="ghost" size="sm" disabled={!canUndo} onClick={onUndo} className="h-7 w-7 p-0" aria-label={t("gis.cad_undo")}>
          <Undo className="size-3.5" />
        </Button>
        <Button variant="ghost" size="sm" disabled={!canRedo} onClick={onRedo} className="h-7 w-7 p-0" aria-label={t("gis.cad_redo")}>
          <Redo className="size-3.5" />
        </Button>
        <Button size="sm" variant="outline" disabled={!hasDrafts} onClick={onFitDraft} className="h-7 px-2 text-xs font-medium gap-1">
          <LocateFixed className="size-3.5" />
          {t("gis.cad_fit_draft")}
        </Button>
        <Button size="sm" variant="outline" disabled={!hasDrafts} onClick={onExportKml} className="h-7 px-2 text-xs font-medium gap-1">
          <Download className="size-3.5" />
          KML
        </Button>
        <Button size="sm" variant="outline" disabled={!hasDrafts} onClick={onExportGeoJson} className="h-7 px-2 text-xs font-medium gap-1">
          <Download className="size-3.5" />
          GeoJSON
        </Button>
        <Button variant="ghost" size="sm" disabled={!hasDrafts && !hasActiveLine} onClick={onClear} className="h-7 px-2 text-xs text-destructive gap-1">
          <Trash2 className="size-3.5" />
          {t("gis.cad_clear_all")}
        </Button>
      </div>
    </div>
  );
}

export function CadMapHudOverlay({
  hintText,
  cursorCoord,
  snapTarget,
  redlineTarget,
  onCancelRedline,
  liveSegmentMeters,
  liveTotalMeters,
  measureMeters,
  canConvertMeasure,
  onConvertMeasure,
  onClearMeasure,
}: {
  hintText: string;
  cursorCoord: [number, number] | null;
  snapTarget: SnapTarget | null;
  redlineTarget: RedlinePickTarget | null;
  onCancelRedline: () => void;
  liveSegmentMeters: number;
  liveTotalMeters: number;
  measureMeters: number;
  canConvertMeasure: boolean;
  onConvertMeasure: () => void;
  onClearMeasure: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div className="absolute top-3 left-3 z-10 flex flex-col gap-1.5 pointer-events-none max-w-md">
        <div className="rounded-md border border-border/80 bg-card/90 px-3 py-1.5 text-[11px] text-muted-foreground backdrop-blur-md">
          {hintText}
        </div>
        {redlineTarget && (
          <div className="inline-flex items-center gap-2 self-start rounded-md border border-foreground/40 bg-card/95 px-2.5 py-1 text-[11px] font-mono text-foreground backdrop-blur-md pointer-events-auto">
            <Move className="size-3" />
            <span>{redlineTarget.code} ({redlineTarget.assetType})</span>
            <button type="button" onClick={onCancelRedline} className="underline text-muted-foreground hover:text-foreground">
              {t("common.cancel")}
            </button>
          </div>
        )}
        {snapTarget && (
          <div className="inline-flex items-center gap-1.5 self-start rounded-md border border-foreground/40 bg-card/95 px-2.5 py-1 text-[11px] font-mono text-foreground backdrop-blur-md">
            <Magnet className="size-3" />
            Snap: {snapTarget.code} ({snapTarget.assetType})
          </div>
        )}
        {liveTotalMeters > 0 && (
          <div className="inline-flex items-center gap-2 self-start rounded-md border border-border bg-card/95 px-2.5 py-1 text-[11px] font-mono text-foreground backdrop-blur-md">
            <span>+{liveSegmentMeters.toFixed(1)} m</span>
            <span className="text-muted-foreground">·</span>
            <span>Total: {(liveTotalMeters / 1000).toFixed(3)} km ({liveTotalMeters.toFixed(0)} m)</span>
          </div>
        )}
        {measureMeters > 0 && (
          <div className="inline-flex items-center gap-2 self-start rounded-md border border-border bg-card/95 px-2.5 py-1 text-[11px] font-mono text-foreground backdrop-blur-md pointer-events-auto">
            <Ruler className="size-3" />
            <span>{(measureMeters / 1000).toFixed(3)} km ({measureMeters.toFixed(1)} m)</span>
            {canConvertMeasure && (
              <button type="button" onClick={onConvertMeasure} className="underline font-medium text-foreground hover:opacity-80">
                {t("gis.cad_convert_measure")}
              </button>
            )}
            <button type="button" onClick={onClearMeasure} className="underline text-muted-foreground hover:text-foreground">
              {t("gis.cad_measure_clear")}
            </button>
          </div>
        )}
      </div>

      {cursorCoord && (
        <div className="absolute bottom-3 left-3 z-10 rounded-md border border-border/80 bg-card/90 px-2.5 py-1 text-[10px] font-mono text-muted-foreground backdrop-blur-md pointer-events-none">
          WGS84: {cursorCoord[1].toFixed(6)}, {cursorCoord[0].toFixed(6)}
        </div>
      )}
    </>
  );
}
