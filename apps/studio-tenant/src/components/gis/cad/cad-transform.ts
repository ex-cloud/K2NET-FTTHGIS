import { cableSpecForTier, haversineMeters, isPointInPolygon, polylineLengthMeters } from "./cad-geometry";
import { isCadDraftNode, type CadDraftCable, type CadDraftItem, type CadDraftNode } from "./cad-types";

const METERS_PER_DEG_LAT = 111_320;

function metersPerDegLng(lat: number): number {
  return METERS_PER_DEG_LAT * Math.max(0.05, Math.cos((lat * Math.PI) / 180));
}

function allCoordsOfItem(item: CadDraftItem): [number, number][] {
  if (item.kind === "cable" || item.kind === "zone") return item.coordinates;
  return [item.coordinates];
}

function mapItemCoords(item: CadDraftItem, fn: (c: [number, number]) => [number, number]): CadDraftItem {
  if (item.kind === "cable") {
    const coordinates = item.coordinates.map(fn);
    return { ...item, coordinates, lengthMeters: polylineLengthMeters(coordinates) };
  }
  if (item.kind === "zone") {
    return { ...item, coordinates: item.coordinates.map(fn) };
  }
  return { ...item, coordinates: fn(item.coordinates) } as CadDraftItem;
}

export function computeSelectionCentroid(items: CadDraftItem[]): [number, number] | null {
  let sumLng = 0;
  let sumLat = 0;
  let count = 0;
  for (const item of items) {
    for (const [lng, lat] of allCoordsOfItem(item)) {
      sumLng += lng;
      sumLat += lat;
      count++;
    }
  }
  return count > 0 ? [sumLng / count, sumLat / count] : null;
}

function coordsDiffer(a: [number, number], b: [number, number]): boolean {
  return a[0] !== b[0] || a[1] !== b[1];
}

/**
 * Keeps endpoints of drafted cables attached to moved drafted point assets
 * (topological rubber-banding) via `fromRefId` / `toRefId`.
 * When `movedNodeIds` is provided, only endpoints referencing those IDs are synced
 * so dragging a cable vertex independently does not snap it back to a node.
 */
export function syncAttachedCableEndpoints(
  items: CadDraftItem[],
  movedNodeIds?: Set<string>
): CadDraftItem[] {
  const nodeCoords = new Map<string, [number, number]>();
  for (const item of items) {
    if (item.kind === "cable" || item.kind === "zone") continue;
    if (movedNodeIds && !movedNodeIds.has(item.id)) continue;
    nodeCoords.set(item.id, item.coordinates);
  }
  if (nodeCoords.size === 0) return items;

  let anyChanged = false;
  const next = items.map((item) => {
    if (item.kind !== "cable" || item.coordinates.length < 2) return item;
    const fromPt = item.fromRefId ? nodeCoords.get(item.fromRefId) : undefined;
    const toPt = item.toRefId ? nodeCoords.get(item.toRefId) : undefined;
    if (!fromPt && !toPt) return item;

    const lastIdx = item.coordinates.length - 1;
    const updateFrom = Boolean(fromPt && coordsDiffer(item.coordinates[0], fromPt));
    const updateTo = Boolean(toPt && coordsDiffer(item.coordinates[lastIdx], toPt));
    if (!updateFrom && !updateTo) return item;

    anyChanged = true;
    const coords = item.coordinates.slice();
    if (updateFrom && fromPt) coords[0] = [fromPt[0], fromPt[1]];
    if (updateTo && toPt) coords[lastIdx] = [toPt[0], toPt[1]];
    return { ...item, coordinates: coords, lengthMeters: polylineLengthMeters(coords) };
  });
  return anyChanged ? next : items;
}

export function reverseCableItem(cable: CadDraftCable): CadDraftCable {
  return {
    ...cable,
    coordinates: [...cable.coordinates].reverse(),
    fromRefId: cable.toRefId,
    fromRefCode: cable.toRefCode,
    toRefId: cable.fromRefId,
    toRefCode: cable.fromRefCode,
  };
}

/**
 * Computes a parallel offset of a polyline in local meters (positive = right/east side, negative = left/west).
 * Uses normalized mitered segment normals with clamping to avoid spikes on sharp corners.
 */
export function offsetCableItem(cable: CadDraftCable, offsetMeters: number): CadDraftCable {
  const pts = cable.coordinates;
  if (pts.length < 2 || !Number.isFinite(offsetMeters) || offsetMeters === 0) return cable;
  const refLat = pts.reduce((acc, p) => acc + p[1], 0) / pts.length;
  const mLng = metersPerDegLng(refLat);
  const toXY = (c: [number, number]): [number, number] => [c[0] * mLng, c[1] * METERS_PER_DEG_LAT];
  const toLngLat = (p: [number, number]): [number, number] => [p[0] / mLng, p[1] / METERS_PER_DEG_LAT];

  const xy = pts.map(toXY);
  const normals: [number, number][] = [];
  for (let i = 0; i < xy.length - 1; i++) {
    const dx = xy[i + 1][0] - xy[i][0];
    const dy = xy[i + 1][1] - xy[i][1];
    const len = Math.hypot(dx, dy) || 1;
    // Right-hand perpendicular normal
    normals.push([dy / len, -dx / len]);
  }

  const out: [number, number][] = xy.map((p, i) => {
    if (i === 0) {
      return toLngLat([p[0] + normals[0][0] * offsetMeters, p[1] + normals[0][1] * offsetMeters]);
    }
    if (i === xy.length - 1) {
      const n = normals[normals.length - 1];
      return toLngLat([p[0] + n[0] * offsetMeters, p[1] + n[1] * offsetMeters]);
    }
    const n1 = normals[i - 1];
    const n2 = normals[i];
    const mx = n1[0] + n2[0];
    const my = n1[1] + n2[1];
    const mLen = Math.hypot(mx, my);
    if (mLen < 1e-4) {
      return toLngLat([p[0] + n1[0] * offsetMeters, p[1] + n1[1] * offsetMeters]);
    }
    const ux = mx / mLen;
    const uy = my / mLen;
    const dot = Math.max(0.35, ux * n1[0] + uy * n1[1]);
    const dist = Math.min(Math.abs(offsetMeters) * 2.5, Math.abs(offsetMeters) / dot) * Math.sign(offsetMeters);
    return toLngLat([p[0] + ux * dist, p[1] + uy * dist]);
  });

  return {
    ...cable,
    coordinates: out,
    lengthMeters: polylineLengthMeters(out),
  };
}

export function duplicateDraftItems(
  items: CadDraftItem[],
  offsetMeters = 8,
  existingCodes?: Set<string>
): CadDraftItem[] {
  const used = new Set<string>(existingCodes ? Array.from(existingCodes).map((c) => c.toUpperCase()) : []);
  const stamp = Date.now();
  return items.map((item, idx) => {
    const anchor = allCoordsOfItem(item)[0] || [107.6, -6.9];
    const dLng = offsetMeters / metersPerDegLng(anchor[1]);
    const dLat = -offsetMeters / METERS_PER_DEG_LAT;
    const shifted = mapItemCoords(item, ([lng, lat]) => [lng + dLng, lat + dLat]);
    const baseCode = (item.code || "ITEM").replace(/-\d+$/, "");
    let seq = 2;
    let nextCode = `${baseCode}-${seq}`;
    while (used.has(nextCode.toUpperCase())) {
      seq++;
      nextCode = `${baseCode}-${seq}`;
    }
    used.add(nextCode.toUpperCase());
    return {
      ...shifted,
      id: `cad-${item.kind}-${stamp}-${idx}-${Math.floor(Math.random() * 1000)}`,
      code: nextCode,
    } as CadDraftItem;
  });
}

export function rotateDraftItems(
  items: CadDraftItem[],
  selectedIds: Set<string>,
  angleDeg: number
): CadDraftItem[] {
  const selected = items.filter((i) => selectedIds.has(i.id));
  const centroid = computeSelectionCentroid(selected);
  if (!centroid) return items;
  const [cLng, cLat] = centroid;
  const mLng = metersPerDegLng(cLat);
  const rad = (-angleDeg * Math.PI) / 180; // clockwise positive
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rotated = items.map((item) =>
    selectedIds.has(item.id)
      ? mapItemCoords(item, ([lng, lat]) => {
          const x = (lng - cLng) * mLng;
          const y = (lat - cLat) * METERS_PER_DEG_LAT;
          return [cLng + (x * cos - y * sin) / mLng, cLat + (x * sin + y * cos) / METERS_PER_DEG_LAT];
        })
      : item
  );
  return syncAttachedCableEndpoints(rotated, selectedIds);
}

export function scaleDraftItems(
  items: CadDraftItem[],
  selectedIds: Set<string>,
  factor: number
): CadDraftItem[] {
  if (!Number.isFinite(factor) || factor <= 0.1 || factor > 5) return items;
  const selected = items.filter((i) => selectedIds.has(i.id));
  const centroid = computeSelectionCentroid(selected);
  if (!centroid) return items;
  const [cLng, cLat] = centroid;
  const scaled = items.map((item) =>
    selectedIds.has(item.id)
      ? mapItemCoords(item, ([lng, lat]) => [cLng + (lng - cLng) * factor, cLat + (lat - cLat) * factor])
      : item
  );
  return syncAttachedCableEndpoints(scaled, selectedIds);
}

export interface LiveOdpCandidate {
  id: string;
  code: string;
  lng: number;
  lat: number;
  freePorts: number;
}

export function buildAutoDropCables({
  draftItems,
  selectedIds,
  liveOdps,
  maxDistanceM,
}: {
  draftItems: CadDraftItem[];
  selectedIds: string[];
  liveOdps: LiveOdpCandidate[];
  maxDistanceM: number;
}): { nextItems: CadDraftItem[]; createdCount: number; skippedCount: number; alreadyConnectedCount: number } {
  const selSet = new Set(selectedIds);
  const selectedZones = draftItems.filter((i) => i.kind === "zone" && selSet.has(i.id));
  const targetHomepasses = draftItems.filter((i): i is CadDraftNode => {
    if (i.kind !== "homepass") return false;
    if (selSet.size === 0) return true;
    if (selSet.has(i.id)) return true;
    return selectedZones.some((z) => z.kind === "zone" && isPointInPolygon(i.coordinates, z.coordinates));
  });

  // Pool of ODPs (live + drafted) with remaining port capacity
  const pool: LiveOdpCandidate[] = liveOdps.map((o) => ({ ...o }));
  for (const item of draftItems) {
    if (isCadDraftNode(item) && item.kind === "odp") {
      pool.push({
        id: item.id,
        code: item.code,
        lng: item.coordinates[0],
        lat: item.coordinates[1],
        freePorts: item.totalPort ?? 8,
      });
    }
  }

  const existingDropTargets = new Set<string>();
  for (const item of draftItems) {
    if (item.kind === "cable" && item.cableTier === "drop") {
      if (item.toRefId) existingDropTargets.add(item.toRefId);
      if (item.fromRefId) existingDropTargets.add(item.fromRefId);
    }
  }

  const dropSpec = cableSpecForTier("drop");
  const createdCables: CadDraftCable[] = [];
  const parentUpdates = new Map<string, { id: string; code: string }>();
  let skippedCount = 0;
  let alreadyConnectedCount = 0;
  const stamp = Date.now();

  for (const hp of targetHomepasses) {
    if (existingDropTargets.has(hp.id)) {
      alreadyConnectedCount++;
      skippedCount++;
      continue;
    }
    let best: LiveOdpCandidate | null = null;
    let bestDist = maxDistanceM;
    for (const odp of pool) {
      if (odp.freePorts <= 0) continue;
      const d = haversineMeters([odp.lng, odp.lat], hp.coordinates);
      if (d <= bestDist) {
        bestDist = d;
        best = odp;
      }
    }
    if (!best) {
      skippedCount++;
      continue;
    }
    best.freePorts--;
    const coords: [number, number][] = [[best.lng, best.lat], hp.coordinates];
    createdCables.push({
      id: `cad-cable-drop-${stamp}-${createdCables.length}`,
      kind: "cable",
      code: `${dropSpec.prefix}-${hp.code}`,
      cableTier: "drop",
      fiberCount: dropSpec.fiberCount,
      coordinates: coords,
      lengthMeters: polylineLengthMeters(coords),
      fromRefId: best.id,
      fromRefCode: best.code,
      toRefId: hp.id,
      toRefCode: hp.code,
    });
    parentUpdates.set(hp.id, { id: best.id, code: best.code });
  }

  const updated = draftItems.map((item) => {
    const patch = parentUpdates.get(item.id);
    return patch && isCadDraftNode(item)
      ? { ...item, parentRefId: patch.id, parentRefCode: patch.code }
      : item;
  });

  return {
    nextItems: [...updated, ...createdCables],
    createdCount: createdCables.length,
    skippedCount,
    alreadyConnectedCount,
  };
}
