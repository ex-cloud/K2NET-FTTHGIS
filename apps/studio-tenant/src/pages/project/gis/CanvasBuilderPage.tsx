import * as React from "react";
import { useParams, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CloudUpload, Loader2, PanelRightClose, PanelRightOpen, Save } from "lucide-react";
import { Button, Badge, PageHeader, TierQuotaGuard } from "@k2net/ui";
import { type maplibregl, getBasemapStyle, type BasemapMode } from "@k2net/map";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { useTenantSubscription } from "../../../hooks/useTenantSubscription";
import { useProjectDefaultCoords } from "../../../hooks/useProjectDefaultCoords";
import { apiClient } from "../../../lib/api-client";
import {
  buildDraftFeatureCollection,
  buildMeasureGeoJson,
  buildOdpCoverageRingsGeoJson,
  buildRubberBandGeoJson,
  buildVertexHandlesGeoJson,
  cableSpecForTier,
  clearLocalDraftBackup,
  computeDraftMetrics,
  computeOpticalLinkBudget,
  exportDraftAsGeoJson,
  exportDraftAsKml,
  haversineMeters,
  isCableTool,
  isNodeTool,
  loadLocalDraftBackup,
  polylineLengthMeters,
  saveLocalDraftBackup,
} from "../../../components/gis/cad/cad-geometry";
import { applyMvtLayerVisibility, CAD_SOURCES, refreshMvtSourceTiles } from "../../../components/gis/cad/cad-map-layers";
import { createCadMapInstance } from "../../../components/gis/cad/cad-map-binding";
import { CadDraftInspector, CadPreCommitModal } from "../../../components/gis/cad/CadDraftInspector";
import { CadMapHudOverlay, CadStudioToolbar, type MvtLayerToggleState } from "../../../components/gis/cad/CadStudioControls";
import {
  enumToBasemapMode,
  type CadDraftCable,
  type CadDraftItem,
  type CadDraftNode,
  type CadTool,
  type CadWorkspaceRecord,
  type MaterialPriceUnitRates,
  type SnapTarget,
} from "../../../components/gis/cad/cad-types";

interface MaterialPriceCatalogItem {
  id: string;
  materialName: string;
  price: number;
}

const DEFAULT_LAYERS: MvtLayerToggleState = {
  cables: true, pop: true, olt: true, odc: true, odp: true,
  pole: true, closure: true, homepass: true, customer: true,
};

function parseDraftJson(raw?: string | null): CadDraftItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CadDraftItem[]) : [];
  } catch {
    return [];
  }
}

function buildUnitPriceRates(catalog: MaterialPriceCatalogItem[]): MaterialPriceUnitRates {
  const findPrice = (needle: string): number => {
    const hit = catalog.find((p) => (p.materialName || "").toLowerCase().includes(needle.toLowerCase()));
    return hit && Number.isFinite(hit.price) ? hit.price : 0;
  };
  const std = findPrice("fiber cable standard");
  return {
    feeder: findPrice("fiber cable feeder") || std,
    distribution: findPrice("fiber cable distribution") || std,
    drop: findPrice("fiber cable drop") || std,
    odc: findPrice("odc"),
    odp: findPrice("odp"),
    pole: findPrice("pole") || findPrice("tiang"),
    closure: findPrice("closure") || findPrice("joint"),
    pop: findPrice("pop"),
  };
}

function buildCommitRequestPayload(items: CadDraftItem[]) {
  const nodes = items
    .filter((i): i is CadDraftNode => i.kind !== "cable")
    .map((n) => ({
      clientTempId: n.id, kind: n.kind.toUpperCase(), code: n.code, name: n.name || n.code,
      lng: n.coordinates[0], lat: n.coordinates[1],
      parentRefId: n.parentRefId || null, parentRefCode: n.parentRefCode || null,
      capacity: n.capacity ?? null, totalPort: n.totalPort ?? null,
      ownershipType: n.ownershipType || null, heightMeters: n.heightMeters ?? null,
      closureType: n.closureType || null, coreCapacity: n.coreCapacity ?? null,
      buildingType: n.buildingType || null, notes: n.notes || null,
    }));
  const cables = items
    .filter((i): i is CadDraftCable => i.kind === "cable")
    .map((c) => ({
      clientTempId: c.id, code: c.code, cableType: c.cableTier.toUpperCase(),
      fiberCount: c.fiberCount, lengthMeters: c.lengthMeters,
      fromRefCode: c.fromRefCode || null, toRefCode: c.toRefCode || null,
      notes: c.notes || null, coordinates: c.coordinates,
    }));
  return { nodes, cables };
}

function resolveCadHint(tool: CadTool, t: ReturnType<typeof useTranslation>["t"]): string {
  if (tool === "select") return t("gis.cad_hint_select");
  if (tool === "measure") return t("gis.cad_hint_measure");
  if (tool === "pan") return t("gis.cad_click_hint_pan");
  if (isNodeTool(tool)) return t("gis.cad_hint_draw_point", { kind: tool.toUpperCase() });
  return t("gis.cad_hint_draw_line");
}

function resolveMapCursor(tool: CadTool): string {
  if (tool === "pan") return "grab";
  if (tool === "select") return "pointer";
  return "crosshair";
}

function CadStudioHeader({
  projectId,
  workspace,
  canAccessCadBuilder,
  isSaving,
  isCommitting,
  hasDrafts,
  inspectorOpen,
  onBack,
  onSaveDraft,
  onOpenCommit,
  onToggleInspector,
}: {
  projectId: string;
  workspace?: CadWorkspaceRecord;
  canAccessCadBuilder: boolean;
  isSaving: boolean;
  isCommitting: boolean;
  hasDrafts: boolean;
  inspectorOpen: boolean;
  onBack: () => void;
  onSaveDraft: () => void;
  onOpenCommit: () => void;
  onToggleInspector: () => void;
}) {
  const { t } = useTranslation();
  return (
    <PageHeader
      breadcrumbs={[
        { label: t("nav.projects"), href: "/projects" },
        { label: t("gis.cad_ws_title"), href: `/project/${projectId}/infrastructure/canvas` },
        { label: workspace?.code || t("gis.canvas_builder_title") },
      ]}
      title={workspace ? `${workspace.code} — ${workspace.name}` : t("gis.canvas_builder_title")}
      badge={workspace && (
        <div className="flex items-center gap-1.5">
          <Badge variant="outline" className="font-mono text-[10px] font-medium">{workspace.designStage}</Badge>
          <Badge variant="secondary" className="font-mono text-[10px] font-medium">{workspace.status}</Badge>
        </div>
      )}
      actions={canAccessCadBuilder ? (
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={onBack} className="h-7 px-2.5 text-xs font-medium gap-1">
            <ArrowLeft className="size-3.5" />
            {t("gis.cad_ws_btn_back")}
          </Button>
          <Button size="sm" variant="outline" disabled={isSaving || !workspace} onClick={onSaveDraft} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            {isSaving ? <Loader2 className="size-3.5 animate-spin" /> : <CloudUpload className="size-3.5" />}
            {isSaving ? t("gis.cad_saving") : t("gis.cad_save_draft")}
          </Button>
          <Button size="sm" disabled={isCommitting || !hasDrafts} onClick={onOpenCommit} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            <Save className="size-3.5" />
            {t("gis.cad_commit_postgis")}
          </Button>
          <Button size="sm" variant="ghost" onClick={onToggleInspector} className="h-7 w-7 p-0">
            {inspectorOpen ? <PanelRightClose className="size-4" /> : <PanelRightOpen className="size-4" />}
          </Button>
        </div>
      ) : undefined}
    />
  );
}

export function CanvasBuilderPage() {
  const { t } = useTranslation();
  const params = useParams({ strict: false }) as { projectId?: string; workspaceId?: string };
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const projectId = params?.projectId || "";
  const workspaceId = params?.workspaceId || "";
  const { canAccessCadBuilder, tier } = useTenantSubscription();
  const projectCoords = useProjectDefaultCoords(projectId);

  const mapContainer = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<maplibregl.Map | null>(null);

  const [selectedTool, setSelectedTool] = React.useState<CadTool>("distribution");
  const [snapEnabled, setSnapEnabled] = React.useState(true);
  const [showOdpRings, setShowOdpRings] = React.useState(true);
  const [inspectorOpen, setInspectorOpen] = React.useState(true);
  const [basemapMode, setBasemapMode] = React.useState<BasemapMode>("satellite-hybrid");
  const [layers, setLayers] = React.useState<MvtLayerToggleState>(DEFAULT_LAYERS);

  const [draftItems, setDraftItems] = React.useState<CadDraftItem[]>([]);
  const [undoStack, setUndoStack] = React.useState<CadDraftItem[][]>([]);
  const [redoStack, setRedoStack] = React.useState<CadDraftItem[][]>([]);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [activeLine, setActiveLine] = React.useState<[number, number][]>([]);
  const [activeLineStartSnap, setActiveLineStartSnap] = React.useState<SnapTarget | null>(null);
  const [measurePoints, setMeasurePoints] = React.useState<[number, number][]>([]);
  const [cursorCoord, setCursorCoord] = React.useState<[number, number] | null>(null);
  const [snapTarget, setSnapTarget] = React.useState<SnapTarget | null>(null);
  const [commitModalOpen, setCommitModalOpen] = React.useState(false);
  const [hydratedWsId, setHydratedWsId] = React.useState("");
  const [styleVersion, setStyleVersion] = React.useState(0);

  const appliedBasemapRef = React.useRef<BasemapMode>(basemapMode);
  const toolRef = React.useRef(selectedTool);
  const snapEnabledRef = React.useRef(snapEnabled);
  const draftRef = React.useRef(draftItems);
  const activeLineRef = React.useRef(activeLine);
  const activeStartSnapRef = React.useRef(activeLineStartSnap);
  const layersRef = React.useRef(layers);

  toolRef.current = selectedTool;
  snapEnabledRef.current = snapEnabled;
  draftRef.current = draftItems;
  activeLineRef.current = activeLine;
  activeStartSnapRef.current = activeLineStartSnap;
  layersRef.current = layers;

  const { data: workspace } = useQuery<CadWorkspaceRecord>({
    queryKey: ["cad-workspace-detail", workspaceId],
    queryFn: () => apiClient<CadWorkspaceRecord>(`/api/v1/network/cad/workspaces/${workspaceId}`),
    enabled: Boolean(workspaceId) && canAccessCadBuilder,
    staleTime: 10 * 1000,
  });

  const { data: priceCatalog = [] } = useQuery<MaterialPriceCatalogItem[]>({
    queryKey: ["boq-material-price-catalog"],
    queryFn: () => apiClient<MaterialPriceCatalogItem[]>("/api/v1/analytics/boq/prices").catch(() => []),
    staleTime: 5 * 60 * 1000,
  });

  React.useEffect(() => {
    if (!workspace || hydratedWsId === workspace.id) return;
    setBasemapMode(enumToBasemapMode(workspace.defaultBasemap));
    const serverItems = parseDraftJson(workspace.draftJson);
    void loadLocalDraftBackup(workspace.id).then((local) => {
      const serverTs = workspace.updatedAt ? new Date(workspace.updatedAt).getTime() : 0;
      const shouldRestoreLocal = Boolean(local && local.items.length > 0 && local.savedAt > serverTs + 2000 && serverItems.length === 0);
      setDraftItems(shouldRestoreLocal && local ? local.items : serverItems);
      setHydratedWsId(workspace.id);
    });
  }, [workspace, hydratedWsId]);

  React.useEffect(() => {
    if (!workspaceId || hydratedWsId !== workspaceId) return;
    void saveLocalDraftBackup(workspaceId, draftItems);
  }, [workspaceId, hydratedWsId, draftItems]);

  const unitRates = React.useMemo(() => buildUnitPriceRates(priceCatalog), [priceCatalog]);
  const metrics = React.useMemo(() => computeDraftMetrics(draftItems, activeLine, unitRates), [draftItems, activeLine, unitRates]);
  const opticalBudget = React.useMemo(
    () => computeOpticalLinkBudget(draftItems, workspace?.opticalBudgetClass || "CLASS_B_PLUS"),
    [draftItems, workspace?.opticalBudgetClass]
  );

  const commitSnapshot = React.useCallback((next: CadDraftItem[]) => {
    setUndoStack((prev) => [...prev.slice(-29), draftRef.current]);
    setRedoStack([]);
    setDraftItems(next);
  }, []);

  const finishCurrentLine = React.useCallback((endSnap?: SnapTarget | null) => {
    const coords = activeLineRef.current;
    if (coords.length < 2) {
      setActiveLine([]);
      setActiveLineStartSnap(null);
      return;
    }
    const tierKey = isCableTool(toolRef.current) ? toolRef.current : "distribution";
    const spec = cableSpecForTier(tierKey);
    const id = `cad-cable-${Date.now()}`;
    const item: CadDraftCable = {
      id, kind: "cable", code: `${spec.prefix}-${String(Date.now()).slice(-4)}`,
      cableTier: tierKey, fiberCount: spec.fiberCount, coordinates: coords,
      lengthMeters: polylineLengthMeters(coords),
      fromRefId: activeStartSnapRef.current?.id, fromRefCode: activeStartSnapRef.current?.code,
      toRefId: endSnap?.id, toRefCode: endSnap?.code,
    };
    commitSnapshot([...draftRef.current, item]);
    setSelectedId(id);
    setActiveLine([]);
    setActiveLineStartSnap(null);
  }, [commitSnapshot]);

  const handleUndo = React.useCallback(() => {
    if (activeLineRef.current.length > 0) {
      setActiveLine((prev) => prev.slice(0, -1));
      return;
    }
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, draftRef.current]);
    setDraftItems(prev);
  }, [undoStack]);

  const handleRedo = React.useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, draftRef.current]);
    setDraftItems(next);
  }, [redoStack]);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "Enter" && activeLineRef.current.length >= 2) { e.preventDefault(); finishCurrentLine(null); }
      else if (e.key === "Escape") { setActiveLine([]); setActiveLineStartSnap(null); setMeasurePoints([]); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) handleRedo(); else handleUndo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); handleRedo(); }
      else if (e.key === "Delete" && selectedId) { e.preventDefault(); commitSnapshot(draftRef.current.filter((i) => i.id !== selectedId)); setSelectedId(null); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [finishCurrentLine, handleUndo, handleRedo, selectedId, commitSnapshot]);

  React.useEffect(() => {
    if (!canAccessCadBuilder || !mapContainer.current || mapRef.current) return;
    const map = createCadMapInstance({
      container: mapContainer.current,
      projectId,
      center: [projectCoords.lng, projectCoords.lat],
      zoom: Math.max(projectCoords.zoom, 15),
      initialBasemap: appliedBasemapRef.current,
      refs: { toolRef, snapEnabledRef, draftRef, activeLineRef, layersRef },
      callbacks: {
        setStyleVersion, setCursorCoord, setSnapTarget, setDraftItems,
        setSelectedId, setActiveLine, setActiveLineStartSnap, setMeasurePoints,
        commitSnapshot, finishCurrentLine,
      },
    });
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canAccessCadBuilder, projectId]);

  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || appliedBasemapRef.current === basemapMode) return;
    appliedBasemapRef.current = basemapMode;
    map.setStyle(getBasemapStyle({ mode: basemapMode }));
  }, [basemapMode]);

  React.useEffect(() => {
    applyMvtLayerVisibility(mapRef.current, layers);
  }, [layers]);

  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const setData = (sourceId: string, data: GeoJSON.FeatureCollection) => {
      const src = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
      if (src) src.setData(data);
    };
    const selectedItem = draftItems.find((i) => i.id === selectedId) || null;
    const anchor = activeLine.length > 0 ? activeLine[activeLine.length - 1] : null;
    const empty: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
    setData(CAD_SOURCES.draft, buildDraftFeatureCollection(draftItems, activeLine, selectedId));
    setData(CAD_SOURCES.handles, selectedTool === "select" ? buildVertexHandlesGeoJson(selectedItem) : empty);
    setData(CAD_SOURCES.rubberband, buildRubberBandGeoJson(anchor, cursorCoord, snapTarget));
    setData(CAD_SOURCES.measure, buildMeasureGeoJson(measurePoints, selectedTool === "measure" ? cursorCoord : null));
    setData(CAD_SOURCES.odpRings, showOdpRings ? buildOdpCoverageRingsGeoJson(draftItems, workspace?.odpCoverageRadiusM || 150, cursorCoord, selectedTool === "odp") : empty);
    map.getCanvas().style.cursor = resolveMapCursor(selectedTool);
  }, [draftItems, activeLine, selectedId, selectedTool, cursorCoord, snapTarget, measurePoints, showOdpRings, workspace?.odpCoverageRadiusM, styleVersion]);

  const saveDraftMutation = useMutation({
    mutationFn: () =>
      apiClient<CadWorkspaceRecord>(`/api/v1/network/cad/workspaces/${workspaceId}/draft`, {
        method: "PUT",
        body: JSON.stringify({
          draftJson: JSON.stringify(draftItems),
          plannedNodesCount: metrics.nodesCount,
          plannedCablesCount: metrics.cablesCount,
          plannedLengthMeters: metrics.totalMeters,
          estimatedBoqIdr: metrics.totalCost,
        }),
      }),
    onSuccess: () => {
      toast.success(t("gis.cad_ws_toast_draft_saved", { nodes: metrics.nodesCount, cables: metrics.cablesCount }));
      void queryClient.invalidateQueries({ queryKey: ["cad-workspaces", projectId] });
      void queryClient.invalidateQueries({ queryKey: ["cad-workspaces-summary", projectId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const commitMutation = useMutation({
    mutationFn: () =>
      apiClient<{ committedCount: number; workspace: CadWorkspaceRecord }>(`/api/v1/network/cad/workspaces/${workspaceId}/commit`, {
        method: "POST",
        body: JSON.stringify(buildCommitRequestPayload(draftItems)),
      }),
    onSuccess: (res) => {
      toast.success(t("gis.cad_commit_success", { count: res.committedCount }));
      setCommitModalOpen(false);
      setDraftItems([]);
      setUndoStack([]);
      setRedoStack([]);
      setActiveLine([]);
      setSelectedId(null);
      void clearLocalDraftBackup(workspaceId);
      refreshMvtSourceTiles(mapRef.current, projectId);
      void queryClient.invalidateQueries({ queryKey: ["cad-workspace-detail", workspaceId] });
      void queryClient.invalidateQueries({ queryKey: ["cad-workspaces", projectId] });
      void queryClient.invalidateQueries({ queryKey: ["cad-workspaces-summary", projectId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const activeEndCoord = snapTarget?.coordinates || cursorCoord;
  const liveSegmentMeters = activeLine.length > 0 && activeEndCoord ? haversineMeters(activeLine[activeLine.length - 1], activeEndCoord) : 0;
  const liveTotalMeters = activeLine.length > 0 ? polylineLengthMeters(activeLine) + liveSegmentMeters : 0;
  const measureMeters = measurePoints.length > 0 && cursorCoord && selectedTool === "measure"
    ? polylineLengthMeters([...measurePoints, cursorCoord])
    : polylineLengthMeters(measurePoints);

  return (
    <div className="flex flex-col h-full bg-background overflow-hidden select-none">
      <CadStudioHeader
        projectId={projectId}
        workspace={workspace}
        canAccessCadBuilder={canAccessCadBuilder}
        isSaving={saveDraftMutation.isPending}
        isCommitting={commitMutation.isPending}
        hasDrafts={draftItems.length > 0}
        inspectorOpen={inspectorOpen}
        onBack={() => void navigate({ to: "/project/$projectId/infrastructure/canvas", params: { projectId } })}
        onSaveDraft={() => saveDraftMutation.mutate()}
        onOpenCommit={() => setCommitModalOpen(true)}
        onToggleInspector={() => setInspectorOpen((v) => !v)}
      />

      <TierQuotaGuard
        featureName={t("gis.canvas_builder_title")}
        featureDescription={t("billing.upgrade_prompt")}
        isAllowed={canAccessCadBuilder}
        requiredTier="pro"
        currentTier={tier}
        onUpgradeClick={() => void navigate({ to: "/billing/plans" })}
        className="flex-1 flex flex-col min-h-0"
      >
        <CadStudioToolbar
          selectedTool={selectedTool}
          onSelectTool={(next) => { if (activeLine.length >= 2) finishCurrentLine(null); else if (activeLine.length > 0) setActiveLine([]); setSelectedTool(next); }}
          snapEnabled={snapEnabled} onToggleSnap={() => setSnapEnabled((v) => !v)}
          showOdpRings={showOdpRings} onToggleOdpRings={() => setShowOdpRings((v) => !v)}
          odpRadiusM={workspace?.odpCoverageRadiusM || 150}
          basemapMode={basemapMode} onChangeBasemap={setBasemapMode}
          layers={layers} onToggleLayer={(k) => setLayers((prev) => ({ ...prev, [k]: !prev[k] }))}
          hasActiveLine={activeLine.length >= 2}
          canUndo={undoStack.length > 0 || activeLine.length > 0}
          canRedo={redoStack.length > 0}
          hasDrafts={draftItems.length > 0}
          onFinishLine={() => finishCurrentLine(null)}
          onUndo={handleUndo} onRedo={handleRedo}
          onClear={() => { commitSnapshot([]); setActiveLine([]); setSelectedId(null); }}
          onExportGeoJson={() => exportDraftAsGeoJson(workspace?.code || "k2net", draftItems)}
          onExportKml={() => exportDraftAsKml(workspace?.code || "k2net", workspace?.name || "Design", draftItems)}
        />

        <div className="flex flex-1 min-h-0 overflow-hidden">
          <div className="relative flex-1 min-w-0 bg-muted/20">
            <div ref={mapContainer} className="absolute inset-0 w-full h-full" />
            <CadMapHudOverlay
              hintText={resolveCadHint(selectedTool, t)}
              cursorCoord={cursorCoord}
              snapTarget={snapTarget}
              liveSegmentMeters={liveSegmentMeters}
              liveTotalMeters={liveTotalMeters}
              measureMeters={measureMeters}
              onClearMeasure={() => setMeasurePoints([])}
            />
          </div>

          {inspectorOpen && (
            <CadDraftInspector
              items={draftItems}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onFlyTo={(coords) => mapRef.current?.flyTo({ center: coords, zoom: Math.max(mapRef.current.getZoom(), 17), duration: 600 })}
              onUpdateItem={(id, patch) => setDraftItems((prev) => prev.map((item) => (item.id === id ? ({ ...item, ...patch } as CadDraftItem) : item)))}
              onDeleteItem={(id) => { commitSnapshot(draftItems.filter((i) => i.id !== id)); if (selectedId === id) setSelectedId(null); }}
              opticalBudget={opticalBudget}
              totalMeters={metrics.totalMeters}
              totalCost={metrics.totalCost}
            />
          )}
        </div>
      </TierQuotaGuard>

      <CadPreCommitModal
        open={commitModalOpen}
        onOpenChange={setCommitModalOpen}
        workspaceCode={workspace?.code || ""}
        byKind={metrics.byKind}
        totalMeters={metrics.totalMeters}
        totalCost={metrics.totalCost}
        isCommitting={commitMutation.isPending}
        onConfirm={() => commitMutation.mutate()}
      />
    </div>
  );
}
