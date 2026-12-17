import * as React from "react";
import { useParams, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { TierQuotaGuard } from "@k2net/ui";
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
import { CadLeftDock } from "../../../components/gis/cad/CadLeftDock";
import { CadBulkActionBar } from "../../../components/gis/cad/CadBulkActionBar";
import { CadDraftInspector, CadPreCommitModal } from "../../../components/gis/cad/CadDraftInspector";
import { CadRedlineConfirmModal, CadSplitCableModal } from "../../../components/gis/cad/CadAutomationModals";
import { CadStudioHeader } from "../../../components/gis/cad/CadStudioHeader";
import { CadWorkspaceWizardModal } from "../../../components/gis/cad/CadWorkspaceWizardModal";
import { isWorkspaceLocked, UnlockCadWorkspaceDialog, useCadLifecycleMutations } from "../../../components/gis/cad/CadGovernanceModals";
import { CadMapHudOverlay, CadStudioToolbar, type MvtLayerToggleState } from "../../../components/gis/cad/CadStudioControls";
import {
  buildCommitRequestPayload,
  buildUnitPriceRates,
  computeLiveHudMeasurements,
  createDraftZoneItem,
  createStagedMoveItem,
  createStagedSplitItem,
  parseDraftJson,
  resolveCadHint,
  resolveMapCursor,
  type MaterialPriceCatalogItem,
} from "../../../components/gis/cad/cad-studio-helpers";
import { useCadWorkspaceMutations } from "../../../components/gis/cad/useCadWorkspaceMutations";
import { useCadBulkHandlers } from "../../../components/gis/cad/useCadBulkHandlers";
import { fitMapToDrafts, loadMapViewport, resolveInitialCadViewport, saveMapViewport } from "../../../components/gis/cad/cad-viewport";
import {
  enumToBasemapMode,
  type CadDraftCable,
  type CadDraftItem,
  type CadDraftNode,
  type CadTool,
  type CadValidationResult,
  type CadWorkspaceRecord,
  type PendingRedlineMove,
  type PendingSplitCable,
  type RedlinePickTarget,
  type ScreenSelectionBox,
  type SnapTarget,
} from "../../../components/gis/cad/cad-types";

const DEFAULT_LAYERS: MvtLayerToggleState = {
  zones: true, cables: true, pop: true, olt: true, odc: true, odp: true,
  pole: true, closure: true, homepass: true, customer: true,
};

const TOOL_SHORTCUTS: Record<string, CadTool> = {
  v: "select",
  b: "box_select",
  h: "pan",
  l: "distribution",
  f: "feeder",
  d: "drop",
  p: "pole",
  o: "odp",
  c: "odc",
  j: "closure",
  n: "homepass",
  k: "pop",
  g: "polygon",
  r: "rectangle",
  q: "circle",
  e: "redline",
  x: "split",
  m: "measure",
};

function CadSelectionBoxOverlay({ box }: { box: ScreenSelectionBox | null }) {
  if (!box) return null;
  return (
    <div
      className="pointer-events-none absolute z-20 border-2 border-primary bg-primary/15"
      style={{
        left: Math.min(box.x1, box.x2),
        top: Math.min(box.y1, box.y2),
        width: Math.abs(box.x2 - box.x1),
        height: Math.abs(box.y2 - box.y1),
      }}
    />
  );
}

function useCadKeyboardShortcuts({
  isLocked,
  toolRef,
  activeLineRef,
  selectedCount,
  handleSelectTool,
  finishPolygonShape,
  finishCurrentLine,
  handleUndo,
  handleRedo,
  handleBulkDelete,
  onEscape,
}: {
  isLocked: boolean;
  toolRef: React.MutableRefObject<CadTool>;
  activeLineRef: React.MutableRefObject<[number, number][]>;
  selectedCount: number;
  handleSelectTool: (t: CadTool) => void;
  finishPolygonShape: (ring: [number, number][]) => void;
  finishCurrentLine: (s: SnapTarget | null) => void;
  handleUndo: () => void;
  handleRedo: () => void;
  handleBulkDelete: () => void;
  onEscape: () => void;
}) {
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || isLocked) return;
      const key = e.key.toLowerCase();
      if (!e.ctrlKey && !e.metaKey && !e.altKey && TOOL_SHORTCUTS[key]) {
        e.preventDefault(); handleSelectTool(TOOL_SHORTCUTS[key]); return;
      }
      if (e.key === "Enter" && toolRef.current === "polygon" && activeLineRef.current.length >= 3) {
        e.preventDefault(); finishPolygonShape(activeLineRef.current);
      } else if (e.key === "Enter" && activeLineRef.current.length >= 2) {
        e.preventDefault(); finishCurrentLine(null);
      } else if (e.key === "Escape") {
        onEscape();
      } else if ((e.ctrlKey || e.metaKey) && key === "z") {
        e.preventDefault(); if (e.shiftKey) handleRedo(); else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && key === "y") {
        e.preventDefault(); handleRedo();
      } else if (e.key === "Delete" && selectedCount > 0) {
        e.preventDefault(); handleBulkDelete();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isLocked, toolRef, activeLineRef, selectedCount, handleSelectTool, finishPolygonShape, finishCurrentLine, handleUndo, handleRedo, handleBulkDelete, onEscape]);
}

function resolveWorkspaceMeta(ws?: CadWorkspaceRecord) {
  return {
    code: ws?.code || "",
    exportCode: ws?.code || "k2net",
    exportName: ws?.name || "Design",
    odpRadiusM: ws?.odpCoverageRadiusM || 150,
    poleSpacingM: ws?.defaultPoleSpacingM || 50,
    budgetClass: ws?.opticalBudgetClass || "CLASS_B_PLUS",
    isLocked: isWorkspaceLocked(ws?.status) || ws?.status === "ARCHIVED",
  };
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
  const [searchQuery, setSearchQuery] = React.useState("");

  const [draftItems, setDraftItems] = React.useState<CadDraftItem[]>([]);
  const [undoStack, setUndoStack] = React.useState<CadDraftItem[][]>([]);
  const [redoStack, setRedoStack] = React.useState<CadDraftItem[][]>([]);
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [selectionBox, setSelectionBox] = React.useState<ScreenSelectionBox | null>(null);
  const [activeLine, setActiveLine] = React.useState<[number, number][]>([]);
  const [activeLineStartSnap, setActiveLineStartSnap] = React.useState<SnapTarget | null>(null);
  const [measurePoints, setMeasurePoints] = React.useState<[number, number][]>([]);
  const [cursorCoord, setCursorCoord] = React.useState<[number, number] | null>(null);
  const [snapTarget, setSnapTarget] = React.useState<SnapTarget | null>(null);
  const [redlineTarget, setRedlineTarget] = React.useState<RedlinePickTarget | null>(null);
  const [pendingRedline, setPendingRedline] = React.useState<PendingRedlineMove | null>(null);
  const [pendingSplit, setPendingSplit] = React.useState<PendingSplitCable | null>(null);
  const [commitModalOpen, setCommitModalOpen] = React.useState(false);
  const [unlockModalOpen, setUnlockModalOpen] = React.useState(false);
  const [cloneModalOpen, setCloneModalOpen] = React.useState(false);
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

  const { data: validation, isFetching: isValidating } = useQuery<CadValidationResult>({
    queryKey: ["cad-validate", workspaceId, draftItems],
    queryFn: () =>
      apiClient<CadValidationResult>(`/api/v1/network/cad/workspaces/${workspaceId}/validate`, {
        method: "POST",
        body: JSON.stringify(buildCommitRequestPayload(draftItems)),
      }),
    enabled: commitModalOpen && draftItems.length > 0 && Boolean(workspaceId),
    staleTime: 0,
  });

  const viewportKey = workspaceId ? `k2net-cad-viewport:${workspaceId}` : `k2net-map-viewport:${projectId}`;
  const wsMeta = resolveWorkspaceMeta(workspace);
  const { isLocked } = wsMeta;
  const primarySelectedId = selectedIds.length === 1 ? selectedIds[0] : null;
  const isPolygonActive = selectedTool === "polygon";
  const hasFinishableActiveLine = isPolygonActive ? activeLine.length >= 3 : activeLine.length >= 2;

  React.useEffect(() => {
    if (isLocked) setSelectedTool("pan");
  }, [isLocked]);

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
      if (!loadMapViewport(viewportKey) && restored.length > 0) fitMapToDrafts(mapRef.current, restored);
    });
  }, [workspace, isFetchedAfterMount, hydratedWsId, viewportKey]);

  React.useEffect(() => {
    if (!workspaceId || hydratedWsId !== workspaceId) return;
    void saveLocalDraftBackup(workspaceId, draftItems);
  }, [workspaceId, hydratedWsId, draftItems]);

  const unitRates = React.useMemo(() => buildUnitPriceRates(priceCatalog), [priceCatalog]);
  const metrics = React.useMemo(() => computeDraftMetrics(draftItems, activeLine, unitRates), [draftItems, activeLine, unitRates]);
  const opticalBudget = React.useMemo(
    () => computeOpticalLinkBudget(draftItems, wsMeta.budgetClass),
    [draftItems, wsMeta.budgetClass]
  );

  const commitSnapshot = React.useCallback((next: CadDraftItem[]) => {
    setUndoStack((prev) => [...prev.slice(-29), draftRef.current]);
    setRedoStack([]);
    setDraftItems(next);
  }, []);

  const { snapRouteMutation, saveDraftMutation, commitMutation, geocodeMutation } = useCadWorkspaceMutations({
    projectId, workspaceId, draftItems, metrics, mapRef,
    setDraftItems, setUndoStack, setRedoStack, setActiveLine, setSelectedIds, setCommitModalOpen, t,
  });

  const bulk = useCadBulkHandlers({ draftRef, selectedIds, setSelectedIds, commitSnapshot, t });
  const { transitionStatusMutation, cloneRevisionMutation, unlockMutation } = useCadLifecycleMutations({
    projectId,
    workspaceId,
    onCloned: (newId, launch) => { setCloneModalOpen(false); if (launch) void navigate({ to: "/project/$projectId/infrastructure/canvas/$workspaceId", params: { projectId, workspaceId: newId } }); },
    onUnlocked: () => setUnlockModalOpen(false),
    onConflict: () => { if (draftRef.current.length > 0) setCommitModalOpen(true); },
    t,
  });

  const finishCurrentLine = React.useCallback((endSnap?: SnapTarget | null) => {
    const coords = activeLineRef.current;
    if (coords.length < 2) { setActiveLine([]); setActiveLineStartSnap(null); return; }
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
    setSelectedIds([id]);
    setActiveLine([]);
    setActiveLineStartSnap(null);
    if (followRoadRef.current) snapRouteMutation.mutate({ cableId: id, coordinates: coords });
  }, [commitSnapshot, snapRouteMutation]);

  const finishPolygonShape = React.useCallback((ring: [number, number][]) => {
    if (ring.length < 3) { setActiveLine([]); return; }
    const zone = createDraftZoneItem(ring);
    commitSnapshot([...draftRef.current, zone]);
    setSelectedIds([zone.id]);
    setActiveLine([]);
    setSelectedTool("select");
  }, [commitSnapshot]);

  const handleSelectTool = React.useCallback((next: CadTool) => {
    if (toolRef.current === "polygon" && activeLineRef.current.length >= 3) {
      finishPolygonShape(activeLineRef.current);
    } else if (isCableTool(toolRef.current) && activeLineRef.current.length >= 2) {
      finishCurrentLine(null);
    } else if (activeLineRef.current.length > 0) {
      setActiveLine([]);
    }
    if (next !== "redline") setRedlineTarget(null);
    setSelectedTool(next);
  }, [finishCurrentLine, finishPolygonShape]);

  const handleUndo = React.useCallback(() => {
    if (activeLineRef.current.length > 0) { setActiveLine((prev) => prev.slice(0, -1)); return; }
    if (undoStack.length === 0) return;
    setRedoStack((r) => [...r, draftRef.current]);
    setDraftItems(undoStack[undoStack.length - 1]);
    setUndoStack((u) => u.slice(0, -1));
  }, [undoStack]);

  const handleRedo = React.useCallback(() => {
    if (redoStack.length === 0) return;
    setUndoStack((u) => [...u, draftRef.current]);
    setDraftItems(redoStack[redoStack.length - 1]);
    setRedoStack((r) => r.slice(0, -1));
  }, [redoStack]);

  const handleGeocodeSearch = React.useCallback(() => {
    const q = searchQuery.trim();
    if (!q) return;
    geocodeMutation.mutate(q, {
      onSuccess: (res) => {
        mapRef.current?.flyTo({ center: [res.lng, res.lat], zoom: 17, duration: 700 });
        toast.success(t("gis.cad_search_jumped", { label: res.formattedAddress }));
      },
      onError: () => toast.error(t("gis.cad_search_not_found")),
    });
  }, [searchQuery, geocodeMutation, t]);

  const handleEscape = React.useCallback(() => {
    setActiveLine([]); setActiveLineStartSnap(null); setMeasurePoints([]); setRedlineTarget(null); setSelectedIds([]);
  }, []);

  useCadKeyboardShortcuts({
    isLocked, toolRef, activeLineRef, selectedCount: selectedIds.length,
    handleSelectTool, finishPolygonShape, finishCurrentLine, handleUndo, handleRedo,
    handleBulkDelete: bulk.handleBulkDelete, onEscape: handleEscape,
  });

  React.useEffect(() => {
    if (!canAccessCadBuilder || !mapContainer.current || mapRef.current) return;
    const { center, zoom } = resolveInitialCadViewport(viewportKey, projectCoords);
    const map = createCadMapInstance({
      container: mapContainer.current, projectId, center, zoom, initialBasemap: appliedBasemapRef.current,
      refs: { toolRef, snapEnabledRef, draftRef, activeLineRef, layersRef, redlineTargetRef },
      callbacks: {
        setStyleVersion, setCursorCoord, setSnapTarget, setDraftItems,
        setSelectedIds, setSelectionBox, setActiveLine, setActiveLineStartSnap, setMeasurePoints,
        setRedlineTarget, setPendingRedline, setPendingSplit,
        commitSnapshot, finishCurrentLine, finishPolygonShape,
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

  React.useEffect(() => { applyMvtLayerVisibility(mapRef.current, layers); }, [layers]);

  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const setData = (sourceId: string, data: GeoJSON.FeatureCollection) => {
      const src = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
      if (src) src.setData(data);
    };
    const selectedItem = primarySelectedId ? draftItems.find((i) => i.id === primarySelectedId) || null : null;
    const anchor = activeLine.length > 0 ? activeLine[activeLine.length - 1] : null;
    const empty: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
    setData(CAD_SOURCES.draft, buildDraftFeatureCollection(draftItems, activeLine, selectedIds, isPolygonActive));
    setData(CAD_SOURCES.handles, selectedTool === "select" ? buildVertexHandlesGeoJson(selectedItem) : empty);
    setData(CAD_SOURCES.rubberband, buildRubberBandGeoJson(anchor, cursorCoord, snapTarget));
    setData(CAD_SOURCES.measure, buildMeasureGeoJson(measurePoints, selectedTool === "measure" ? cursorCoord : null));
    setData(CAD_SOURCES.odpRings, showOdpRings ? buildOdpCoverageRingsGeoJson(draftItems, wsMeta.odpRadiusM, cursorCoord, selectedTool === "odp") : empty);
    map.getCanvas().style.cursor = resolveMapCursor(selectedTool);
  }, [draftItems, activeLine, selectedIds, primarySelectedId, isPolygonActive, selectedTool, cursorCoord, snapTarget, measurePoints, showOdpRings, wsMeta.odpRadiusM, styleVersion]);

  const handleConvertMeasureToCable = React.useCallback(() => {
    if (measurePoints.length < 2) return;
    const spec = cableSpecForTier("distribution");
    const len = polylineLengthMeters(measurePoints);
    const id = `cad-cable-${Date.now()}`;
    commitSnapshot([...draftRef.current, { id, kind: "cable", code: `${spec.prefix}-${String(Date.now()).slice(-4)}`, cableTier: "distribution", fiberCount: spec.fiberCount, coordinates: measurePoints, lengthMeters: len }]);
    setSelectedIds([id]); setMeasurePoints([]); setSelectedTool("select");
    toast.success(t("gis.cad_measure_converted", { meters: len.toFixed(1) }));
  }, [measurePoints, commitSnapshot, t]);

  const handleGeneratePoles = React.useCallback((cable: CadDraftCable, spacingM: number, ownership: CadDraftNode["ownershipType"]) => {
    const generated = generatePolesAlongCable(cable, spacingM, ownership);
    if (generated.length === 0) { toast.info(t("gis.cad_gen_poles_too_short", { meters: spacingM })); return; }
    const polePrefix = `${cable.code}-P`;
    commitSnapshot([...draftRef.current.filter((item) => !(item.kind === "pole" && item.code.startsWith(polePrefix))), ...generated]);
    toast.success(t("gis.cad_gen_poles_success", { count: generated.length, meters: spacingM, code: cable.code }));
  }, [commitSnapshot, t]);

  const handleStageRedlineMove = React.useCallback((req: PendingRedlineMove) => {
    const moveItem = createStagedMoveItem(req);
    commitSnapshot([...draftRef.current.filter((item) => !(item.kind === "move" && item.assetId === req.target.assetId)), moveItem]);
    setSelectedIds([moveItem.id]); setPendingRedline(null); setRedlineTarget(null);
    toast.success(t("gis.cad_redline_success", { code: req.target.code }));
  }, [commitSnapshot, t]);

  const handleStageSplitCable = React.useCallback((req: PendingSplitCable, closureCode: string, closureType: string) => {
    const splitItem = createStagedSplitItem(req, closureCode, closureType);
    commitSnapshot([...draftRef.current, splitItem]);
    setSelectedIds([splitItem.id]); setPendingSplit(null);
    toast.success(t("gis.cad_split_success", { code: req.cableCode, closure: closureCode }));
  }, [commitSnapshot, t]);

  const { liveSegmentMeters, liveTotalMeters, measureMeters } = computeLiveHudMeasurements(activeLine, snapTarget, cursorCoord, measurePoints, selectedTool);

  return (
    <div className="flex flex-col h-full bg-background overflow-hidden select-none">
      <CadStudioHeader
        projectId={projectId} workspace={workspace} canAccessCadBuilder={canAccessCadBuilder}
        isLocked={isLocked}
        isSaving={saveDraftMutation.isPending} isCommitting={commitMutation.isPending}
        isTransitioning={transitionStatusMutation.isPending} isCloning={cloneRevisionMutation.isPending}
        hasDrafts={draftItems.length > 0} inspectorOpen={inspectorOpen}
        onBack={() => void navigate({ to: "/project/$projectId/infrastructure/canvas", params: { projectId } })}
        onSaveDraft={() => saveDraftMutation.mutate()}
        onTransitionStatus={(st) => transitionStatusMutation.mutate(st)}
        onCloneRevision={() => setCloneModalOpen(true)}
        onOpenUnlock={() => setUnlockModalOpen(true)}
        onOpenCommit={() => setCommitModalOpen(true)}
        onToggleInspector={() => setInspectorOpen((v) => !v)}
      />

      {isLocked && (
        <div className="flex items-center gap-2 px-4 py-1.5 border-b border-border bg-muted/40 text-xs text-muted-foreground">
          <Lock className="size-3.5 shrink-0 text-foreground" />
          <span>{t("gis.cad_ws_locked_banner")}</span>
        </div>
      )}

      <TierQuotaGuard
        featureName={t("gis.canvas_builder_title")} featureDescription={t("billing.upgrade_prompt")}
        isAllowed={canAccessCadBuilder} requiredTier="pro" currentTier={tier}
        onUpgradeClick={() => void navigate({ to: "/billing/plans" })} className="flex-1 flex flex-col min-h-0"
      >
        <CadStudioToolbar
          searchQuery={searchQuery} onSearchQueryChange={setSearchQuery}
          onSearchSubmit={handleGeocodeSearch} isSearching={geocodeMutation.isPending}
          snapEnabled={snapEnabled} onToggleSnap={() => setSnapEnabled((v) => !v)}
          followRoad={followRoad} onToggleFollowRoad={() => setFollowRoad((v) => !v)}
          isSnappingRoad={snapRouteMutation.isPending}
          showOdpRings={showOdpRings} onToggleOdpRings={() => setShowOdpRings((v) => !v)}
          odpRadiusM={wsMeta.odpRadiusM}
          basemapMode={basemapMode} onChangeBasemap={setBasemapMode}
          layers={layers} onToggleLayer={(k) => setLayers((prev) => ({ ...prev, [k]: !prev[k] }))}
          hasActiveLine={hasFinishableActiveLine} isPolygonActive={isPolygonActive}
          canUndo={undoStack.length > 0 || activeLine.length > 0} canRedo={redoStack.length > 0}
          hasDrafts={draftItems.length > 0}
          onFinishLine={() => (isPolygonActive ? finishPolygonShape(activeLineRef.current) : finishCurrentLine(null))}
          onUndo={handleUndo} onRedo={handleRedo}
          onFitDraft={() => fitMapToDrafts(mapRef.current, draftRef.current)}
          onClear={() => { commitSnapshot([]); setActiveLine([]); setSelectedIds([]); }}
          onExportGeoJson={() => exportDraftAsGeoJson(wsMeta.exportCode, draftItems)}
          onExportKml={() => exportDraftAsKml(wsMeta.exportCode, wsMeta.exportName, draftItems)}
          readOnly={isLocked}
        />

        <div className="flex flex-1 min-h-0 overflow-hidden">
          <CadLeftDock selectedTool={selectedTool} onSelectTool={handleSelectTool} readOnly={isLocked} />

          <div className="relative flex-1 min-w-0 bg-muted/20">
            <div ref={mapContainer} className="absolute inset-0 w-full h-full" />
            <CadSelectionBoxOverlay box={selectionBox} />
            <CadMapHudOverlay
              hintText={resolveCadHint(selectedTool, redlineTarget, t)}
              cursorCoord={cursorCoord} snapTarget={snapTarget} redlineTarget={redlineTarget}
              onCancelRedline={() => setRedlineTarget(null)}
              liveSegmentMeters={liveSegmentMeters} liveTotalMeters={liveTotalMeters}
              measureMeters={measureMeters} canConvertMeasure={measurePoints.length >= 2}
              onConvertMeasure={handleConvertMeasureToCable} onClearMeasure={() => setMeasurePoints([])}
            />
            <CadBulkActionBar
              items={draftItems} selectedIds={selectedIds}
              onClearSelection={() => setSelectedIds([])}
              onBulkDelete={bulk.handleBulkDelete}
              onBulkSetOwnership={bulk.handleBulkSetOwnership}
              onBulkSetCores={bulk.handleBulkSetCores}
              onBulkAssignParent={bulk.handleBulkAssignParent}
              onBulkRenumber={bulk.handleBulkRenumber}
              onBulkNudge={bulk.handleBulkNudge}
            />
          </div>

          {inspectorOpen && (
            <CadDraftInspector
              items={draftItems} selectedIds={selectedIds}
              onSelectIds={setSelectedIds} onToggleSelect={bulk.handleToggleSelect}
              onSelectInsideZone={bulk.handleSelectInsideZone}
              onFlyTo={(coords) => mapRef.current?.flyTo({ center: coords, zoom: Math.max(mapRef.current.getZoom(), 17), duration: 600 })}
              onUpdateItem={(id, patch) => setDraftItems((prev) => prev.map((item) => (item.id === id ? ({ ...item, ...patch } as CadDraftItem) : item)))}
              onDeleteItem={(id) => { commitSnapshot(draftItems.filter((i) => i.id !== id)); setSelectedIds((prev) => prev.filter((x) => x !== id)); }}
              defaultPoleSpacingM={wsMeta.poleSpacingM}
              onGeneratePoles={handleGeneratePoles}
              opticalBudget={opticalBudget} totalMeters={metrics.totalMeters} totalCost={metrics.totalCost}
            />
          )}
        </div>
      </TierQuotaGuard>

      <CadPreCommitModal
        open={commitModalOpen} onOpenChange={setCommitModalOpen}
        workspaceCode={wsMeta.code} byKind={metrics.byKind}
        totalMeters={metrics.totalMeters} totalCost={metrics.totalCost}
        validation={validation} isValidating={isValidating}
        onAutoDeduplicate={() => bulk.handleAutoDeduplicate(validation)}
        isCommitting={commitMutation.isPending} onConfirm={() => commitMutation.mutate()}
      />

      <UnlockCadWorkspaceDialog
        workspace={unlockModalOpen ? workspace || null : null}
        onClose={() => setUnlockModalOpen(false)}
        isSubmitting={unlockMutation.isPending}
        onConfirm={(id, reason) => unlockMutation.mutate({ id, reason })}
      />
      <CadWorkspaceWizardModal open={cloneModalOpen} onOpenChange={setCloneModalOpen} projectId={projectId} editing={null} cloning={workspace || null} isSubmitting={cloneRevisionMutation.isPending} onSubmit={(payload, launch) => cloneRevisionMutation.mutate({ payload, launch })} />

      <CadRedlineConfirmModal
        pending={pendingRedline} isPending={false}
        onClose={() => setPendingRedline(null)}
        onConfirm={() => { if (pendingRedline) handleStageRedlineMove(pendingRedline); }}
      />

      <CadSplitCableModal
        pending={pendingSplit} isPending={false}
        onClose={() => setPendingSplit(null)}
        onConfirm={(closureCode, closureType) => { if (pendingSplit) handleStageSplitCable(pendingSplit, closureCode, closureType); }}
      />
    </div>
  );
}
