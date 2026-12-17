import * as React from "react";
import { useParams, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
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
  computeDraftMetrics,
  computeOpticalLinkBudget,
  exportDraftAsGeoJson,
  exportDraftAsKml,
  generatePolesAlongCable,
  isCableTool,
  loadLocalDraftBackup,
  polylineLengthMeters,
  saveLocalDraftBackup,
} from "../../../components/gis/cad/cad-geometry";
import { applyMvtLayerVisibility, CAD_SOURCES } from "../../../components/gis/cad/cad-map-layers";
import { createCadMapInstance } from "../../../components/gis/cad/cad-map-binding";
import { CadDraftInspector, CadPreCommitModal } from "../../../components/gis/cad/CadDraftInspector";
import { CadRedlineConfirmModal, CadSplitCableModal } from "../../../components/gis/cad/CadAutomationModals";
import { CadMapHudOverlay, CadStudioToolbar, type MvtLayerToggleState } from "../../../components/gis/cad/CadStudioControls";
import {
  buildUnitPriceRates,
  computeLiveHudMeasurements,
  createStagedMoveItem,
  createStagedSplitItem,
  parseDraftJson,
  resolveCadHint,
  resolveMapCursor,
  type MaterialPriceCatalogItem,
} from "../../../components/gis/cad/cad-studio-helpers";
import { useCadWorkspaceMutations } from "../../../components/gis/cad/useCadWorkspaceMutations";
import { fitMapToDrafts, loadMapViewport, resolveInitialCadViewport, saveMapViewport } from "../../../components/gis/cad/cad-viewport";
import {
  enumToBasemapMode,
  type CadDraftCable,
  type CadDraftItem,
  type CadDraftNode,
  type CadTool,
  type CadWorkspaceRecord,
  type PendingRedlineMove,
  type PendingSplitCable,
  type RedlinePickTarget,
  type SnapTarget,
} from "../../../components/gis/cad/cad-types";

const DEFAULT_LAYERS: MvtLayerToggleState = {
  cables: true, pop: true, olt: true, odc: true, odp: true,
  pole: true, closure: true, homepass: true, customer: true,
};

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
  const projectId = params?.projectId || "";
  const workspaceId = params?.workspaceId || "";
  const { canAccessCadBuilder, tier } = useTenantSubscription();
  const projectCoords = useProjectDefaultCoords(projectId);

  const mapContainer = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<maplibregl.Map | null>(null);

  const [selectedTool, setSelectedTool] = React.useState<CadTool>("distribution");
  const [snapEnabled, setSnapEnabled] = React.useState(true);
  const [followRoad, setFollowRoad] = React.useState(false);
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
  const [redlineTarget, setRedlineTarget] = React.useState<RedlinePickTarget | null>(null);
  const [pendingRedline, setPendingRedline] = React.useState<PendingRedlineMove | null>(null);
  const [pendingSplit, setPendingSplit] = React.useState<PendingSplitCable | null>(null);
  const [commitModalOpen, setCommitModalOpen] = React.useState(false);
  const [hydratedWsId, setHydratedWsId] = React.useState("");
  const [styleVersion, setStyleVersion] = React.useState(0);

  const appliedBasemapRef = React.useRef<BasemapMode>(basemapMode);
  const toolRef = React.useRef(selectedTool);
  const snapEnabledRef = React.useRef(snapEnabled);
  const followRoadRef = React.useRef(followRoad);
  const draftRef = React.useRef(draftItems);
  const activeLineRef = React.useRef(activeLine);
  const activeStartSnapRef = React.useRef(activeLineStartSnap);
  const layersRef = React.useRef(layers);
  const redlineTargetRef = React.useRef(redlineTarget);

  toolRef.current = selectedTool;
  snapEnabledRef.current = snapEnabled;
  followRoadRef.current = followRoad;
  draftRef.current = draftItems;
  activeLineRef.current = activeLine;
  activeStartSnapRef.current = activeLineStartSnap;
  layersRef.current = layers;
  redlineTargetRef.current = redlineTarget;

  const { data: workspace, isFetchedAfterMount } = useQuery<CadWorkspaceRecord>({
    queryKey: ["cad-workspace-detail", workspaceId],
    queryFn: () => apiClient<CadWorkspaceRecord>(`/api/v1/network/cad/workspaces/${workspaceId}`),
    enabled: Boolean(workspaceId) && canAccessCadBuilder,
    staleTime: 0,
    refetchOnMount: "always",
  });

  const { data: priceCatalog = [] } = useQuery<MaterialPriceCatalogItem[]>({
    queryKey: ["boq-material-price-catalog"],
    queryFn: () => apiClient<MaterialPriceCatalogItem[]>("/api/v1/analytics/boq/prices").catch(() => []),
    staleTime: 5 * 60 * 1000,
  });

  const viewportKey = workspaceId ? `k2net-cad-viewport:${workspaceId}` : `k2net-map-viewport:${projectId}`;

  React.useEffect(() => {
    if (!workspace || !isFetchedAfterMount || hydratedWsId === workspace.id) return;
    setBasemapMode(enumToBasemapMode(workspace.defaultBasemap));
    const serverItems = parseDraftJson(workspace.draftJson);
    void loadLocalDraftBackup(workspace.id).then((local) => {
      const serverTs = workspace.updatedAt ? new Date(workspace.updatedAt).getTime() : 0;
      const shouldRestoreLocal = Boolean(local && local.items.length > 0 && local.savedAt > serverTs + 2000 && serverItems.length === 0);
      const restored = shouldRestoreLocal && local ? local.items : serverItems;
      setDraftItems(restored);
      setHydratedWsId(workspace.id);
      if (!loadMapViewport(viewportKey) && restored.length > 0) {
        fitMapToDrafts(mapRef.current, restored);
      }
    });
  }, [workspace, isFetchedAfterMount, hydratedWsId, viewportKey]);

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

  const {
    snapRouteMutation,
    saveDraftMutation,
    commitMutation,
  } = useCadWorkspaceMutations({
    projectId,
    workspaceId,
    draftItems,
    metrics,
    mapRef,
    setDraftItems,
    setUndoStack,
    setRedoStack,
    setActiveLine,
    setSelectedId,
    setCommitModalOpen,
    t,
  });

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
    if (followRoadRef.current) {
      snapRouteMutation.mutate({ cableId: id, coordinates: coords });
    }
  }, [commitSnapshot, snapRouteMutation]);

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
      else if (e.key === "Escape") { setActiveLine([]); setActiveLineStartSnap(null); setMeasurePoints([]); setRedlineTarget(null); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) handleRedo(); else handleUndo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); handleRedo(); }
      else if (e.key === "Delete" && selectedId) { e.preventDefault(); commitSnapshot(draftRef.current.filter((i) => i.id !== selectedId)); setSelectedId(null); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [finishCurrentLine, handleUndo, handleRedo, selectedId, commitSnapshot]);

  React.useEffect(() => {
    if (!canAccessCadBuilder || !mapContainer.current || mapRef.current) return;
    const { center: initialCenter, zoom: initialZoom } = resolveInitialCadViewport(viewportKey, projectCoords);
    const map = createCadMapInstance({
      container: mapContainer.current,
      projectId,
      center: initialCenter,
      zoom: initialZoom,
      initialBasemap: appliedBasemapRef.current,
      refs: { toolRef, snapEnabledRef, draftRef, activeLineRef, layersRef, redlineTargetRef },
      callbacks: {
        setStyleVersion, setCursorCoord, setSnapTarget, setDraftItems,
        setSelectedId, setActiveLine, setActiveLineStartSnap, setMeasurePoints,
        setRedlineTarget, setPendingRedline, setPendingSplit,
        commitSnapshot, finishCurrentLine,
        onViewportChange: (vp) => saveMapViewport(viewportKey, vp),
      },
    });
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canAccessCadBuilder, projectId, workspaceId]);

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

  const handleConvertMeasureToCable = React.useCallback(() => {
    if (measurePoints.length < 2) return;
    const spec = cableSpecForTier("distribution");
    const len = polylineLengthMeters(measurePoints);
    const id = `cad-cable-${Date.now()}`;
    const cable: CadDraftCable = {
      id,
      kind: "cable",
      code: `${spec.prefix}-${String(Date.now()).slice(-4)}`,
      cableTier: "distribution",
      fiberCount: spec.fiberCount,
      coordinates: measurePoints,
      lengthMeters: len,
    };
    commitSnapshot([...draftRef.current, cable]);
    setSelectedId(id);
    setMeasurePoints([]);
    setSelectedTool("select");
    toast.success(t("gis.cad_measure_converted", { meters: len.toFixed(1) }));
  }, [measurePoints, commitSnapshot, t]);

  const handleGeneratePoles = React.useCallback(
    (cable: CadDraftCable, spacingM: number, ownership: CadDraftNode["ownershipType"]) => {
      const generated = generatePolesAlongCable(cable, spacingM, ownership);
      if (generated.length === 0) {
        toast.info(t("gis.cad_gen_poles_too_short", { meters: spacingM }));
        return;
      }
      // Replace any previously auto-generated poles for this same cable so codes never duplicate on Commit
      const polePrefix = `${cable.code}-P`;
      const remaining = draftRef.current.filter((item) => !(item.kind === "pole" && item.code.startsWith(polePrefix)));
      commitSnapshot([...remaining, ...generated]);
      toast.success(t("gis.cad_gen_poles_success", { count: generated.length, meters: spacingM, code: cable.code }));
    },
    [commitSnapshot, t]
  );

  const handleFitDrafts = React.useCallback(() => {
    fitMapToDrafts(mapRef.current, draftRef.current);
  }, []);

  const handleStageRedlineMove = React.useCallback((req: PendingRedlineMove) => {
    const moveItem = createStagedMoveItem(req);
    const withoutPrior = draftRef.current.filter((item) => !(item.kind === "move" && item.assetId === req.target.assetId));
    commitSnapshot([...withoutPrior, moveItem]);
    setSelectedId(moveItem.id);
    setPendingRedline(null);
    setRedlineTarget(null);
    toast.success(t("gis.cad_redline_success", { code: req.target.code }));
  }, [commitSnapshot, t]);

  const handleStageSplitCable = React.useCallback((req: PendingSplitCable, closureCode: string, closureType: string) => {
    const splitItem = createStagedSplitItem(req, closureCode, closureType);
    commitSnapshot([...draftRef.current, splitItem]);
    setSelectedId(splitItem.id);
    setPendingSplit(null);
    toast.success(t("gis.cad_split_success", { code: req.cableCode, closure: closureCode }));
  }, [commitSnapshot, t]);

  const { liveSegmentMeters, liveTotalMeters, measureMeters } = computeLiveHudMeasurements(
    activeLine,
    snapTarget,
    cursorCoord,
    measurePoints,
    selectedTool
  );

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
          onSelectTool={(next) => {
            if (activeLine.length >= 2) finishCurrentLine(null);
            else if (activeLine.length > 0) setActiveLine([]);
            if (next !== "redline") setRedlineTarget(null);
            setSelectedTool(next);
          }}
          snapEnabled={snapEnabled} onToggleSnap={() => setSnapEnabled((v) => !v)}
          followRoad={followRoad} onToggleFollowRoad={() => setFollowRoad((v) => !v)}
          isSnappingRoad={snapRouteMutation.isPending}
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
          onFitDraft={handleFitDrafts}
          onClear={() => { commitSnapshot([]); setActiveLine([]); setSelectedId(null); }}
          onExportGeoJson={() => exportDraftAsGeoJson(workspace?.code || "k2net", draftItems)}
          onExportKml={() => exportDraftAsKml(workspace?.code || "k2net", workspace?.name || "Design", draftItems)}
        />

        <div className="flex flex-1 min-h-0 overflow-hidden">
          <div className="relative flex-1 min-w-0 bg-muted/20">
            <div ref={mapContainer} className="absolute inset-0 w-full h-full" />
            <CadMapHudOverlay
              hintText={resolveCadHint(selectedTool, redlineTarget, t)}
              cursorCoord={cursorCoord}
              snapTarget={snapTarget}
              redlineTarget={redlineTarget}
              onCancelRedline={() => setRedlineTarget(null)}
              liveSegmentMeters={liveSegmentMeters}
              liveTotalMeters={liveTotalMeters}
              measureMeters={measureMeters}
              canConvertMeasure={measurePoints.length >= 2}
              onConvertMeasure={handleConvertMeasureToCable}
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
              defaultPoleSpacingM={workspace?.defaultPoleSpacingM || 50}
              onGeneratePoles={handleGeneratePoles}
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

      <CadRedlineConfirmModal
        pending={pendingRedline}
        isPending={false}
        onClose={() => setPendingRedline(null)}
        onConfirm={() => { if (pendingRedline) handleStageRedlineMove(pendingRedline); }}
      />

      <CadSplitCableModal
        pending={pendingSplit}
        isPending={false}
        onClose={() => setPendingSplit(null)}
        onConfirm={(closureCode, closureType) => {
          if (pendingSplit) handleStageSplitCable(pendingSplit, closureCode, closureType);
        }}
      />
    </div>
  );
}
