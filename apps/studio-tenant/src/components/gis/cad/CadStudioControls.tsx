import * as React from "react";
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Checkbox,
} from "@k2net/ui";
import {
  Ruler,
  Magnet,
  CircleDot,
  Undo,
  Redo,
  Check,
  Trash2,
  Download,
  Upload,
  Map as MapIcon,
  Eye,
  Route,
  Move,
  Loader2,
  LocateFixed,
  Search,
} from "lucide-react";
import type { BasemapMode } from "@k2net/map";
import { useTranslation } from "@k2net/i18n";
import type { RedlinePickTarget, SnapTarget } from "./cad-types";
import { formatAreaLabel } from "./cad-geometry";

export interface MvtLayerToggleState {
  zones: boolean;
  annotations: boolean;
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
  searchQuery,
  onSearchQueryChange,
  onSearchSubmit,
  isSearching,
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
  isPolygonActive,
  canUndo,
  canRedo,
  hasDrafts,
  onFinishLine,
  onUndo,
  onRedo,
  onFitDraft,
  onClear,
  onOpenImport,
  onOpenExport,
  overlayCount = 0,
  readOnly = false,
}: {
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  onSearchSubmit: () => void;
  isSearching: boolean;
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
  isPolygonActive: boolean;
  canUndo: boolean;
  canRedo: boolean;
  hasDrafts: boolean;
  onFinishLine: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onFitDraft: () => void;
  onClear: () => void;
  onOpenImport: () => void;
  onOpenExport: () => void;
  overlayCount?: number;
  readOnly?: boolean;
}) {
  const { t } = useTranslation();
  const [layersOpen, setLayersOpen] = React.useState(false);

  const layerLabels: Array<{ key: keyof MvtLayerToggleState; label: string }> = [
    { key: "zones", label: t("gis.cad_layer_zones") },
    { key: "annotations", label: t("gis.cad_layer_annotations") },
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
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-border bg-card">
      <div className="flex items-center gap-1.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit();
          }}
          className="relative flex items-center"
        >
          {isSearching ? (
            <Loader2 className="size-3.5 animate-spin text-muted-foreground absolute left-2 pointer-events-none" />
          ) : (
            <Search className="size-3.5 text-muted-foreground absolute left-2 pointer-events-none" />
          )}
          <Input
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder={t("gis.cad_search_placeholder")}
            className="h-7 w-60 pl-7 pr-2 text-xs"
          />
        </form>

        {hasActiveLine && (
          <Button size="sm" variant="default" onClick={onFinishLine} className="h-7 px-2.5 text-xs font-medium gap-1">
            <Check className="size-3.5" />
            {isPolygonActive ? t("gis.cad_finish_polygon") : t("gis.cad_finish_line")}
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {!readOnly && (
          <>
            <Button size="sm" variant={snapEnabled ? "secondary" : "outline"} onClick={onToggleSnap} className="h-7 px-2 text-xs font-medium gap-1">
              <Magnet className="size-3.5" />
              {snapEnabled ? t("gis.cad_snap_on") : t("gis.cad_snap_off")}
            </Button>
            <Button size="sm" variant={followRoad ? "secondary" : "outline"} onClick={onToggleFollowRoad} className="h-7 px-2 text-xs font-medium gap-1">
              {isSnappingRoad ? <Loader2 className="size-3.5 animate-spin" /> : <Route className="size-3.5" />}
              {followRoad ? t("gis.cad_follow_road_on") : t("gis.cad_follow_road_off")}
            </Button>
          </>
        )}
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
            <div className="absolute right-0 mt-1.5 z-30 w-64 rounded-lg border border-border bg-card p-3 space-y-2 shadow-md">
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

        {!readOnly && (
          <>
            <Button variant="ghost" size="sm" disabled={!canUndo} onClick={onUndo} className="h-7 w-7 p-0" aria-label={t("gis.cad_undo")}>
              <Undo className="size-3.5" />
            </Button>
            <Button variant="ghost" size="sm" disabled={!canRedo} onClick={onRedo} className="h-7 w-7 p-0" aria-label={t("gis.cad_redo")}>
              <Redo className="size-3.5" />
            </Button>
          </>
        )}
        <Button size="sm" variant="outline" disabled={!hasDrafts} onClick={onFitDraft} className="h-7 px-2 text-xs font-medium gap-1">
          <LocateFixed className="size-3.5" />
          {t("gis.cad_fit_draft")}
        </Button>
        <Button size="sm" variant={overlayCount > 0 ? "secondary" : "outline"} onClick={onOpenImport} className="h-7 px-2 text-xs font-medium gap-1">
          <Upload className="size-3.5" />
          {t("gis.cad_btn_import_overlay")}{overlayCount > 0 ? ` (${overlayCount})` : ""}
        </Button>
        <Button size="sm" variant="outline" onClick={onOpenExport} className="h-7 px-2 text-xs font-medium gap-1">
          <Download className="size-3.5" />
          {t("gis.cad_btn_export_pdf")}
        </Button>
        {!readOnly && (
          <Button variant="ghost" size="sm" disabled={!hasDrafts && !hasActiveLine} onClick={onClear} className="h-7 px-2 text-xs text-destructive gap-1">
            <Trash2 className="size-3.5" />
            {t("gis.cad_clear_all")}
          </Button>
        )}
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
  measureAreaSqm = 0,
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
  measureAreaSqm?: number;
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
        {(measureMeters > 0 || measureAreaSqm > 0) && (
          <div className="inline-flex items-center gap-2 self-start rounded-md border border-border bg-card/95 px-2.5 py-1 text-[11px] font-mono text-foreground backdrop-blur-md pointer-events-auto">
            <Ruler className="size-3" />
            <span>
              {measureAreaSqm > 0
                ? `${t("gis.cad_area_label")}: ${formatAreaLabel(measureAreaSqm)}`
                : `${(measureMeters / 1000).toFixed(3)} km (${measureMeters.toFixed(1)} m)`}
            </span>
            {canConvertMeasure && measureAreaSqm === 0 && (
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
