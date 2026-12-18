import type * as React from "react";
import { maplibregl, getBasemapStyle, type BasemapMode } from "@k2net/map";
import { getApiAuthToken, getImpersonationSessionId } from "../../../lib/api-client";
import { extractTenantSlug } from "../../../lib/keycloak-config";
import {
  buildCircleRing,
  buildRectangleRing,
  defaultNodePrefix,
  isCableTool,
  isItemInBounds,
  isNodeTool,
  polygonAreaSqm,
  polygonPerimeterMeters,
  polylineLengthMeters,
} from "./cad-geometry";
import {
  attachMvtAndCadLayers,
  CAD_INTERACTIVE_LAYERS,
  findLiveAssetAtClick,
  findLiveMvtCableAtClick,
  findLiveMvtPointAtClick,
  findMagneticSnapTarget,
} from "./cad-map-layers";
import { syncAttachedCableEndpoints } from "./cad-transform";
import type { MvtLayerToggleState } from "./CadStudioControls";
import {
  isValidLogicalParent,
  type CadDraftItem,
  type CadDraftNode,
  type CadTool,
  type LiveAssetSelection,
  type PendingRedlineMove,
  type PendingSplitCable,
  type RedlinePickTarget,
  type ScreenSelectionBox,
  type SnapTarget,
} from "./cad-types";

interface CadMapRefs {
  toolRef: React.MutableRefObject<CadTool>;
  snapEnabledRef: React.MutableRefObject<boolean>;
  draftRef: React.MutableRefObject<CadDraftItem[]>;
  activeLineRef: React.MutableRefObject<[number, number][]>;
  layersRef: React.MutableRefObject<MvtLayerToggleState>;
  redlineTargetRef: React.MutableRefObject<RedlinePickTarget | null>;
}

interface CadMapCallbacks {
  setStyleVersion: React.Dispatch<React.SetStateAction<number>>;
  setCursorCoord: React.Dispatch<React.SetStateAction<[number, number] | null>>;
  setSnapTarget: React.Dispatch<React.SetStateAction<SnapTarget | null>>;
  setDraftItems: React.Dispatch<React.SetStateAction<CadDraftItem[]>>;
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
  onSelectLiveAsset?: (asset: LiveAssetSelection | null) => void;
  setSelectionBox: React.Dispatch<React.SetStateAction<ScreenSelectionBox | null>>;
  setActiveLine: React.Dispatch<React.SetStateAction<[number, number][]>>;
  setActiveLineStartSnap: React.Dispatch<React.SetStateAction<SnapTarget | null>>;
  setMeasurePoints: React.Dispatch<React.SetStateAction<[number, number][]>>;
  setRedlineTarget: React.Dispatch<React.SetStateAction<RedlinePickTarget | null>>;
  setPendingRedline: React.Dispatch<React.SetStateAction<PendingRedlineMove | null>>;
  setPendingSplit: React.Dispatch<React.SetStateAction<PendingSplitCable | null>>;
  commitSnapshot: (next: CadDraftItem[]) => void;
  finishCurrentLine: (endSnap?: SnapTarget | null) => void;
  finishPolygonShape: (ring: [number, number][]) => void;
  onViewportChange?: (vp: { lng: number; lat: number; zoom: number }) => void;
}

function buildNewCadNode(tool: CadDraftNode["kind"], pt: [number, number], snap: SnapTarget | null): CadDraftNode {
  const suffix = String(Date.now()).slice(-4);
  const code = `${defaultNodePrefix(tool)}-${suffix}`;
  const isLogicalParent = Boolean(snap && isValidLogicalParent(tool, snap.assetType));
  return {
    id: `cad-${tool}-${Date.now()}`,
    kind: tool,
    code,
    name: code,
    coordinates: pt,
    parentRefId: isLogicalParent && snap ? snap.id : undefined,
    parentRefCode: isLogicalParent && snap ? snap.code : undefined,
    notes: snap && !isLogicalParent ? `Snapped at ${snap.code} (${snap.assetType})` : undefined,
    capacity: tool === "odc" ? 48 : undefined,
    totalPort: tool === "odp" ? 16 : undefined,
    ownershipType: tool === "pole" ? "OWN" : undefined,
    heightMeters: tool === "pole" ? 7 : undefined,
    closureType: tool === "closure" ? "DOME" : undefined,
    coreCapacity: tool === "closure" ? 48 : undefined,
    buildingType: tool === "homepass" ? "RESIDENTIAL" : undefined,
  };
}

function handleSelectClick(opts: {
  map: maplibregl.Map;
  point: maplibregl.Point;
  shiftKey: boolean;
  draftItems: CadDraftItem[];
  commitSnapshot: (next: CadDraftItem[]) => void;
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
  onSelectLiveAsset?: (asset: LiveAssetSelection | null) => void;
}) {
  const { map, point, shiftKey, draftItems, commitSnapshot, setSelectedIds, onSelectLiveAsset } = opts;
  const midHit = map.getLayer("k2-cad-midpoints")
    ? map.queryRenderedFeatures(point, { layers: ["k2-cad-midpoints"] })[0]
    : undefined;
  if (midHit?.properties?.itemId != null && midHit.geometry.type === "Point") {
    const itemId = String(midHit.properties.itemId);
    const afterIdx = Number(midHit.properties.insertAfterIndex);
    const pt = midHit.geometry.coordinates as [number, number];
    const cleanPt: [number, number] = [Number(pt[0].toFixed(6)), Number(pt[1].toFixed(6))];
    commitSnapshot(
      draftItems.map((item) => {
        if (item.id !== itemId) return item;
        if (item.kind === "cable") {
          const nextCoords = [...item.coordinates.slice(0, afterIdx + 1), cleanPt, ...item.coordinates.slice(afterIdx + 1)];
          return { ...item, coordinates: nextCoords, lengthMeters: polylineLengthMeters(nextCoords) };
        }
        if (item.kind === "zone") {
          const nextCoords = [...item.coordinates.slice(0, afterIdx + 1), cleanPt, ...item.coordinates.slice(afterIdx + 1)];
          return { ...item, coordinates: nextCoords, areaSqm: polygonAreaSqm(nextCoords), perimeterM: polygonPerimeterMeters(nextCoords) };
        }
        return item;
      })
    );
    return;
  }
  const availLayers = CAD_INTERACTIVE_LAYERS.filter((id) => Boolean(map.getLayer(id)));
  const hit = availLayers.length > 0 ? map.queryRenderedFeatures(point, { layers: availLayers })[0] : undefined;
  const hitId = hit?.properties?.id ? String(hit.properties.id) : null;
  if (!hitId || hitId.startsWith("__")) {
    if (!shiftKey) {
      setSelectedIds([]);
      onSelectLiveAsset?.(findLiveAssetAtClick(map, point));
    }
    return;
  }
  onSelectLiveAsset?.(null);
  if (shiftKey) {
    setSelectedIds((prev) => (prev.includes(hitId) ? prev.filter((x) => x !== hitId) : [...prev, hitId]));
  } else {
    setSelectedIds([hitId]);
  }
}

function buildNewAnnotation(rawPt: [number, number]) {
  const code = `NOTE-${String(Date.now()).slice(-4)}`;
  return { id: `cad-ann-${Date.now()}`, kind: "annotation" as const, code, title: code, category: "SURVEY_NOTE" as const, coordinates: rawPt };
}

function applyDraftVertexDrag(
  prev: CadDraftItem[],
  itemId: string,
  vertexIndex: number,
  pt: [number, number]
): CadDraftItem[] {
  let draggedPoint = false;
  const next = prev.map((item) => {
    if (item.id !== itemId) return item;
    if (item.kind === "cable") {
      const nextCoords = item.coordinates.map((c, idx) => (idx === vertexIndex ? pt : c));
      return { ...item, coordinates: nextCoords, lengthMeters: polylineLengthMeters(nextCoords) };
    }
    if (item.kind === "zone") {
      const nextCoords = item.coordinates.map((c, idx) => (idx === vertexIndex ? pt : c));
      return { ...item, coordinates: nextCoords, areaSqm: polygonAreaSqm(nextCoords), perimeterM: polygonPerimeterMeters(nextCoords) };
    }
    draggedPoint = true;
    return { ...item, coordinates: pt };
  });
  return draggedPoint ? syncAttachedCableEndpoints(next, new Set([itemId])) : next;
}

export function createCadMapInstance({
  container,
  projectId,
  center,
  zoom,
  initialBasemap,
  refs,
  callbacks,
}: {
  container: HTMLDivElement;
  projectId: string;
  center: [number, number];
  zoom: number;
  initialBasemap: BasemapMode;
  refs: CadMapRefs;
  callbacks: CadMapCallbacks;
}): maplibregl.Map {
  const dragStateRef: { current: { itemId: string; vertexIndex: number } | null } = { current: null };
  const boxStartRef: { current: { x: number; y: number } | null } = { current: null };

  const map = new maplibregl.Map({
    container,
    style: getBasemapStyle({ mode: initialBasemap }),
    center,
    zoom,
    doubleClickZoom: false,
    canvasContextAttributes: { preserveDrawingBuffer: true },
    transformRequest: (url) => {
      const isSameOrigin = url.startsWith("/") || (typeof window !== "undefined" && url.startsWith(window.location.origin));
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

  map.on("style.load", () => {
    attachMvtAndCadLayers(map, projectId, refs.layersRef.current);
    callbacks.setStyleVersion((v) => v + 1);
  });

  map.on("mousemove", (e) => {
    const pt: [number, number] = [Number(e.lngLat.lng.toFixed(6)), Number(e.lngLat.lat.toFixed(6))];
    callbacks.setCursorCoord(pt);
    if (boxStartRef.current) {
      callbacks.setSelectionBox({ x1: boxStartRef.current.x, y1: boxStartRef.current.y, x2: e.point.x, y2: e.point.y });
      return;
    }
    if (dragStateRef.current) {
      const { itemId, vertexIndex } = dragStateRef.current;
      callbacks.setDraftItems((prev) => applyDraftVertexDrag(prev, itemId, vertexIndex, pt));
      return;
    }
    const shouldSnap = refs.snapEnabledRef.current && (isCableTool(refs.toolRef.current) || isNodeTool(refs.toolRef.current));
    callbacks.setSnapTarget(shouldSnap ? findMagneticSnapTarget(map, e.point, refs.draftRef.current) : null);
  });

  map.on("mousedown", (e) => {
    if (refs.toolRef.current === "box_select" && e.originalEvent.button === 0) {
      e.preventDefault();
      map.dragPan.disable();
      boxStartRef.current = { x: e.point.x, y: e.point.y };
      callbacks.setSelectionBox({ x1: e.point.x, y1: e.point.y, x2: e.point.x, y2: e.point.y });
    }
  });

  map.on("mousedown", "k2-cad-vertices", (e) => {
    if (refs.toolRef.current !== "select") return;
    const feat = e.features?.[0];
    const itemId = feat?.properties?.itemId ? String(feat.properties.itemId) : null;
    if (!itemId) return;
    e.preventDefault();
    map.dragPan.disable();
    dragStateRef.current = { itemId, vertexIndex: Number(feat?.properties?.vertexIndex ?? 0) };
  });

  map.on("mouseup", (e) => {
    if (boxStartRef.current) {
      const start = boxStartRef.current;
      boxStartRef.current = null;
      map.dragPan.enable();
      callbacks.setSelectionBox(null);
      if (Math.hypot(e.point.x - start.x, e.point.y - start.y) > 4) {
        const sw = map.unproject([Math.min(start.x, e.point.x), Math.max(start.y, e.point.y)]);
        const ne = map.unproject([Math.max(start.x, e.point.x), Math.min(start.y, e.point.y)]);
        const matched = refs.draftRef.current
          .filter((item) => isItemInBounds(item, sw.lng, sw.lat, ne.lng, ne.lat))
          .map((item) => item.id);
        callbacks.setSelectedIds(matched);
      }
    }
    if (dragStateRef.current) {
      dragStateRef.current = null;
      map.dragPan.enable();
    }
  });

  map.on("contextmenu", "k2-cad-vertices", (e) => {
    if (refs.toolRef.current !== "select") return;
    const feat = e.features?.[0];
    const itemId = feat?.properties?.itemId ? String(feat.properties.itemId) : null;
    const vertexIndex = Number(feat?.properties?.vertexIndex ?? -1);
    if (!itemId || vertexIndex < 0) return;
    e.preventDefault();
    const target = refs.draftRef.current.find((i) => i.id === itemId);
    if (!target || target.kind !== "cable" || target.coordinates.length <= 2) return;
    const nextCoords = target.coordinates.filter((_, idx) => idx !== vertexIndex);
    callbacks.commitSnapshot(
      refs.draftRef.current.map((i) => (i.id === itemId ? { ...target, coordinates: nextCoords, lengthMeters: polylineLengthMeters(nextCoords) } : i))
    );
  });

  map.on("click", (e) => {
    const tool = refs.toolRef.current;
    if (tool === "pan" || tool === "box_select") return;
    if (tool === "select") {
      handleSelectClick({ map, point: e.point, shiftKey: e.originalEvent.shiftKey, draftItems: refs.draftRef.current, commitSnapshot: callbacks.commitSnapshot, setSelectedIds: callbacks.setSelectedIds, onSelectLiveAsset: callbacks.onSelectLiveAsset });
      return;
    }
    const rawPt: [number, number] = [Number(e.lngLat.lng.toFixed(6)), Number(e.lngLat.lat.toFixed(6))];
    if (tool === "redline") {
      if (!refs.redlineTargetRef.current) {
        const picked = findLiveMvtPointAtClick(map, e.point);
        if (picked) callbacks.setRedlineTarget(picked);
      } else {
        callbacks.setPendingRedline({ target: refs.redlineTargetRef.current, newCoords: rawPt });
      }
      return;
    }
    if (tool === "split") {
      const hitCable = findLiveMvtCableAtClick(map, e.point);
      if (hitCable) {
        callbacks.setPendingSplit({ cableId: hitCable.cableId, cableCode: hitCable.cableCode, splitCoords: rawPt });
      }
      return;
    }
    if (tool === "measure" || tool === "measure_area") { callbacks.setMeasurePoints((prev) => [...prev, rawPt]); return; }
    if (tool === "annotation") { const ann = buildNewAnnotation(rawPt); callbacks.commitSnapshot([...refs.draftRef.current, ann]); callbacks.setSelectedIds([ann.id]); return; }
    if (tool === "rectangle" || tool === "circle") {
      if (refs.activeLineRef.current.length === 0) {
        callbacks.setActiveLine([rawPt]);
      } else {
        const anchor = refs.activeLineRef.current[0];
        const ring = tool === "rectangle" ? buildRectangleRing(anchor, rawPt) : buildCircleRing(anchor, rawPt);
        callbacks.setActiveLine([]);
        callbacks.finishPolygonShape(ring);
      }
      return;
    }
    if (tool === "polygon") {
      callbacks.setActiveLine((prev) => [...prev, rawPt]);
      return;
    }
    const snap = refs.snapEnabledRef.current ? findMagneticSnapTarget(map, e.point, refs.draftRef.current) : null;
    const pt = snap ? snap.coordinates : rawPt;
    if (isNodeTool(tool)) {
      const node = buildNewCadNode(tool, pt, snap);
      callbacks.commitSnapshot([...refs.draftRef.current, node]);
      callbacks.setSelectedIds([node.id]);
      return;
    }
    if (refs.activeLineRef.current.length === 0) callbacks.setActiveLineStartSnap(snap);
    callbacks.setActiveLine((prev) => [...prev, pt]);
  });

  map.on("dblclick", (e) => {
    if (refs.toolRef.current === "polygon" && refs.activeLineRef.current.length >= 3) {
      e.preventDefault();
      callbacks.finishPolygonShape(refs.activeLineRef.current);
      callbacks.setActiveLine([]);
      return;
    }
    if (isCableTool(refs.toolRef.current) && refs.activeLineRef.current.length >= 2) {
      e.preventDefault();
      const snap = refs.snapEnabledRef.current ? findMagneticSnapTarget(map, e.point, refs.draftRef.current) : null;
      callbacks.finishCurrentLine(snap);
    }
  });

  map.on("moveend", () => {
    if (callbacks.onViewportChange) {
      const c = map.getCenter();
      callbacks.onViewportChange({ lng: c.lng, lat: c.lat, zoom: map.getZoom() });
    }
  });

  return map;
}
