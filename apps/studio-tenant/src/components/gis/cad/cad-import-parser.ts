import type { Feature, FeatureCollection, Geometry } from "geojson";
import { prepareGeoJsonUploadFile } from "../../../pages/project/settings/gis-kml-parser";
import {
  cableSpecForTier,
  polygonAreaSqm,
  polygonPerimeterMeters,
  polylineLengthMeters,
} from "./cad-geometry";
import type { CadCableTier, CadDraftItem, CadNodeKind } from "./cad-types";

export const MAX_CAD_IMPORT_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_CAD_IMPORT_FEATURES = 2500;

export interface ParsedOverlayResult {
  fileName: string;
  featureCollection: FeatureCollection;
  droppedInvalid: number;
  truncated: boolean;
}

function isValidCoord(c: unknown): c is [number, number] {
  return (
    Array.isArray(c) &&
    c.length >= 2 &&
    typeof c[0] === "number" &&
    typeof c[1] === "number" &&
    Number.isFinite(c[0]) &&
    Number.isFinite(c[1]) &&
    c[0] >= -180 &&
    c[0] <= 180 &&
    c[1] >= -90 &&
    c[1] <= 90
  );
}

function sanitizeGeometry(geom: Geometry | null | undefined): Geometry | null {
  if (!geom) return null;
  if (geom.type === "Point") {
    return isValidCoord(geom.coordinates) ? { type: "Point", coordinates: [geom.coordinates[0], geom.coordinates[1]] } : null;
  }
  if (geom.type === "LineString") {
    const coords = geom.coordinates.filter(isValidCoord).map((c): [number, number] => [c[0], c[1]]);
    return coords.length >= 2 ? { type: "LineString", coordinates: coords } : null;
  }
  if (geom.type === "Polygon") {
    const ring = (geom.coordinates[0] || []).filter(isValidCoord).map((c): [number, number] => [c[0], c[1]]);
    return ring.length >= 3 ? { type: "Polygon", coordinates: [ring] } : null;
  }
  if (geom.type === "MultiPoint") {
    const first = geom.coordinates.find(isValidCoord);
    return first ? { type: "Point", coordinates: [first[0], first[1]] } : null;
  }
  if (geom.type === "MultiLineString") {
    const first = geom.coordinates.map((l) => l.filter(isValidCoord).map((c): [number, number] => [c[0], c[1]])).find((l) => l.length >= 2);
    return first ? { type: "LineString", coordinates: first } : null;
  }
  if (geom.type === "MultiPolygon") {
    const first = geom.coordinates.map((p) => (p[0] || []).filter(isValidCoord).map((c): [number, number] => [c[0], c[1]])).find((r) => r.length >= 3);
    return first ? { type: "Polygon", coordinates: [first] } : null;
  }
  return null;
}

export async function parseSpatialFileToGeoJson(file: File): Promise<ParsedOverlayResult> {
  if (file.size > MAX_CAD_IMPORT_BYTES) {
    throw new Error("File exceeds maximum allowed size of 15 MB.");
  }
  const lower = file.name.toLowerCase();
  let rawFeatures: Feature[] = [];

  if (lower.endsWith(".zip")) {
    const shpModule = await import("shpjs");
    const shp = shpModule.default;
    const buf = await file.arrayBuffer();
    const parsed = await shp(buf);
    const collections = Array.isArray(parsed) ? parsed : [parsed];
    for (const fc of collections) {
      if (fc && Array.isArray(fc.features)) {
        rawFeatures.push(...fc.features);
      }
    }
  } else if (lower.endsWith(".kml") || lower.endsWith(".geojson") || lower.endsWith(".json")) {
    const prepared = lower.endsWith(".kml") ? await prepareGeoJsonUploadFile(file) : file;
    const text = await prepared.text();
    const json = JSON.parse(text) as Partial<FeatureCollection>;
    if (json.type === "FeatureCollection" && Array.isArray(json.features)) {
      rawFeatures = json.features as Feature[];
    } else {
      throw new Error("Invalid GeoJSON: expected a FeatureCollection.");
    }
  } else {
    throw new Error("Unsupported format. Upload .kml, .geojson, .json, or Shapefile .zip.");
  }

  let droppedInvalid = 0;
  const clean: Feature[] = [];
  for (const f of rawFeatures) {
    const geom = sanitizeGeometry(f?.geometry);
    if (!geom) {
      droppedInvalid++;
      continue;
    }
    clean.push({ type: "Feature", geometry: geom, properties: f.properties || {} });
  }
  const truncated = clean.length > MAX_CAD_IMPORT_FEATURES;
  return {
    fileName: file.name,
    featureCollection: {
      type: "FeatureCollection",
      features: truncated ? clean.slice(0, MAX_CAD_IMPORT_FEATURES) : clean,
    },
    droppedInvalid,
    truncated,
  };
}

function detectNodeKind(props: Record<string, unknown>, fallbackName: string): CadNodeKind {
  const hay = `${props.layer ?? ""} ${props.type ?? ""} ${props.kind ?? ""} ${props.folder ?? ""} ${fallbackName}`.toUpperCase();
  if (hay.includes("POP")) return "pop";
  if (hay.includes("ODC")) return "odc";
  if (hay.includes("ODP") || hay.includes("FAT")) return "odp";
  if (hay.includes("CLOSURE") || hay.includes("JC")) return "closure";
  if (hay.includes("HOMEPASS") || hay.includes("HP")) return "homepass";
  return "pole";
}

function detectCableTier(props: Record<string, unknown>, fallbackName: string): CadCableTier {
  const hay = `${props.cable_type ?? ""} ${props.category ?? ""} ${props.type ?? ""} ${fallbackName}`.toUpperCase();
  if (hay.includes("FEEDER")) return "feeder";
  if (hay.includes("DROP")) return "drop";
  return "distribution";
}

function extractRawCode(props: Record<string, unknown>): string {
  const val = props.code ?? props.name ?? props.Name ?? props.CODE ?? props.NAME ?? "";
  return String(val).trim();
}

function pointToDraft(coords: number[], props: Record<string, unknown>, rawCode: string, seq: string, idx: number, stamp: number): CadDraftItem {
  const kind = detectNodeKind(props, rawCode);
  const code = rawCode || `${kind.toUpperCase()}-IMP-${seq}`;
  return {
    id: `cad-${kind}-${stamp}-${idx}`, kind, code, name: String(props.name || code),
    coordinates: [coords[0], coords[1]],
    totalPort: kind === "odp" ? Number(props.total_port ?? props.fiber_count) || 8 : undefined,
    ownershipType: kind === "pole" ? "OWN" : undefined,
    notes: props.notes ? String(props.notes) : undefined,
  };
}

function featureToDraftItem(f: Feature, idx: number, stamp: number): CadDraftItem | null {
  const g = f.geometry;
  if (!g) return null;
  const props = (f.properties || {}) as Record<string, unknown>;
  const rawCode = extractRawCode(props);
  const seq = String(idx + 1).padStart(3, "0");

  if (g.type === "Point") return pointToDraft(g.coordinates, props, rawCode, seq, idx, stamp);
  if (g.type === "LineString") {
    const tier = detectCableTier(props, rawCode);
    const spec = cableSpecForTier(tier);
    const coords = g.coordinates.map((c): [number, number] => [c[0], c[1]]);
    return {
      id: `cad-cable-${stamp}-${idx}`, kind: "cable", code: rawCode || `${spec.prefix}-IMP-${seq}`,
      cableTier: tier, fiberCount: Number(props.fiber_count ?? props.cores) || spec.fiberCount,
      coordinates: coords, lengthMeters: polylineLengthMeters(coords),
    };
  }
  if (g.type === "Polygon") {
    const ring = (g.coordinates[0] || []).map((c): [number, number] => [c[0], c[1]]);
    if (ring.length < 3) return null;
    const code = rawCode || `ZN-IMP-${seq}`;
    const validColor = typeof props.fill_color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(props.fill_color);
    return {
      id: `cad-zone-${stamp}-${idx}`, kind: "zone", code, name: String(props.name || code),
      zoneType: "CLUSTER_BOUNDARY", fillColor: validColor ? (props.fill_color as string) : "#38bdf8",
      areaSqm: polygonAreaSqm(ring), perimeterM: polygonPerimeterMeters(ring), coordinates: ring,
    };
  }
  return null;
}

export function convertGeoJsonToDraftItems(fc: FeatureCollection, existingCount: number): { items: CadDraftItem[]; skippedCap: number } {
  const remaining = Math.max(0, MAX_CAD_IMPORT_FEATURES - existingCount);
  const stamp = Date.now();
  const items: CadDraftItem[] = [];
  let skippedCap = 0;

  fc.features.forEach((f, idx) => {
    if (items.length >= remaining) {
      skippedCap++;
      return;
    }
    const item = featureToDraftItem(f, idx, stamp);
    if (item) items.push(item);
  });

  return { items, skippedCap };
}
