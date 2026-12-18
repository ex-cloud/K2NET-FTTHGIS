import {
  type maplibregl,
  createTenantMvtSource,
  FTTH_VECTOR_LAYERS,
  MAP_COLORS,
} from "@k2net/map";
import type { CadDraftItem, LiveAssetSelection, RedlinePickTarget, SnapTarget } from "./cad-types";
import type { MvtLayerToggleState } from "./CadStudioControls";

export const CAD_SOURCES = {
  draft: "k2-cad-draft-source",
  rubberband: "k2-cad-rubberband-source",
  handles: "k2-cad-handles-source",
  measure: "k2-cad-measure-source",
  odpRings: "k2-cad-odp-rings-source",
  overlay: "k2-cad-overlay-source",
} as const;

export const CAD_INTERACTIVE_LAYERS = [
  "k2-cad-draft-points",
  "k2-cad-draft-lines",
  "k2-cad-draft-zones-fill",
];

export const MVT_SNAP_LAYER_IDS = [
  FTTH_VECTOR_LAYERS.pop.id,
  FTTH_VECTOR_LAYERS.olt.id,
  FTTH_VECTOR_LAYERS.odc.id,
  FTTH_VECTOR_LAYERS.odp.id,
  FTTH_VECTOR_LAYERS.pole.id,
  FTTH_VECTOR_LAYERS.closure.id,
  FTTH_VECTOR_LAYERS.homepass.id,
];

const EMPTY_FC = { type: "FeatureCollection" as const, features: [] };
let mvtCacheVersion = Date.now();

function buildVersionedMvtTiles(projectId: string): string[] {
  const freshSource = createTenantMvtSource({ projectId });
  return (freshSource.tiles || []).map(
    (tileUrl) => `${tileUrl}${tileUrl.includes("?") ? "&" : "?"}_v=${mvtCacheVersion}`
  );
}

export function attachMvtAndCadLayers(map: maplibregl.Map, projectId: string, layers: MvtLayerToggleState) {
  if (!map.getSource("martin-mvt")) {
    const baseSource = createTenantMvtSource({ projectId });
    map.addSource("martin-mvt", {
      ...baseSource,
      tiles: buildVersionedMvtTiles(projectId),
    });
  }

  // Live PostGIS Coverage / Cluster Zones (from mvt_zones)
  if (!map.getLayer("ftth-zones-fill")) {
    map.addLayer({
      id: "ftth-zones-fill",
      type: "fill",
      source: "martin-mvt",
      "source-layer": "zones",
      paint: {
        "fill-color": ["coalesce", ["get", "fill_color"], "#38bdf8"],
        "fill-opacity": 0.14,
      },
    });
  }
  if (!map.getLayer("ftth-zones-outline")) {
    map.addLayer({
      id: "ftth-zones-outline",
      type: "line",
      source: "martin-mvt",
      "source-layer": "zones",
      paint: {
        "line-color": ["coalesce", ["get", "fill_color"], "#38bdf8"],
        "line-width": 2,
      },
    });
  }
  const zonesVis = layers.zones ? "visible" : "none";
  map.setLayoutProperty("ftth-zones-fill", "visibility", zonesVis);
  map.setLayoutProperty("ftth-zones-outline", "visibility", zonesVis);

  const mvtPairs: Array<[keyof MvtLayerToggleState, maplibregl.LayerSpecification]> = [
    ["cables", FTTH_VECTOR_LAYERS.cables],
    ["pole", FTTH_VECTOR_LAYERS.pole],
    ["closure", FTTH_VECTOR_LAYERS.closure],
    ["homepass", FTTH_VECTOR_LAYERS.homepass],
    ["customer", FTTH_VECTOR_LAYERS.customer],
    ["odp", FTTH_VECTOR_LAYERS.odp],
    ["odc", FTTH_VECTOR_LAYERS.odc],
    ["olt", FTTH_VECTOR_LAYERS.olt],
    ["pop", FTTH_VECTOR_LAYERS.pop],
  ];

  for (const [key, spec] of mvtPairs) {
    if (!map.getLayer(spec.id)) {
      map.addLayer(spec);
    }
    map.setLayoutProperty(spec.id, "visibility", layers[key] ? "visible" : "none");
  }

  // Live PostGIS Survey Annotations / Photo Pins (above live network assets so co-located pins remain visible)
  if (!map.getLayer("ftth-annotations")) {
    map.addLayer({
      id: "ftth-annotations",
      type: "circle",
      source: "martin-mvt",
      "source-layer": "annotations",
      paint: {
        "circle-radius": 6,
        "circle-color": MAP_COLORS.annotationPin,
        "circle-stroke-width": 2,
        "circle-stroke-color": "#ffffff",
      },
    });
  }
  map.setLayoutProperty("ftth-annotations", "visibility", layers.annotations ? "visible" : "none");

  // ODP Coverage Rings
  if (!map.getSource(CAD_SOURCES.odpRings)) {
    map.addSource(CAD_SOURCES.odpRings, { type: "geojson", data: EMPTY_FC });
  }
  if (!map.getLayer("k2-cad-odp-rings-fill")) {
    map.addLayer({
      id: "k2-cad-odp-rings-fill",
      type: "fill",
      source: CAD_SOURCES.odpRings,
      paint: {
        "fill-color": MAP_COLORS.odpFatBox,
        "fill-opacity": 0.12,
      },
    });
  }
  if (!map.getLayer("k2-cad-odp-rings-outline")) {
    map.addLayer({
      id: "k2-cad-odp-rings-outline",
      type: "line",
      source: CAD_SOURCES.odpRings,
      paint: {
        "line-color": MAP_COLORS.odpFatBox,
        "line-width": 1.5,
        "line-dasharray": [3, 2],
        "line-opacity": 0.75,
      },
    });
  }

  // Draft Features
  if (!map.getSource(CAD_SOURCES.draft)) {
    map.addSource(CAD_SOURCES.draft, { type: "geojson", data: EMPTY_FC });
  }
  if (!map.getLayer("k2-cad-draft-zones-fill")) {
    map.addLayer({
      id: "k2-cad-draft-zones-fill",
      type: "fill",
      source: CAD_SOURCES.draft,
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: {
        "fill-color": ["coalesce", ["get", "fillColor"], "#38bdf8"],
        "fill-opacity": ["case", ["boolean", ["get", "selected"], false], 0.3, 0.16],
      },
    });
  }
  if (!map.getLayer("k2-cad-draft-zones-outline")) {
    map.addLayer({
      id: "k2-cad-draft-zones-outline",
      type: "line",
      source: CAD_SOURCES.draft,
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: {
        "line-color": ["coalesce", ["get", "fillColor"], "#38bdf8"],
        "line-width": ["case", ["boolean", ["get", "selected"], false], 3.5, 2],
        "line-dasharray": [3, 2],
      },
    });
  }
  if (!map.getLayer("k2-cad-draft-lines")) {
    map.addLayer({
      id: "k2-cad-draft-lines",
      type: "line",
      source: CAD_SOURCES.draft,
      filter: ["==", ["geometry-type"], "LineString"],
      paint: {
        "line-color": [
          "match",
          ["get", "cableTier"],
          "feeder", MAP_COLORS.backboneCable,
          "drop", MAP_COLORS.dropCable,
          "move_vector", "#f59e0b",
          MAP_COLORS.distributionCable,
        ],
        "line-width": ["case", ["boolean", ["get", "selected"], false], 5, 3.5],
        "line-dasharray": [2, 1],
      },
    });
  }
  if (!map.getLayer("k2-cad-draft-points")) {
    map.addLayer({
      id: "k2-cad-draft-points",
      type: "circle",
      source: CAD_SOURCES.draft,
      filter: ["==", ["geometry-type"], "Point"],
      paint: {
        "circle-radius": ["case", ["boolean", ["get", "selected"], false], 8, 6],
        "circle-color": [
          "match",
          ["get", "kind"],
          "pop", MAP_COLORS.popSite,
          "odc", MAP_COLORS.odcClosure,
          "odp", MAP_COLORS.odpFatBox,
          "pole", MAP_COLORS.pole,
          "closure", MAP_COLORS.jointClosure,
          "split", MAP_COLORS.jointClosure,
          "move", "#f59e0b",
          "annotation", MAP_COLORS.annotationPin,
          "homepass", MAP_COLORS.homepass,
          "#38bdf8",
        ],
        "circle-stroke-width": 2,
        "circle-stroke-color": "#ffffff",
      },
    });
  }

  attachInteractiveOverlayLayers(map);
}

function attachInteractiveOverlayLayers(map: maplibregl.Map) {
  // Rubberband & Magnetic Snap Ring
  if (!map.getSource(CAD_SOURCES.rubberband)) {
    map.addSource(CAD_SOURCES.rubberband, { type: "geojson", data: EMPTY_FC });
  }
  if (!map.getLayer("k2-cad-rubberband-line")) {
    map.addLayer({
      id: "k2-cad-rubberband-line",
      type: "line",
      source: CAD_SOURCES.rubberband,
      filter: ["==", ["geometry-type"], "LineString"],
      paint: { "line-color": "#38bdf8", "line-width": 2.5, "line-dasharray": [4, 3] },
    });
  }
  if (!map.getLayer("k2-cad-snap-ring")) {
    map.addLayer({
      id: "k2-cad-snap-ring",
      type: "circle",
      source: CAD_SOURCES.rubberband,
      filter: ["==", ["geometry-type"], "Point"],
      paint: {
        "circle-radius": 12,
        "circle-color": "rgba(56, 189, 248, 0.22)",
        "circle-stroke-width": 2.5,
        "circle-stroke-color": "#38bdf8",
      },
    });
  }

  // Vertex & Midpoint Edit Handles
  if (!map.getSource(CAD_SOURCES.handles)) {
    map.addSource(CAD_SOURCES.handles, { type: "geojson", data: EMPTY_FC });
  }
  if (!map.getLayer("k2-cad-midpoints")) {
    map.addLayer({
      id: "k2-cad-midpoints",
      type: "circle",
      source: CAD_SOURCES.handles,
      filter: ["==", ["get", "handleType"], "midpoint"],
      paint: {
        "circle-radius": 5,
        "circle-color": "#ffffff",
        "circle-opacity": 0.65,
        "circle-stroke-width": 1.5,
        "circle-stroke-color": "#38bdf8",
      },
    });
  }
  if (!map.getLayer("k2-cad-vertices")) {
    map.addLayer({
      id: "k2-cad-vertices",
      type: "circle",
      source: CAD_SOURCES.handles,
      filter: ["==", ["get", "handleType"], "vertex"],
      paint: {
        "circle-radius": 6.5,
        "circle-color": "#ffffff",
        "circle-stroke-width": 2.5,
        "circle-stroke-color": "#0284c7",
      },
    });
  }

  // Measure Ruler
  if (!map.getSource(CAD_SOURCES.measure)) {
    map.addSource(CAD_SOURCES.measure, { type: "geojson", data: EMPTY_FC });
  }
  if (!map.getLayer("k2-cad-measure-line")) {
    map.addLayer({
      id: "k2-cad-measure-line",
      type: "line",
      source: CAD_SOURCES.measure,
      filter: ["==", ["geometry-type"], "LineString"],
      paint: { "line-color": "#f59e0b", "line-width": 2.5, "line-dasharray": [3, 2] },
    });
  }
  if (!map.getLayer("k2-cad-measure-fill")) {
    map.addLayer({
      id: "k2-cad-measure-fill",
      type: "fill",
      source: CAD_SOURCES.measure,
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "fill-color": "#f59e0b", "fill-opacity": 0.22, "fill-outline-color": "#f59e0b" },
    });
  }
  if (!map.getLayer("k2-cad-measure-points")) {
    map.addLayer({
      id: "k2-cad-measure-points",
      type: "circle",
      source: CAD_SOURCES.measure,
      filter: ["==", ["geometry-type"], "Point"],
      paint: { "circle-radius": 4.5, "circle-color": "#f59e0b", "circle-stroke-width": 1.5, "circle-stroke-color": "#ffffff" },
    });
  }

  // Reference Overlay (read-only KML/GeoJSON/Shapefile)
  if (!map.getSource(CAD_SOURCES.overlay)) {
    map.addSource(CAD_SOURCES.overlay, { type: "geojson", data: EMPTY_FC });
  }
  if (!map.getLayer("k2-cad-overlay-fill")) {
    map.addLayer({
      id: "k2-cad-overlay-fill",
      type: "fill",
      source: CAD_SOURCES.overlay,
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "fill-color": "#a855f7", "fill-opacity": 0.14 },
    });
  }
  if (!map.getLayer("k2-cad-overlay-line")) {
    map.addLayer({
      id: "k2-cad-overlay-line",
      type: "line",
      source: CAD_SOURCES.overlay,
      filter: ["==", ["geometry-type"], "LineString"],
      paint: { "line-color": "#a855f7", "line-width": 2, "line-dasharray": [4, 2] },
    });
  }
  if (!map.getLayer("k2-cad-overlay-point")) {
    map.addLayer({
      id: "k2-cad-overlay-point",
      type: "circle",
      source: CAD_SOURCES.overlay,
      filter: ["==", ["geometry-type"], "Point"],
      paint: { "circle-radius": 4.5, "circle-color": "#a855f7", "circle-opacity": 0.85, "circle-stroke-width": 1.5, "circle-stroke-color": "#ffffff" },
    });
  }
}

export function applyMvtLayerVisibility(map: maplibregl.Map | null, layers: MvtLayerToggleState) {
  if (!map || !map.isStyleLoaded()) return;
  const mapping: Array<[keyof MvtLayerToggleState, string]> = [
    ["cables", FTTH_VECTOR_LAYERS.cables.id],
    ["pop", FTTH_VECTOR_LAYERS.pop.id],
    ["olt", FTTH_VECTOR_LAYERS.olt.id],
    ["odc", FTTH_VECTOR_LAYERS.odc.id],
    ["odp", FTTH_VECTOR_LAYERS.odp.id],
    ["pole", FTTH_VECTOR_LAYERS.pole.id],
    ["closure", FTTH_VECTOR_LAYERS.closure.id],
    ["homepass", FTTH_VECTOR_LAYERS.homepass.id],
    ["customer", FTTH_VECTOR_LAYERS.customer.id],
  ];
  for (const [key, layerId] of mapping) {
    if (map.getLayer(layerId)) {
      map.setLayoutProperty(layerId, "visibility", layers[key] ? "visible" : "none");
    }
  }
  const zonesVis = layers.zones ? "visible" : "none";
  if (map.getLayer("ftth-zones-fill")) map.setLayoutProperty("ftth-zones-fill", "visibility", zonesVis);
  if (map.getLayer("ftth-zones-outline")) map.setLayoutProperty("ftth-zones-outline", "visibility", zonesVis);
  if (map.getLayer("ftth-annotations")) map.setLayoutProperty("ftth-annotations", "visibility", layers.annotations ? "visible" : "none");
}

export function findMagneticSnapTarget(
  map: maplibregl.Map,
  point: maplibregl.Point,
  draftItems: CadDraftItem[],
  radiusPx = 15
): SnapTarget | null {
  // 1. Check drafted nodes first (highest priority for fresh topology linking)
  let best: SnapTarget | null = null;
  let bestDist = radiusPx;

  for (const item of draftItems) {
    if (item.kind === "cable" || item.kind === "move" || item.kind === "split" || item.kind === "zone") continue;
    const projected = map.project(item.coordinates);
    const dist = Math.hypot(projected.x - point.x, projected.y - point.y);
    if (dist <= bestDist) {
      bestDist = dist;
      best = {
        coordinates: item.coordinates,
        id: item.id,
        code: item.code,
        assetType: item.kind.toUpperCase(),
        source: "draft",
      };
    }
  }
  if (best) return best;

  // 2. Query rendered live MVT features within pixel bbox
  const existingLayers = MVT_SNAP_LAYER_IDS.filter((id) => Boolean(map.getLayer(id)));
  if (existingLayers.length === 0) return null;

  const bbox: [maplibregl.PointLike, maplibregl.PointLike] = [
    [point.x - radiusPx, point.y - radiusPx],
    [point.x + radiusPx, point.y + radiusPx],
  ];
  const features = map.queryRenderedFeatures(bbox, { layers: existingLayers });
  for (const f of features) {
    if (f.geometry.type !== "Point") continue;
    const coords = f.geometry.coordinates as [number, number];
    const projected = map.project(coords);
    const dist = Math.hypot(projected.x - point.x, projected.y - point.y);
    if (dist <= bestDist) {
      bestDist = dist;
      const props = (f.properties || {}) as Record<string, unknown>;
      best = {
        coordinates: [Number(coords[0].toFixed(6)), Number(coords[1].toFixed(6))],
        id: props.id ? String(props.id) : undefined,
        code: String(props.code || props.name || props.node_type || "NODE"),
        assetType: String(props.node_type || "NODE"),
        source: "mvt",
      };
    }
  }
  return best;
}

export function findLiveMvtPointAtClick(
  map: maplibregl.Map,
  point: maplibregl.Point,
  radiusPx = 12
): RedlinePickTarget | null {
  const candidateLayers = ["ftth-annotations", ...MVT_SNAP_LAYER_IDS, FTTH_VECTOR_LAYERS.customer.id].filter((id) => Boolean(map.getLayer(id)));
  if (candidateLayers.length === 0) return null;
  const bbox: [maplibregl.PointLike, maplibregl.PointLike] = [
    [point.x - radiusPx, point.y - radiusPx],
    [point.x + radiusPx, point.y + radiusPx],
  ];
  const features = map.queryRenderedFeatures(bbox, { layers: candidateLayers });
  for (const f of features) {
    if (f.geometry.type !== "Point") continue;
    const props = (f.properties || {}) as Record<string, unknown>;
    const assetId = props.id ? String(props.id) : "";
    const isAnnotation = f.layer?.id === "ftth-annotations" || (Boolean(props.category) && !props.node_type);
    const assetType = isAnnotation ? "ANNOTATION" : props.node_type ? String(props.node_type).toUpperCase() : "";
    if (!assetId || !assetType) continue;
    const coords = f.geometry.coordinates as [number, number];
    return {
      assetId,
      assetType,
      code: String(props.code || props.name || props.title || assetType),
      oldCoords: [Number(coords[0].toFixed(6)), Number(coords[1].toFixed(6))],
    };
  }
  return null;
}

export function findLiveMvtCableAtClick(
  map: maplibregl.Map,
  point: maplibregl.Point,
  radiusPx = 10
): { cableId: string; cableCode: string } | null {
  const layerId = FTTH_VECTOR_LAYERS.cables.id;
  if (!map.getLayer(layerId)) return null;
  const bbox: [maplibregl.PointLike, maplibregl.PointLike] = [
    [point.x - radiusPx, point.y - radiusPx],
    [point.x + radiusPx, point.y + radiusPx],
  ];
  const features = map.queryRenderedFeatures(bbox, { layers: [layerId] });
  for (const f of features) {
    const props = (f.properties || {}) as Record<string, unknown>;
    const cableId = props.id ? String(props.id) : "";
    if (!cableId) continue;
    return {
      cableId,
      cableCode: String(props.code || "CABLE"),
    };
  }
  return null;
}

export function findLiveAssetAtClick(
  map: maplibregl.Map,
  point: maplibregl.Point
): LiveAssetSelection | null {
  const pt = findLiveMvtPointAtClick(map, point, 12);
  if (pt) {
    return { assetId: pt.assetId, assetType: pt.assetType, code: pt.code, coordinates: pt.oldCoords };
  }
  const cable = findLiveMvtCableAtClick(map, point, 10);
  if (cable) {
    return { assetId: cable.cableId, assetType: "CABLE", code: cable.cableCode };
  }
  if (map.getLayer("ftth-zones-fill")) {
    const zFeat = map.queryRenderedFeatures(point, { layers: ["ftth-zones-fill"] })[0];
    const props = (zFeat?.properties || {}) as Record<string, unknown>;
    const zoneId = props.id ? String(props.id) : "";
    if (zoneId) {
      return { assetId: zoneId, assetType: "ZONE", code: String(props.code || props.name || "ZONE") };
    }
  }
  return null;
}

export function refreshMvtSourceTiles(map: maplibregl.Map | null, projectId: string) {
  mvtCacheVersion = Date.now();
  const mvtSrc = map?.getSource("martin-mvt") as
    | (maplibregl.VectorTileSource & { setTiles?: (tiles: string[]) => void; reload?: () => void })
    | undefined;
  if (!mvtSrc) return;
  if (typeof mvtSrc.setTiles === "function") {
    mvtSrc.setTiles(buildVersionedMvtTiles(projectId));
  }
  if (typeof mvtSrc.reload === "function") {
    mvtSrc.reload();
  }
  map?.triggerRepaint();
}
