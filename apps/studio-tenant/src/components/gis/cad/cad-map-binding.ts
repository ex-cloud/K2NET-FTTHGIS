import type * as React from "react";
import { maplibregl, getBasemapStyle, type BasemapMode } from "@k2net/map";
import { getApiAuthToken, getImpersonationSessionId } from "../../../lib/api-client";
import { extractTenantSlug } from "../../../lib/keycloak-config";
import {
  defaultNodePrefix,
  isCableTool,
  isNodeTool,
  polylineLengthMeters,
} from "./cad-geometry";
import {
  attachMvtAndCadLayers,
  CAD_INTERACTIVE_LAYERS,
  findLiveMvtCableAtClick,
  findLiveMvtPointAtClick,
  findMagneticSnapTarget,
} from "./cad-map-layers";
import type { MvtLayerToggleState } from "./CadStudioControls";
import type {
  CadDraftItem,
  CadDraftNode,
  CadTool,
  PendingRedlineMove,
  PendingSplitCable,
  RedlinePickTarget,
  SnapTarget,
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
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveLine: React.Dispatch<React.SetStateAction<[number, number][]>>;
  setActiveLineStartSnap: React.Dispatch<React.SetStateAction<SnapTarget | null>>;
  setMeasurePoints: React.Dispatch<React.SetStateAction<[number, number][]>>;
  setRedlineTarget: React.Dispatch<React.SetStateAction<RedlinePickTarget | null>>;
  setPendingRedline: React.Dispatch<React.SetStateAction<PendingRedlineMove | null>>;
  setPendingSplit: React.Dispatch<React.SetStateAction<PendingSplitCable | null>>;
  commitSnapshot: (next: CadDraftItem[]) => void;
  finishCurrentLine: (endSnap?: SnapTarget | null) => void;
  onViewportChange?: (vp: { lng: number; lat: number; zoom: number }) => void;
}

function buildNewCadNode(tool: CadDraftNode["kind"], pt: [number, number], snap: SnapTarget | null): CadDraftNode {
  const suffix = String(Date.now()).slice(-4);
  const code = `${defaultNodePrefix(tool)}-${suffix}`;
  return {
    id: `cad-${tool}-${Date.now()}`,
    kind: tool,
    code,
    name: code,
    coordinates: pt,
    parentRefId: snap?.id,
    parentRefCode: snap?.code,
    capacity: tool === "odc" ? 48 : undefined,
    totalPort: tool === "odp" ? 16 : undefined,
    ownershipType: tool === "pole" ? "OWN" : undefined,
    heightMeters: tool === "pole" ? 7 : undefined,
    closureType: tool === "closure" ? "DOME" : undefined,
    coreCapacity: tool === "closure" ? 48 : undefined,
    buildingType: tool === "homepass" ? "RESIDENTIAL" : undefined,
  };
}

function handleSelectClick(
  map: maplibregl.Map,
  point: maplibregl.Point,
  draftItems: CadDraftItem[],
  commitSnapshot: (next: CadDraftItem[]) => void,
  setSelectedId: (id: string | null) => void
) {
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
        if (item.id !== itemId || item.kind !== "cable") return item;
        const nextCoords = [...item.coordinates.slice(0, afterIdx + 1), cleanPt, ...item.coordinates.slice(afterIdx + 1)];
        return { ...item, coordinates: nextCoords, lengthMeters: polylineLengthMeters(nextCoords) };
      })
    );
    return;
  }
  const availLayers = CAD_INTERACTIVE_LAYERS.filter((id) => Boolean(map.getLayer(id)));
  const hit = availLayers.length > 0 ? map.queryRenderedFeatures(point, { layers: availLayers })[0] : undefined;
  const hitId = hit?.properties?.id ? String(hit.properties.id) : null;
  setSelectedId(hitId && !hitId.startsWith("__") ? hitId : null);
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

  const map = new maplibregl.Map({
    container,
    style: getBasemapStyle({ mode: initialBasemap }),
    center,
    zoom,
    doubleClickZoom: false,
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
    if (dragStateRef.current) {
      const { itemId, vertexIndex } = dragStateRef.current;
      callbacks.setDraftItems((prev) =>
        prev.map((item) => {
          if (item.id !== itemId) return item;
          if (item.kind === "cable") {
            const nextCoords = item.coordinates.map((c, idx) => (idx === vertexIndex ? pt : c));
            return { ...item, coordinates: nextCoords, lengthMeters: polylineLengthMeters(nextCoords) };
          }
          return { ...item, coordinates: pt };
        })
      );
      return;
    }
    const shouldSnap = refs.snapEnabledRef.current && (isCableTool(refs.toolRef.current) || isNodeTool(refs.toolRef.current));
    callbacks.setSnapTarget(shouldSnap ? findMagneticSnapTarget(map, e.point, refs.draftRef.current) : null);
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

  map.on("mouseup", () => {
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
    if (tool === "pan") return;
    if (tool === "select") {
      handleSelectClick(map, e.point, refs.draftRef.current, callbacks.commitSnapshot, callbacks.setSelectedId);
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
    if (tool === "measure") {
      callbacks.setMeasurePoints((prev) => [...prev, rawPt]);
      return;
    }
    const snap = refs.snapEnabledRef.current ? findMagneticSnapTarget(map, e.point, refs.draftRef.current) : null;
    const pt = snap ? snap.coordinates : rawPt;
    if (isNodeTool(tool)) {
      const node = buildNewCadNode(tool, pt, snap);
      callbacks.commitSnapshot([...refs.draftRef.current, node]);
      callbacks.setSelectedId(node.id);
      return;
    }
    if (refs.activeLineRef.current.length === 0) callbacks.setActiveLineStartSnap(snap);
    callbacks.setActiveLine((prev) => [...prev, pt]);
  });

  map.on("dblclick", (e) => {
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
