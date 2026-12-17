import circle from "@turf/circle";
import { openDB } from "idb";
import type { Feature, FeatureCollection, LineString, Point, Polygon } from "geojson";
import {
  isCadDraftNode,
  type CadCableTier,
  type CadDraftCable,
  type CadDraftItem,
  type CadDraftNode,
  type CadNodeKind,
  type CadOpticalBudgetClass,
  type CadShapeTool,
  type MaterialPriceUnitRates,
  type OpticalBudgetSummary,
  type SnapTarget,
} from "./cad-types";

export function haversineMeters(a: [number, number], b: [number, number]): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function polylineLengthMeters(coords: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i += 1) {
    total += haversineMeters(coords[i - 1], coords[i]);
  }
  return Math.round(total * 10) / 10;
}

/**
 * Generates drafted utility poles at regular Haversine intervals (e.g. 40m or 50m) along a drafted cable polyline.
 */
export function generatePolesAlongCable(
  cable: CadDraftCable,
  spacingMeters: number,
  ownershipType: CadDraftNode["ownershipType"] = "OWN"
): CadDraftNode[] {
  const step = Math.max(10, Math.min(200, spacingMeters || 50));
  const coords = cable.coordinates;
  if (coords.length < 2) return [];

  const totalLen = polylineLengthMeters(coords);
  if (totalLen < step) return [];

  const poles: CadDraftNode[] = [];
  let nextDist = step;
  let traversed = 0;
  const baseTs = Date.now();
  let seq = 1;

  for (let i = 1; i < coords.length; i += 1) {
    const start = coords[i - 1];
    const end = coords[i];
    const segLen = haversineMeters(start, end);
    if (segLen <= 0.1) continue;

    while (traversed + segLen >= nextDist && nextDist <= totalLen - 8) {
      const ratio = (nextDist - traversed) / segLen;
      const lng = Number((start[0] + (end[0] - start[0]) * ratio).toFixed(6));
      const lat = Number((start[1] + (end[1] - start[1]) * ratio).toFixed(6));
      const code = `${cable.code}-P${String(seq).padStart(2, "0")}`;
      poles.push({
        id: `cad-pole-${baseTs}-${seq}`,
        kind: "pole",
        code,
        name: code,
        coordinates: [lng, lat],
        ownershipType,
        heightMeters: 7,
      });
      seq += 1;
      nextDist += step;
    }
    traversed += segLen;
  }

  return poles;
}

export function cableSpecForTier(tier: CadCableTier): { fiberCount: number; prefix: string } {
  if (tier === "feeder") return { fiberCount: 48, prefix: "CAB-FDR" };
  if (tier === "drop") return { fiberCount: 2, prefix: "CAB-DRP" };
  return { fiberCount: 24, prefix: "CAB-DST" };
}

export function defaultNodePrefix(kind: CadNodeKind): string {
  switch (kind) {
    case "pop": return "POP-CAD";
    case "pole": return "POLE-CAD";
    case "closure": return "JC-CAD";
    case "odc": return "ODC-CAD";
    case "odp": return "ODP-CAD";
    case "homepass": return "HP-CAD";
  }
}

export function isCableTool(tool: string): tool is CadCableTier {
  return tool === "feeder" || tool === "distribution" || tool === "drop";
}

export function isNodeTool(tool: string): tool is CadNodeKind {
  return tool === "pop" || tool === "pole" || tool === "closure" || tool === "odc" || tool === "odp" || tool === "homepass";
}

export function isShapeTool(tool: string): tool is CadShapeTool {
  return tool === "polygon" || tool === "rectangle" || tool === "circle";
}

export function polygonAreaSqm(ring: [number, number][]): number {
  if (ring.length < 3) return 0;
  const closed = [...ring, ring[0]];
  const R = 6371000;
  let sum = 0;
  for (let i = 0; i < closed.length - 1; i += 1) {
    const lon1 = (closed[i][0] * Math.PI) / 180;
    const lat1 = (closed[i][1] * Math.PI) / 180;
    const lon2 = (closed[i + 1][0] * Math.PI) / 180;
    const lat2 = (closed[i + 1][1] * Math.PI) / 180;
    sum += (lon2 - lon1) * (2 + Math.sin(lat1) + Math.sin(lat2));
  }
  return Math.round(Math.abs((sum * R * R) / 2) * 10) / 10;
}

export function polygonPerimeterMeters(ring: [number, number][]): number {
  if (ring.length < 2) return 0;
  return polylineLengthMeters([...ring, ring[0]]);
}

export function formatAreaLabel(sqm: number): string {
  if (sqm >= 10000) return `${(sqm / 10000).toFixed(2)} Ha (${Math.round(sqm).toLocaleString("en-US")} m²)`;
  return `${Math.round(sqm).toLocaleString("en-US")} m²`;
}

export function buildRectangleRing(a: [number, number], b: [number, number]): [number, number][] {
  return [
    [Number(a[0].toFixed(6)), Number(a[1].toFixed(6))],
    [Number(b[0].toFixed(6)), Number(a[1].toFixed(6))],
    [Number(b[0].toFixed(6)), Number(b[1].toFixed(6))],
    [Number(a[0].toFixed(6)), Number(b[1].toFixed(6))],
  ];
}

export function buildCircleRing(center: [number, number], edge: [number, number]): [number, number][] {
  const radiusKm = Math.max(0.015, haversineMeters(center, edge) / 1000);
  const poly = circle(center, radiusKm, { steps: 24, units: "kilometers" });
  const raw = poly.geometry.coordinates[0] || [];
  return raw.slice(0, -1).map((c) => [Number(c[0].toFixed(6)), Number(c[1].toFixed(6))]);
}

export function isPointInPolygon(pt: [number, number], ring: [number, number][]): boolean {
  if (ring.length < 3) return false;
  let inside = false;
  const [x, y] = pt;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function getItemAnchorCoord(item: CadDraftItem): [number, number] {
  if (item.kind === "cable" || item.kind === "zone") {
    return item.coordinates[0] || [0, 0];
  }
  return item.coordinates;
}

export function isItemInBounds(item: CadDraftItem, minLng: number, minLat: number, maxLng: number, maxLat: number): boolean {
  const check = (pt: [number, number]) => pt[0] >= minLng && pt[0] <= maxLng && pt[1] >= minLat && pt[1] <= maxLat;
  if (item.kind === "cable" || item.kind === "zone") {
    return item.coordinates.some(check);
  }
  return check(item.coordinates);
}

export function shiftDraftItem(item: CadDraftItem, dLng: number, dLat: number): CadDraftItem {
  const move = (pt: [number, number]): [number, number] => [
    Number((pt[0] + dLng).toFixed(6)),
    Number((pt[1] + dLat).toFixed(6)),
  ];
  if (item.kind === "cable" || item.kind === "zone") {
    return { ...item, coordinates: item.coordinates.map(move) };
  }
  return { ...item, coordinates: move(item.coordinates) };
}

export function buildDraftFeatureCollection(
  items: CadDraftItem[],
  activeLine: [number, number][],
  selectedIds: string[],
  isActivePolygon = false
): FeatureCollection {
  const selSet = new Set(selectedIds);
  const features: Feature[] = [];
  for (const item of items) {
    const isSel = selSet.has(item.id);
    if (item.kind === "cable") {
      features.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: item.coordinates },
        properties: {
          id: item.id,
          kind: "cable",
          cableTier: item.cableTier,
          code: item.code,
          selected: isSel,
        },
      });
    } else if (item.kind === "zone") {
      if (item.coordinates.length >= 3) {
        features.push({
          type: "Feature",
          geometry: { type: "Polygon", coordinates: [[...item.coordinates, item.coordinates[0]]] },
          properties: {
            id: item.id,
            kind: "zone",
            code: item.code,
            fillColor: item.fillColor || "#38bdf8",
            selected: isSel,
          },
        });
      }
    } else if (item.kind === "move") {
      features.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: [item.fromCoords, item.coordinates] },
        properties: {
          id: item.id,
          kind: "move_vector",
          cableTier: "move_vector",
          code: item.code,
          selected: isSel,
        },
      });
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: item.coordinates },
        properties: {
          id: item.id,
          kind: "move",
          code: item.code,
          selected: isSel,
        },
      });
    } else {
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: item.coordinates },
        properties: {
          id: item.id,
          kind: item.kind,
          code: item.code,
          selected: isSel,
        },
      });
    }
  }
  if (activeLine.length >= 3 && isActivePolygon) {
    features.push({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [[...activeLine, activeLine[0]]] },
      properties: { id: "__active_poly__", kind: "zone", fillColor: "#38bdf8", selected: true },
    });
  } else if (activeLine.length >= 2) {
    features.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: activeLine },
      properties: { id: "__active_line__", kind: "active_line", selected: true },
    });
  }
  for (const pt of activeLine) {
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: pt },
      properties: { id: "__active_vertex__", kind: "active_vertex", selected: true },
    });
  }
  return { type: "FeatureCollection", features };
}

export function buildVertexHandlesGeoJson(selectedItem: CadDraftItem | null): FeatureCollection<Point> {
  if (!selectedItem) return { type: "FeatureCollection", features: [] };
  const features: Feature<Point>[] = [];
  if (selectedItem.kind === "cable" || selectedItem.kind === "zone") {
    const isClosed = selectedItem.kind === "zone";
    const coords = selectedItem.coordinates;
    const includeMidpoints = coords.length <= 16;
    coords.forEach((pt, idx) => {
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: pt },
        properties: { handleType: "vertex", itemId: selectedItem.id, vertexIndex: idx },
      });
      if (includeMidpoints && (idx < coords.length - 1 || isClosed)) {
        const next = coords[(idx + 1) % coords.length];
        features.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: [(pt[0] + next[0]) / 2, (pt[1] + next[1]) / 2] },
          properties: { handleType: "midpoint", itemId: selectedItem.id, insertAfterIndex: idx },
        });
      }
    });
  } else {
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: selectedItem.coordinates },
      properties: { handleType: "vertex", itemId: selectedItem.id, vertexIndex: 0 },
    });
  }
  return { type: "FeatureCollection", features };
}

export function buildRubberBandGeoJson(
  anchor: [number, number] | null,
  cursor: [number, number] | null,
  snapTarget: SnapTarget | null
): FeatureCollection {
  const features: Feature[] = [];
  const targetCoord = snapTarget?.coordinates ?? cursor;
  if (anchor && targetCoord) {
    features.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: [anchor, targetCoord] },
      properties: { kind: "rubberband" },
    });
  }
  if (snapTarget) {
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: snapTarget.coordinates },
      properties: { kind: "snap_ring", code: snapTarget.code },
    });
  }
  return { type: "FeatureCollection", features };
}

export function buildMeasureGeoJson(points: [number, number][], cursor: [number, number] | null, isArea = false): FeatureCollection {
  const features: Feature[] = [];
  const full = cursor && points.length > 0 ? [...points, cursor] : points;
  if (isArea && full.length >= 3) {
    features.push({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [[...full, full[0]]] },
      properties: { kind: "measure_area" },
    });
  } else if (full.length >= 2) {
    features.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: full },
      properties: { kind: "measure_line" },
    });
  }
  for (const pt of points) {
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: pt },
      properties: { kind: "measure_point" },
    });
  }
  return { type: "FeatureCollection", features };
}

export function buildOdpCoverageRingsGeoJson(
  items: CadDraftItem[],
  radiusMeters: number,
  cursorCoord: [number, number] | null,
  showCursorRing: boolean
): FeatureCollection<Polygon> {
  const features: Feature<Polygon>[] = [];
  const radiusKm = Math.max(0.05, radiusMeters / 1000);
  for (const item of items) {
    if (item.kind === "odp") {
      features.push(circle(item.coordinates, radiusKm, { steps: 48, units: "kilometers", properties: { code: item.code, preview: false } }));
    }
  }
  if (showCursorRing && cursorCoord) {
    features.push(circle(cursorCoord, radiusKm, { steps: 48, units: "kilometers", properties: { code: "PREVIEW", preview: true } }));
  }
  return { type: "FeatureCollection", features };
}

/**
 * ITU-T G.984 GPON Class B+ (28 dB) / Class C+ (32 dB) Optical Link Budget Estimator.
 * Uses 1310nm worst-case upstream fiber loss (0.35 dB/km), 2-stage splitter (1:4 ODC + 1:8/1:16 ODP),
 * fusion splices (0.1 dB each), and SC/APC connectors (0.3 dB each, min 4 connectors).
 */
export function computeOpticalLinkBudget(
  items: CadDraftItem[],
  budgetClass: CadOpticalBudgetClass
): OpticalBudgetSummary {
  const cables = items.filter((i): i is CadDraftCable => i.kind === "cable");
  const nodes = items.filter(isCadDraftNode);

  const longestFeederM = cables.filter((c) => c.cableTier === "feeder").reduce((m, c) => Math.max(m, c.lengthMeters), 0);
  const longestDistM = cables.filter((c) => c.cableTier === "distribution").reduce((m, c) => Math.max(m, c.lengthMeters), 0);
  const longestDropM = cables.filter((c) => c.cableTier === "drop").reduce((m, c) => Math.max(m, c.lengthMeters), 0);
  const totalCableKm = Math.round(((longestFeederM + longestDistM + longestDropM) / 1000) * 1000) / 1000;

  const fiberLossDb = Math.round(totalCableKm * 0.35 * 100) / 100;
  const hasOdc = nodes.some((n) => n.kind === "odc");
  const maxOdpPorts = nodes.filter((n) => n.kind === "odp").reduce((m, n) => Math.max(m, n.totalPort ?? 8), 0);
  const odcSplitDb = hasOdc ? 7.2 : 0; // 1:4 PLC splitter
  const odpSplitDb = maxOdpPorts >= 16 ? 13.8 : maxOdpPorts > 0 ? 10.5 : 0; // 1:16 vs 1:8 PLC
  const splitterLossDb = Math.round((odcSplitDb + odpSplitDb) * 100) / 100;

  const closureCount = nodes.filter((n) => n.kind === "closure").length;
  const spliceCount = Math.max(2, closureCount * 2 + (hasOdc ? 2 : 0) + (maxOdpPorts > 0 ? 2 : 0));
  const connectorCount = 4; // OLT + ODF + ODP + ONT
  const spliceConnectorLossDb = Math.round((spliceCount * 0.1 + connectorCount * 0.3) * 100) / 100;

  const totalLossDb = Math.round((fiberLossDb + splitterLossDb + spliceConnectorLossDb) * 100) / 100;
  const oltTxDbm = budgetClass === "CLASS_C_PLUS" ? 5.0 : 3.0;
  const maxAllowedLossDb = budgetClass === "CLASS_C_PLUS" ? 32.0 : 28.0;
  const estimatedOntRxDbm = Math.round((oltTxDbm - totalLossDb) * 100) / 100;

  let verdict: OpticalBudgetSummary["verdict"] = "PASS";
  if (totalLossDb > maxAllowedLossDb) verdict = "OVER_BUDGET";
  else if (totalLossDb > maxAllowedLossDb - 3.0) verdict = "MARGINAL";

  return {
    totalCableKm,
    fiberLossDb,
    splitterLossDb,
    spliceConnectorLossDb,
    totalLossDb,
    maxAllowedLossDb,
    estimatedOntRxDbm,
    verdict,
  };
}

export function computeDraftMetrics(items: CadDraftItem[], activeLine: [number, number][], rates: MaterialPriceUnitRates) {
  let totalMeters = polylineLengthMeters(activeLine);
  let totalCost = 0;
  let cablesCount = 0;
  let nodesCount = 0;
  const byKind: Record<string, number> = {};

  for (const item of items) {
    byKind[item.kind] = (byKind[item.kind] || 0) + 1;
    if (item.kind === "cable") {
      cablesCount += 1;
      totalMeters += item.lengthMeters;
      const rate = item.cableTier === "feeder" ? rates.feeder : item.cableTier === "drop" ? rates.drop : rates.distribution;
      totalCost += item.lengthMeters * rate;
    } else if (item.kind === "move" || item.kind === "zone") {
      // Staged moves & polygon zones are counted in byKind, not as physical network nodes
    } else if (item.kind === "split") {
      nodesCount += 1;
      totalCost += rates.closure;
    } else {
      nodesCount += 1;
      if (item.kind === "odc") totalCost += rates.odc;
      else if (item.kind === "odp") totalCost += rates.odp;
      else if (item.kind === "pole") totalCost += rates.pole;
      else if (item.kind === "closure") totalCost += rates.closure;
      else if (item.kind === "pop") totalCost += rates.pop;
    }
  }
  return { totalMeters: Math.round(totalMeters * 10) / 10, totalCost: Math.round(totalCost), cablesCount, nodesCount, byKind };
}

export function exportDraftAsGeoJson(workspaceCode: string, items: CadDraftItem[]): void {
  const fc = buildDraftFeatureCollection(items, [], []);
  const blob = new Blob([JSON.stringify(fc, null, 2)], { type: "application/geo+json;charset=utf-8;" });
  triggerDownload(blob, `${workspaceCode.toLowerCase()}-cad-design.geojson`);
}

function escapeXml(s: string): string {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function exportDraftAsKml(workspaceCode: string, workspaceName: string, items: CadDraftItem[]): void {
  const placemarks = items.map((item) => {
    if (item.kind === "cable") {
      const coords = item.coordinates.map((c) => `${c[0]},${c[1]},0`).join(" ");
      return `    <Placemark><name>${escapeXml(item.code)}</name><description>${escapeXml(`${item.cableTier.toUpperCase()} ${item.fiberCount}c · ${item.lengthMeters}m`)}</description><LineString><coordinates>${coords}</coordinates></LineString></Placemark>`;
    }
    if (item.kind === "zone") {
      const ring = [...item.coordinates, item.coordinates[0]].map((c) => `${c[0]},${c[1]},0`).join(" ");
      return `    <Placemark><name>${escapeXml(item.code)}</name><description>${escapeXml(`${item.zoneType} · ${formatAreaLabel(item.areaSqm)}`)}</description><Polygon><outerBoundaryIs><LinearRing><coordinates>${ring}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
    }
    if (item.kind === "move") {
      return `    <Placemark><name>${escapeXml(item.code)}</name><description>${escapeXml(`AS-BUILT MOVE (${item.assetType})`)}</description><Point><coordinates>${item.coordinates[0]},${item.coordinates[1]},0</coordinates></Point></Placemark>`;
    }
    if (item.kind === "split") {
      return `    <Placemark><name>${escapeXml(item.code)}</name><description>${escapeXml(`SPLIT ${item.cableCode} (${item.closureType})`)}</description><Point><coordinates>${item.coordinates[0]},${item.coordinates[1]},0</coordinates></Point></Placemark>`;
    }
    const label = item.kind === "annotation" ? item.title : item.name;
    return `    <Placemark><name>${escapeXml(item.code)}</name><description>${escapeXml(`${item.kind.toUpperCase()} · ${label}`)}</description><Point><coordinates>${item.coordinates[0]},${item.coordinates[1]},0</coordinates></Point></Placemark>`;
  });
  const kml = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n  <Document>\n    <name>${escapeXml(`${workspaceCode} - ${workspaceName}`)}</name>\n${placemarks.join("\n")}\n  </Document>\n</kml>`;
  const blob = new Blob([kml], { type: "application/vnd.google-earth.kml+xml;charset=utf-8;" });
  triggerDownload(blob, `${workspaceCode.toLowerCase()}-cad-design.kml`);
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// IndexedDB local crash-safe backup per workspaceId
const IDB_NAME = "k2net-cad-studio-db";
const IDB_STORE = "workspace-drafts";

async function getCadDb() {
  return openDB(IDB_NAME, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    },
  });
}

export async function saveLocalDraftBackup(workspaceId: string, items: CadDraftItem[]): Promise<void> {
  try {
    const db = await getCadDb();
    await db.put(IDB_STORE, { items, savedAt: Date.now() }, workspaceId);
  } catch {
    // Non-fatal in private browsing / restricted storage
  }
}

export async function loadLocalDraftBackup(workspaceId: string): Promise<{ items: CadDraftItem[]; savedAt: number } | null> {
  try {
    const db = await getCadDb();
    const val = await db.get(IDB_STORE, workspaceId);
    return val && Array.isArray(val.items) ? val : null;
  } catch {
    return null;
  }
}

export async function clearLocalDraftBackup(workspaceId: string): Promise<void> {
  try {
    const db = await getCadDb();
    await db.delete(IDB_STORE, workspaceId);
  } catch {
    // ignore
  }
}

export type LineGeometry = LineString;
