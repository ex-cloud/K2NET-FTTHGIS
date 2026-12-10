export type CadTool = "pan" | "feeder" | "distribution" | "drop" | "odc" | "odp";

export interface DraftCableItem {
  id: string;
  kind: "cable";
  code: string;
  cableTier: "feeder" | "distribution" | "drop";
  fiberCount: number;
  coordinates: [number, number][];
  lengthMeters: number;
}

export interface DraftNodeItem {
  id: string;
  kind: "odc" | "odp";
  code: string;
  coordinates: [number, number];
}

export type CadDraftItem = DraftCableItem | DraftNodeItem;

export function haversineMeters(a: [number, number], b: [number, number]): number {
  const r = 6371000;
  const dLat = ((b[1] - a[1]) * Math.PI) / 180;
  const dLng = ((b[0] - a[0]) * Math.PI) / 180;
  const lat1 = (a[1] * Math.PI) / 180;
  const lat2 = (b[1] * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(r * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
}

export function polylineLengthMeters(coords: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i += 1) {
    total += haversineMeters(coords[i - 1], coords[i]);
  }
  return total;
}

export function cableSpecForTool(tool: "feeder" | "distribution" | "drop") {
  if (tool === "feeder") return { prefix: "CAB-FDR", fiberCount: 48 };
  if (tool === "distribution") return { prefix: "CAB-DIST", fiberCount: 24 };
  return { prefix: "CAB-DRP", fiberCount: 4 };
}

export function buildDraftFeatureCollection(
  items: CadDraftItem[],
  activeLine: [number, number][]
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];

  for (const item of items) {
    if (item.kind === "cable") {
      features.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: item.coordinates },
        properties: { code: item.code, kind: item.cableTier },
      });
    } else {
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: item.coordinates },
        properties: { code: item.code, kind: item.kind },
      });
    }
  }

  if (activeLine.length >= 2) {
    features.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: activeLine },
      properties: { code: "DRAWING", kind: "active" },
    });
  }

  for (const pt of activeLine) {
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: pt },
      properties: { code: "", kind: "vertex" },
    });
  }

  return { type: "FeatureCollection", features };
}
