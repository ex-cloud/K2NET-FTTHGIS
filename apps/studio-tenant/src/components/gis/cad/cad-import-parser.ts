import type { Feature, FeatureCollection, Geometry } from "geojson";
import { getApiAuthToken, getImpersonationSessionId } from "../../../lib/api-client";
import { extractTenantSlug } from "../../../lib/keycloak-config";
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

export class QgisProjectFileError extends Error {
  readonly referencedFiles: string[];
  constructor(referencedFiles: string[]) {
    super("QGIS_PROJECT_FILE");
    this.name = "QgisProjectFileError";
    this.referencedFiles = referencedFiles;
  }
}

async function parseViaServer(file: File): Promise<{ format: string; featureCollection?: FeatureCollection; kmlText?: string; referencedFiles?: string[] }> {
  const form = new FormData();
  form.append("file", file);
  const headers: Record<string, string> = {};
  const token = getApiAuthToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const slug = extractTenantSlug();
  if (slug) headers["X-Tenant-ID"] = slug;
  const imp = getImpersonationSessionId();
  if (imp) headers["X-Impersonation-Session-Id"] = imp;

  const res = await fetch("/api/v1/network/cad/import/parse", {
    method: "POST",
    credentials: "include",
    headers,
    body: form,
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(errBody?.message || `Import failed (HTTP ${res.status}).`);
  }
  return (await res.json()) as { format: string; featureCollection?: FeatureCollection; kmlText?: string; referencedFiles?: string[] };
}

function extractQgsReferencedFiles(text: string): string[] {
  const refs = new Set<string>();
  const re = /<datasource>([^<]+)<\/datasource>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null && refs.size < 10) {
    const pathOnly = match[1].split("|")[0].trim();
    if (!pathOnly || pathOnly.includes("type=xyz") || pathOnly.startsWith("http")) continue;
    const base = pathOnly.split(/[/\\]/).pop()?.trim();
    if (base) refs.add(base);
  }
  return Array.from(refs);
}

async function loadRawFeatures(file: File): Promise<Feature[]> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".qgs")) {
    throw new QgisProjectFileError(extractQgsReferencedFiles(await file.text()));
  }
  if (lower.endsWith(".gpkg") || lower.endsWith(".kmz") || lower.endsWith(".qgz")) {
    const parsed = await parseViaServer(file);
    if (parsed.format === "qgz_project") {
      throw new QgisProjectFileError(parsed.referencedFiles || []);
    }
    if (parsed.format === "kml" && parsed.kmlText) {
      const kmlFile = new File([parsed.kmlText], file.name.replace(/\.kmz$/i, ".kml"), { type: "application/vnd.google-earth.kml+xml" });
      const geo = await prepareGeoJsonUploadFile(kmlFile, { preserveAllTypes: true });
      const json = JSON.parse(await geo.text()) as Partial<FeatureCollection>;
      return Array.isArray(json.features) ? (json.features as Feature[]) : [];
    }
    return Array.isArray(parsed.featureCollection?.features) ? parsed.featureCollection.features : [];
  }
  if (lower.endsWith(".shp")) {
    const shpModule = await import("shpjs");
    const geoms = shpModule.parseShp(await file.arrayBuffer());
    return geoms.map((geometry, idx): Feature => ({ type: "Feature", geometry, properties: { code: `SHP-${idx + 1}` } }));
  }
  if (lower.endsWith(".zip")) {
    const shpModule = await import("shpjs");
    const parsed = await shpModule.default(await file.arrayBuffer());
    const collections = Array.isArray(parsed) ? parsed : [parsed];
    return collections.flatMap((fc) => (fc && Array.isArray(fc.features) ? fc.features : []));
  }
  if (lower.endsWith(".kml") || lower.endsWith(".geojson") || lower.endsWith(".json")) {
    const prepared = lower.endsWith(".kml") ? await prepareGeoJsonUploadFile(file, { preserveAllTypes: true }) : file;
    const json = JSON.parse(await prepared.text()) as Partial<FeatureCollection>;
    if (json.type === "FeatureCollection" && Array.isArray(json.features)) {
      return json.features as Feature[];
    }
    throw new Error("Invalid GeoJSON: expected a FeatureCollection.");
  }
  throw new Error("Unsupported format. Upload .gpkg, .kml, .kmz, .geojson, .shp, or Shapefile .zip.");
}

export async function parseSpatialFileToGeoJson(file: File): Promise<ParsedOverlayResult> {
  if (file.size > MAX_CAD_IMPORT_BYTES) {
    throw new Error("File exceeds maximum allowed size of 15 MB.");
  }
  const rawFeatures = await loadRawFeatures(file);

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
  const hay = `${props.layer ?? ""} ${props.type ?? ""} ${props.kind ?? ""} ${props.folder ?? ""} ${props.styleUrl ?? ""} ${fallbackName}`.toUpperCase();
  if (hay.includes("POP")) return "pop";
  if (hay.includes("ODC")) return "odc";
  if (hay.includes("ODP") || hay.includes("FAT")) return "odp";
  if (hay.includes("CLOSURE") || /\b(JC|JB)\b/.test(hay) || hay.includes("_JB")) return "closure";
  if (hay.includes("HOMEPASS") || /\bHP\b/.test(hay)) return "homepass";
  if (hay.includes("TIANG") || hay.includes("POLE") || hay.includes("_EP") || hay.includes("_NP")) return "pole";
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
