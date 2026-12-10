import * as React from "react";
import { useParams, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Hand,
  Layers,
  Loader2,
  Network,
  Radio,
  Redo,
  Save,
  Trash2,
  Undo,
} from "lucide-react";
import { Button, Badge, PageHeader, TierQuotaGuard, useTheme } from "@k2net/ui";
import {
  maplibregl,
  getBasemapStyle,
  createTenantMvtSource,
  FTTH_VECTOR_LAYERS,
} from "@k2net/map";
import { toast } from "sonner";
import { useTenantSubscription } from "../../../hooks/useTenantSubscription";
import { useProjectDefaultCoords } from "../../../hooks/useProjectDefaultCoords";
import { apiClient, getApiAuthToken, getImpersonationSessionId } from "../../../lib/api-client";
import { extractTenantSlug } from "../../../lib/keycloak-config";
import { networkApi } from "../../../lib/api/network";
import { useTranslation } from "@k2net/i18n";
import {
  buildDraftFeatureCollection,
  cableSpecForTool,
  polylineLengthMeters,
  type CadDraftItem,
  type CadTool,
} from "./cad-draw-utils";

const DRAFT_SOURCE_ID = "k2-cad-draft-source";

interface MaterialPriceCatalogItem {
  id: string;
  materialName: string;
  category: string;
  unit: string;
  price: number;
}

function CadToolbar({
  selectedTool,
  onSelectTool,
  hasActiveLine,
  canUndo,
  canRedo,
  hasDrafts,
  onFinishLine,
  onUndo,
  onRedo,
  onClear,
}: {
  selectedTool: CadTool;
  onSelectTool: (tool: CadTool) => void;
  hasActiveLine: boolean;
  canUndo: boolean;
  canRedo: boolean;
  hasDrafts: boolean;
  onFinishLine: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const tools: Array<{ id: CadTool; label: string; icon: React.ReactNode }> = [
    { id: "pan", label: t("gis.cad_tool_pan"), icon: <Hand className="size-3.5" /> },
    { id: "feeder", label: t("gis.cad_tool_feeder"), icon: <Network className="size-3.5" /> },
    { id: "distribution", label: t("gis.cad_tool_distribution"), icon: <Network className="size-3.5" /> },
    { id: "drop", label: t("gis.cad_tool_drop"), icon: <Network className="size-3.5" /> },
    { id: "odc", label: t("gis.cad_tool_odc"), icon: <Layers className="size-3.5" /> },
    { id: "odp", label: t("gis.cad_tool_odp"), icon: <Radio className="size-3.5" /> },
  ];

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg border border-border/80 bg-card/95 backdrop-blur-md">
      <div className="flex flex-wrap items-center gap-1.5">
        {tools.map((tool) => (
          <Button
            key={tool.id}
            size="sm"
            variant={selectedTool === tool.id ? "default" : "outline"}
            onClick={() => onSelectTool(tool.id)}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {tool.icon}
            {tool.label}
          </Button>
        ))}
        {hasActiveLine && (
          <Button
            size="sm"
            variant="secondary"
            onClick={onFinishLine}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            <Check className="size-3.5" />
            {t("gis.cad_finish_line")}
          </Button>
        )}
      </div>

      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          disabled={!canUndo}
          onClick={onUndo}
          className="h-7 w-7 p-0"
          aria-label={t("gis.cad_undo")}
        >
          <Undo className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={!canRedo}
          onClick={onRedo}
          className="h-7 w-7 p-0"
          aria-label={t("gis.cad_redo")}
        >
          <Redo className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={!hasDrafts && !hasActiveLine}
          onClick={onClear}
          className="h-7 px-2 text-xs text-destructive gap-1"
        >
          <Trash2 className="size-3.5" />
          {t("gis.cad_clear_all")}
        </Button>
      </div>
    </div>
  );
}

function refreshMvtSourceTiles(map: maplibregl.Map | null, projectId: string) {
  const mvtSrc = map?.getSource("martin-mvt") as
    | (maplibregl.VectorTileSource & { setTiles?: (tiles: string[]) => void })
    | undefined;
  if (!mvtSrc || typeof mvtSrc.setTiles !== "function") return;
  const freshSource = createTenantMvtSource({ projectId });
  const cacheBust = Date.now();
  const nextTiles = (freshSource.tiles || []).map((tileUrl) =>
    `${tileUrl}${tileUrl.includes("?") ? "&" : "?"}_v=${cacheBust}`
  );
  mvtSrc.setTiles(nextTiles);
}

export function CanvasBuilderPage() {
  const { t, formatCurrency } = useTranslation();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const params = useParams({ strict: false }) as { projectId?: string };
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const projectId = params?.projectId || "";
  const { canAccessCadBuilder, tier } = useTenantSubscription();
  const projectCoords = useProjectDefaultCoords(projectId);

  const mapContainer = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<maplibregl.Map | null>(null);
  const toolRef = React.useRef<CadTool>("feeder");

  const [selectedTool, setSelectedTool] = React.useState<CadTool>("feeder");
  const [draftItems, setDraftItems] = React.useState<CadDraftItem[]>([]);
  const [redoStack, setRedoStack] = React.useState<CadDraftItem[]>([]);
  const [activeLine, setActiveLine] = React.useState<[number, number][]>([]);
  const [isCommitting, setIsCommitting] = React.useState(false);

  React.useEffect(() => {
    toolRef.current = selectedTool;
  }, [selectedTool]);

  const { data: priceCatalog = [] } = useQuery<MaterialPriceCatalogItem[]>({
    queryKey: ["boq-material-price-catalog"],
    queryFn: () =>
      apiClient<MaterialPriceCatalogItem[]>("/api/v1/analytics/boq/prices").catch(() => []),
    staleTime: 5 * 60 * 1000,
  });

  const unitPrices = React.useMemo(() => {
    const findPrice = (needle: string): number => {
      const hit = priceCatalog.find((p) =>
        (p.materialName || "").toLowerCase().includes(needle.toLowerCase())
      );
      return hit && Number.isFinite(hit.price) ? hit.price : 0;
    };
    const cableStandard = findPrice("fiber cable standard");
    return {
      feeder: findPrice("fiber cable feeder") || cableStandard,
      distribution: findPrice("fiber cable distribution") || cableStandard,
      drop: findPrice("fiber cable drop") || cableStandard,
      odc: findPrice("odc"),
      odp: findPrice("odp"),
    };
  }, [priceCatalog]);

  const finishCurrentLine = React.useCallback(
    (lineToFinish?: [number, number][], toolOverride?: CadTool) => {
      const coords = lineToFinish ?? activeLine;
      const tool = toolOverride ?? toolRef.current;
      if (coords.length < 2) {
        setActiveLine([]);
        return;
      }
      const tierKey = tool === "feeder" || tool === "distribution" || tool === "drop" ? tool : "distribution";
      const spec = cableSpecForTool(tierKey);
      const suffix = String(Date.now()).slice(-4);
      const item: CadDraftItem = {
        id: `cad-cable-${Date.now()}`,
        kind: "cable",
        code: `${spec.prefix}-${suffix}`,
        cableTier: tierKey,
        fiberCount: spec.fiberCount,
        coordinates: coords,
        lengthMeters: polylineLengthMeters(coords),
      };
      setDraftItems((prev) => [...prev, item]);
      setRedoStack([]);
      setActiveLine([]);
    },
    [activeLine]
  );

  // Initialize MapLibre GL with Live Martin MVT overlay + Draft GeoJSON Layer
  React.useEffect(() => {
    if (!canAccessCadBuilder || !mapContainer.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainer.current,
      style: getBasemapStyle({ theme: isDark ? "dark" : "light" }),
      center: [projectCoords.lng, projectCoords.lat],
      zoom: Math.max(projectCoords.zoom, 14),
      transformRequest: (url) => {
        const isSameOrigin =
          url.startsWith("/") || (typeof window !== "undefined" && url.startsWith(window.location.origin));
        if (isSameOrigin && (url.includes("/api/v1/network/mvt") || url.includes("/tiles/"))) {
          const headers: Record<string, string> = {};
          const token = getApiAuthToken();
          if (token) headers.Authorization = `Bearer ${token}`;
          const slug = extractTenantSlug();
          if (slug) headers["X-Tenant-ID"] = slug;
          const imp = getImpersonationSessionId();
          if (imp) headers["X-Impersonation-Session-Id"] = imp;
          if (Object.keys(headers).length > 0) return { url, headers };
        }
        return { url };
      },
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "top-right");

    map.on("load", () => {
      if (!map.getSource("martin-mvt")) {
        map.addSource("martin-mvt", createTenantMvtSource({ projectId }));
      }
      if (!map.getLayer(FTTH_VECTOR_LAYERS.cables.id)) map.addLayer(FTTH_VECTOR_LAYERS.cables);
      if (!map.getLayer(FTTH_VECTOR_LAYERS.odp.id)) map.addLayer(FTTH_VECTOR_LAYERS.odp);
      if (!map.getLayer(FTTH_VECTOR_LAYERS.odc.id)) map.addLayer(FTTH_VECTOR_LAYERS.odc);
      if (!map.getLayer(FTTH_VECTOR_LAYERS.olt.id)) map.addLayer(FTTH_VECTOR_LAYERS.olt);
      if (!map.getLayer(FTTH_VECTOR_LAYERS.pop.id)) map.addLayer(FTTH_VECTOR_LAYERS.pop);

      map.addSource(DRAFT_SOURCE_ID, {
        type: "geojson",
        data: buildDraftFeatureCollection([], []),
      });
      map.addLayer({
        id: "k2-cad-draft-lines",
        type: "line",
        source: DRAFT_SOURCE_ID,
        filter: ["==", ["geometry-type"], "LineString"],
        paint: {
          "line-color": "#38bdf8",
          "line-width": 3.5,
          "line-dasharray": [2, 1],
        },
      });
      map.addLayer({
        id: "k2-cad-draft-points",
        type: "circle",
        source: DRAFT_SOURCE_ID,
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": 6,
          "circle-color": "#f59e0b",
          "circle-stroke-width": 2,
          "circle-stroke-color": "#ffffff",
        },
      });
    });

    map.on("click", (e) => {
      const tool = toolRef.current;
      if (tool === "pan") return;
      const pt: [number, number] = [Number(e.lngLat.lng.toFixed(6)), Number(e.lngLat.lat.toFixed(6))];

      if (tool === "odc" || tool === "odp") {
        const suffix = String(Date.now()).slice(-4);
        const nodeItem: CadDraftItem = {
          id: `cad-${tool}-${Date.now()}`,
          kind: tool,
          code: `${tool.toUpperCase()}-CAD-${suffix}`,
          coordinates: pt,
        };
        setDraftItems((prev) => [...prev, nodeItem]);
        setRedoStack([]);
        return;
      }

      setActiveLine((prev) => [...prev, pt]);
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [canAccessCadBuilder, isDark, projectCoords.lat, projectCoords.lng, projectCoords.zoom, projectId]);

  // Keep draft GeoJSON layer synced with React state
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource(DRAFT_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (src) {
      src.setData(buildDraftFeatureCollection(draftItems, activeLine));
    }
    map.getCanvas().style.cursor = selectedTool === "pan" ? "grab" : "crosshair";
  }, [activeLine, draftItems, selectedTool]);

  const handleToolChange = (nextTool: CadTool) => {
    if (activeLine.length >= 2) {
      finishCurrentLine(activeLine, selectedTool);
    } else if (activeLine.length > 0) {
      setActiveLine([]);
    }
    setSelectedTool(nextTool);
  };

  const handleUndo = () => {
    if (activeLine.length > 0) {
      setActiveLine((prev) => prev.slice(0, -1));
      return;
    }
    if (draftItems.length === 0) return;
    const last = draftItems[draftItems.length - 1];
    setDraftItems((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, last]);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const restored = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setDraftItems((prev) => [...prev, restored]);
  };

  const handleCommitToPostGis = async () => {
    const pending: CadDraftItem[] = [...draftItems];
    if (activeLine.length >= 2) {
      const tierKey =
        selectedTool === "feeder" || selectedTool === "distribution" || selectedTool === "drop"
          ? selectedTool
          : "distribution";
      const spec = cableSpecForTool(tierKey);
      pending.push({
        id: `cad-cable-${Date.now()}`,
        kind: "cable",
        code: `${spec.prefix}-${String(Date.now()).slice(-4)}`,
        cableTier: tierKey,
        fiberCount: spec.fiberCount,
        coordinates: activeLine,
        lengthMeters: polylineLengthMeters(activeLine),
      });
    }
    if (pending.length === 0) {
      toast.warning(t("gis.cad_nothing_to_commit"));
      return;
    }

    setIsCommitting(true);
    try {
      for (const item of pending) {
        if (item.kind === "odc") {
          await networkApi.createAsset(
            "ODC",
            {
              projectId,
              code: item.code,
              name: item.code,
              capacity: 48,
              status: "ACTIVE",
              lng: item.coordinates[0],
              lat: item.coordinates[1],
            },
            projectId
          );
        } else if (item.kind === "odp") {
          await networkApi.createAsset(
            "ODP",
            {
              projectId,
              code: item.code,
              totalPort: 16,
              status: "ACTIVE",
              lng: item.coordinates[0],
              lat: item.coordinates[1],
            },
            projectId
          );
        } else if (item.kind === "cable") {
          await networkApi.createAsset(
            "CABLE",
            {
              projectId,
              code: item.code,
              fiberCount: item.fiberCount,
              cableType: item.cableTier.toUpperCase(),
              lengthMeters: item.lengthMeters,
              coordinates: item.coordinates,
              status: "ACTIVE",
              lastNote: `CAD ${item.cableTier.toUpperCase()} (${item.fiberCount}c)`,
            },
            projectId
          );
        }
      }
      toast.success(t("gis.cad_commit_success", { count: pending.length }));
      setDraftItems([]);
      setRedoStack([]);
      setActiveLine([]);
      refreshMvtSourceTiles(mapRef.current, projectId);
      void queryClient.invalidateQueries({ queryKey: ["project-odcs", projectId] });
      void queryClient.invalidateQueries({ queryKey: ["project-odps", projectId] });
      void queryClient.invalidateQueries({ queryKey: ["project-cables", projectId] });
    } catch (err: unknown) {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    } finally {
      setIsCommitting(false);
    }
  };

  const summary = React.useMemo(() => {
    const activeMeters = polylineLengthMeters(activeLine);
    const activeRate =
      selectedTool === "feeder"
        ? unitPrices.feeder
        : selectedTool === "drop"
          ? unitPrices.drop
          : unitPrices.distribution;
    let meters = activeMeters;
    let cableCost = activeMeters * activeRate;
    let cables = 0;
    let odcs = 0;
    let odps = 0;
    for (const item of draftItems) {
      if (item.kind === "cable") {
        cables += 1;
        meters += item.lengthMeters;
        const rate =
          item.cableTier === "feeder"
            ? unitPrices.feeder
            : item.cableTier === "drop"
              ? unitPrices.drop
              : unitPrices.distribution;
        cableCost += item.lengthMeters * rate;
      } else if (item.kind === "odc") {
        odcs += 1;
      } else {
        odps += 1;
      }
    }
    const estCost = cableCost + odcs * unitPrices.odc + odps * unitPrices.odp;
    return { meters, cables, odcs, odps, estCost };
  }, [activeLine, draftItems, selectedTool, unitPrices]);

  const hintText =
    selectedTool === "pan"
      ? t("gis.cad_click_hint_pan")
      : selectedTool === "odc" || selectedTool === "odp"
        ? t("gis.cad_click_hint_point")
        : t("gis.cad_click_hint_line");

  return (
    <div className="flex flex-col h-full bg-background overflow-hidden select-none">
      <PageHeader
        breadcrumbs={[
          { label: t("nav.projects"), href: "/projects" },
          { label: t("nav.project_infrastructure"), href: `/project/${projectId}/infrastructure/topology` },
          { label: t("gis.canvas_builder_title") },
        ]}
        title={t("gis.canvas_builder_title")}
        badge={
          <Badge variant="outline" className="font-mono text-[10px] font-medium">
            {t("gis.cad_live_mvt_overlay")}
          </Badge>
        }
        actions={
          canAccessCadBuilder ? (
            <Button
              size="sm"
              disabled={isCommitting || (draftItems.length === 0 && activeLine.length < 2)}
              onClick={() => void handleCommitToPostGis()}
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              {isCommitting ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Save className="size-3.5" />
              )}
              {isCommitting ? t("gis.cad_committing") : t("gis.cad_commit_postgis")}
            </Button>
          ) : undefined
        }
      />

      <TierQuotaGuard
        featureName={t("gis.canvas_builder_title")}
        featureDescription={t("billing.upgrade_prompt")}
        isAllowed={canAccessCadBuilder}
        requiredTier="pro"
        currentTier={tier}
        onUpgradeClick={() => void navigate({ to: "/billing/plans" })}
        className="flex-1 flex flex-col p-4 gap-3 min-h-0"
      >
        <CadToolbar
          selectedTool={selectedTool}
          onSelectTool={handleToolChange}
          hasActiveLine={activeLine.length >= 2}
          canUndo={draftItems.length > 0 || activeLine.length > 0}
          canRedo={redoStack.length > 0}
          hasDrafts={draftItems.length > 0}
          onFinishLine={() => finishCurrentLine()}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onClear={() => {
            setDraftItems([]);
            setRedoStack([]);
            setActiveLine([]);
          }}
        />

        <div className="relative flex-1 min-h-[380px] w-full rounded-xl border border-border/60 overflow-hidden bg-muted/20">
          <div ref={mapContainer} className="absolute inset-0 w-full h-full" />
          <div className="absolute top-3 left-3 z-10 rounded-md border border-border/80 bg-card/90 px-3 py-1.5 text-[11px] text-muted-foreground backdrop-blur-md">
            {hintText}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg border border-border/80 bg-card text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <span className="text-muted-foreground">
              {t("projects.stats_cable_length")}:{" "}
              <strong className="text-foreground font-mono">
                {(summary.meters / 1000).toFixed(2)} km
              </strong>{" "}
              ({summary.meters} m)
            </span>
            <span className="text-muted-foreground">
              {t("gis.cad_draft_items")}:{" "}
              <strong className="text-foreground font-mono">
                {t("gis.cad_draft_summary", {
                  cables: summary.cables,
                  odcs: summary.odcs,
                  odps: summary.odps,
                })}
              </strong>
            </span>
          </div>
          <span className="text-xs font-mono font-semibold text-primary">
            {t("inventory.total_estimated_cost")}: {formatCurrency(summary.estCost)}
          </span>
        </div>
      </TierQuotaGuard>
    </div>
  );
}
