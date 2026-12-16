import type { useTranslation } from "@k2net/i18n";
import { haversineMeters, isNodeTool, polylineLengthMeters } from "./cad-geometry";
import type {
  CadDraftCable,
  CadDraftItem,
  CadDraftNode,
  CadTool,
  MaterialPriceUnitRates,
  RedlinePickTarget,
  SnapTarget,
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

export function resolveCadHint(
  tool: CadTool,
  redlineTarget: RedlinePickTarget | null,
  t: ReturnType<typeof useTranslation>["t"]
): string {
  if (tool === "select") return t("gis.cad_hint_select");
  if (tool === "measure") return t("gis.cad_hint_measure");
  if (tool === "pan") return t("gis.cad_click_hint_pan");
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
): { liveSegmentMeters: number; liveTotalMeters: number; measureMeters: number } {
  const activeEndCoord = snapTarget?.coordinates || cursorCoord;
  const liveSegmentMeters =
    activeLine.length > 0 && activeEndCoord
      ? haversineMeters(activeLine[activeLine.length - 1], activeEndCoord)
      : 0;
  const liveTotalMeters = activeLine.length > 0 ? polylineLengthMeters(activeLine) + liveSegmentMeters : 0;
  const measureMeters =
    measurePoints.length > 0 && cursorCoord && selectedTool === "measure"
      ? polylineLengthMeters([...measurePoints, cursorCoord])
      : polylineLengthMeters(measurePoints);
  return { liveSegmentMeters, liveTotalMeters, measureMeters };
}
