import type { useTranslation } from "@k2net/i18n";
import {
  haversineMeters,
  isNodeTool,
  polygonAreaSqm,
  polygonPerimeterMeters,
  polylineLengthMeters,
} from "./cad-geometry";
import {
  isCadDraftNode,
  type CadDraftAnnotation,
  type CadDraftCable,
  type CadDraftItem,
  type CadDraftMove,
  type CadDraftSplit,
  type CadDraftZone,
  type CadTool,
  type CadValidationIssue,
  type CadZoneType,
  type MaterialPriceUnitRates,
  type RedlinePickTarget,
  type SnapTarget,
} from "./cad-types";

export interface MaterialPriceCatalogItem {
  id: string;
  materialName: string;
  price: number;
}

export function parseDraftJson(raw?: string | null): CadDraftItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CadDraftItem[]) : [];
  } catch {
    return [];
  }
}

export function buildUnitPriceRates(catalog: MaterialPriceCatalogItem[]): MaterialPriceUnitRates {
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

export function buildCommitRequestPayload(items: CadDraftItem[]) {
  const nodes = items
    .filter(isCadDraftNode)
    .map((n) => ({
      clientTempId: n.id, kind: n.kind.toUpperCase(), code: n.code, name: n.name || n.code,
      lng: n.coordinates[0], lat: n.coordinates[1],
      parentRefId: n.parentRefId || null, parentRefCode: n.parentRefCode || null,
      capacity: n.capacity ?? null, totalPort: n.totalPort ?? null,
      ownershipType: n.ownershipType || null, heightMeters: n.heightMeters ?? null,
      closureType: n.closureType || null, coreCapacity: n.coreCapacity ?? null,
      buildingType: n.buildingType || null, address: n.address || null, notes: n.notes || null,
    }));
  const cables = items
    .filter((i): i is CadDraftCable => i.kind === "cable" && !i.liveAssetId)
    .map((c) => ({
      clientTempId: c.id, code: c.code, cableType: c.cableTier.toUpperCase(),
      fiberCount: c.fiberCount, lengthMeters: c.lengthMeters,
      fromRefCode: c.fromRefCode || null, toRefCode: c.toRefCode || null,
      notes: c.notes || null, coordinates: c.coordinates,
    }));
  const pointMoves = items
    .filter((i): i is CadDraftMove => i.kind === "move")
    .map((m) => ({
      clientTempId: m.id,
      assetId: m.assetId,
      assetType: m.assetType,
      code: m.code,
      lng: m.coordinates[0],
      lat: m.coordinates[1],
      coordinates: null as [number, number][] | null,
    }));
  const cableUpdates = items
    .filter((i): i is CadDraftCable => i.kind === "cable" && Boolean(i.liveAssetId))
    .map((c) => ({
      clientTempId: c.id,
      assetId: c.liveAssetId as string,
      assetType: "CABLE",
      code: c.code,
      lng: null as number | null,
      lat: null as number | null,
      coordinates: c.coordinates,
    }));
  const zoneUpdates = items
    .filter((i): i is CadDraftZone => i.kind === "zone" && Boolean(i.liveAssetId))
    .map((z) => ({
      clientTempId: z.id,
      assetId: z.liveAssetId as string,
      assetType: "ZONE",
      code: z.code,
      lng: null as number | null,
      lat: null as number | null,
      coordinates: z.coordinates,
    }));
  const moves = [...pointMoves, ...cableUpdates, ...zoneUpdates];
  const splits = items
    .filter((i): i is CadDraftSplit => i.kind === "split")
    .map((s) => ({
      clientTempId: s.id,
      cableId: s.cableId,
      splitLng: s.coordinates[0],
      splitLat: s.coordinates[1],
      closureCode: s.code,
      closureType: s.closureType,
    }));
  const zones = items
    .filter((i): i is CadDraftZone => i.kind === "zone" && !i.liveAssetId)
    .map((z) => ({
      clientTempId: z.id,
      code: z.code,
      name: z.name || z.code,
      zoneType: z.zoneType,
      fillColor: z.fillColor,
      areaSqm: z.areaSqm,
      perimeterM: z.perimeterM,
      coordinates: z.coordinates,
      notes: z.notes || null,
    }));
  const annotations = items
    .filter((i): i is CadDraftAnnotation => i.kind === "annotation")
    .map((a) => ({
      clientTempId: a.id,
      code: a.code,
      title: a.title || a.code,
      body: a.body || null,
      category: a.category,
      photoObjectKey: a.photoObjectKey || null,
      lng: a.coordinates[0],
      lat: a.coordinates[1],
    }));
  return { nodes, cables, moves, splits, zones, annotations };
}

export function resolveCadHint(
  tool: CadTool,
  redlineTarget: RedlinePickTarget | null,
  t: ReturnType<typeof useTranslation>["t"]
): string {
  if (tool === "select") return t("gis.cad_hint_select");
  if (tool === "box_select") return t("gis.cad_hint_box_select");
  if (tool === "measure") return t("gis.cad_hint_measure");
  if (tool === "measure_area") return t("gis.cad_hint_measure_area");
  if (tool === "annotation") return t("gis.cad_hint_annotation");
  if (tool === "pan") return t("gis.cad_click_hint_pan");
  if (tool === "polygon") return t("gis.cad_hint_polygon");
  if (tool === "rectangle") return t("gis.cad_hint_rectangle");
  if (tool === "circle") return t("gis.cad_hint_circle");
  if (tool === "redline") {
    return redlineTarget
      ? t("gis.cad_redline_hint_place", { code: redlineTarget.code, type: redlineTarget.assetType })
      : t("gis.cad_redline_hint_pick");
  }
  if (tool === "split") return t("gis.cad_split_hint");
  if (isNodeTool(tool)) return t("gis.cad_hint_draw_point", { kind: tool.toUpperCase() });
  return t("gis.cad_hint_draw_line");
}

export function resolveMapCursor(tool: CadTool): string {
  if (tool === "pan") return "grab";
  if (tool === "select" || tool === "redline" || tool === "split") return "pointer";
  return "crosshair";
}

export function computeLiveHudMeasurements(
  activeLine: [number, number][],
  snapTarget: SnapTarget | null,
  cursorCoord: [number, number] | null,
  measurePoints: [number, number][],
  selectedTool: CadTool
): { liveSegmentMeters: number; liveTotalMeters: number; measureMeters: number; measureAreaSqm: number } {
  const activeEndCoord = snapTarget?.coordinates || cursorCoord;
  const liveSegmentMeters =
    activeLine.length > 0 && activeEndCoord
      ? haversineMeters(activeLine[activeLine.length - 1], activeEndCoord)
      : 0;
  const liveTotalMeters = activeLine.length > 0 ? polylineLengthMeters(activeLine) + liveSegmentMeters : 0;
  const measureFull =
    measurePoints.length > 0 && cursorCoord && (selectedTool === "measure" || selectedTool === "measure_area")
      ? [...measurePoints, cursorCoord]
      : measurePoints;
  const measureMeters = selectedTool === "measure_area" ? 0 : polylineLengthMeters(measureFull);
  const measureAreaSqm = selectedTool === "measure_area" && measureFull.length >= 3 ? polygonAreaSqm(measureFull) : 0;
  return { liveSegmentMeters, liveTotalMeters, measureMeters, measureAreaSqm };
}

export function createStagedMoveItem(req: {
  target: RedlinePickTarget;
  newCoords: [number, number];
}): CadDraftMove {
  return {
    id: `cad-move-${Date.now()}`,
    kind: "move",
    code: req.target.code,
    assetId: req.target.assetId,
    assetType: req.target.assetType,
    fromCoords: req.target.oldCoords,
    coordinates: req.newCoords,
  };
}

export function createStagedSplitItem(
  req: { cableId: string; cableCode: string; splitCoords: [number, number] },
  closureCode: string,
  closureType: string
): CadDraftSplit {
  return {
    id: `cad-split-${Date.now()}`,
    kind: "split",
    code: closureCode,
    cableId: req.cableId,
    cableCode: req.cableCode,
    closureType: closureType === "INLINE" ? "INLINE" : "DOME",
    coordinates: req.splitCoords,
  };
}

export function createDraftZoneItem(
  coords: [number, number][],
  zoneType: CadZoneType = "CLUSTER_BOUNDARY",
  fillColor = "#38bdf8"
): CadDraftZone {
  const code = `ZN-${String(Date.now()).slice(-4)}`;
  return {
    id: `cad-zone-${Date.now()}`,
    kind: "zone",
    code,
    name: code,
    zoneType,
    fillColor,
    areaSqm: polygonAreaSqm(coords),
    perimeterM: polygonPerimeterMeters(coords),
    coordinates: coords,
  };
}

export function autoDeduplicateDraftCodes(
  items: CadDraftItem[],
  issues: CadValidationIssue[]
): { next: CadDraftItem[]; fixedCount: number } {
  const conflictIds = new Set(
    issues
      .filter(
        (i) =>
          (i.category === "DUPLICATE_IN_BATCH" ||
            i.category === "EXISTS_IN_DB" ||
            i.category === "CONFLICT_OTHER_WORKSPACE") &&
          i.clientTempId
      )
      .map((i) => String(i.clientTempId))
  );
  if (conflictIds.size === 0) return { next: items, fixedCount: 0 };

  const usedUpper = new Set(items.filter((i) => !conflictIds.has(i.id)).map((i) => i.code.toUpperCase()));
  issues.forEach((i) => {
    if ((i.category === "EXISTS_IN_DB" || i.category === "CONFLICT_OTHER_WORKSPACE") && i.code) {
      usedUpper.add(i.code.toUpperCase());
    }
  });

  let fixedCount = 0;
  const next = items.map((item) => {
    if (!conflictIds.has(item.id)) return item;
    let suffix = 2;
    let candidate = `${item.code}-${suffix}`;
    while (usedUpper.has(candidate.toUpperCase())) {
      suffix += 1;
      candidate = `${item.code}-${suffix}`;
    }
    usedUpper.add(candidate.toUpperCase());
    fixedCount += 1;
    if (item.kind === "zone" || isCadDraftNode(item)) {
      return { ...item, code: candidate, name: item.name === item.code ? candidate : item.name };
    }
    return { ...item, code: candidate };
  });
  return { next, fixedCount };
}

export function buildBulkRenumberedItems(
  items: CadDraftItem[],
  selectedIds: string[],
  prefix: string
): CadDraftItem[] {
  const selSet = new Set(selectedIds);
  const cleanPrefix = prefix.trim().toUpperCase().replace(/-+$/, "");
  let seq = 1;
  return items.map((item) => {
    if (!selSet.has(item.id) || item.kind === "move") return item;
    const nextCode = `${cleanPrefix}-${String(seq).padStart(3, "0")}`;
    seq += 1;
    if (item.kind === "zone" || isCadDraftNode(item)) {
      return { ...item, code: nextCode, name: item.name === item.code ? nextCode : item.name };
    }
    return { ...item, code: nextCode };
  });
}
