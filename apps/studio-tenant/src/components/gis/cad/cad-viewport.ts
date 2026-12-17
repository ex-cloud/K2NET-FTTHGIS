import type { CadDraftItem } from "./cad-types";

export interface SavedMapViewport {
  lng: number;
  lat: number;
  zoom: number;
}

export function loadMapViewport(storageKey: string): SavedMapViewport | null {
  if (typeof window === "undefined" || !storageKey) return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedMapViewport>;
    if (
      typeof parsed.lng === "number" &&
      typeof parsed.lat === "number" &&
      typeof parsed.zoom === "number" &&
      Number.isFinite(parsed.lng) &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.zoom)
    ) {
      return { lng: parsed.lng, lat: parsed.lat, zoom: parsed.zoom };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveMapViewport(storageKey: string, viewport: SavedMapViewport): void {
  if (typeof window === "undefined" || !storageKey) return;
  try {
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        lng: Number(viewport.lng.toFixed(6)),
        lat: Number(viewport.lat.toFixed(6)),
        zoom: Number(viewport.zoom.toFixed(2)),
      })
    );
  } catch {
    // Ignore storage quota errors in restricted browsing modes
  }
}

export function computeDraftBounds(
  items: CadDraftItem[]
): [[number, number], [number, number]] | null {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;

  const visit = (pt: [number, number]) => {
    if (pt[0] < minLng) minLng = pt[0];
    if (pt[1] < minLat) minLat = pt[1];
    if (pt[0] > maxLng) maxLng = pt[0];
    if (pt[1] > maxLat) maxLat = pt[1];
  };

  for (const item of items) {
    if (item.kind === "cable" || item.kind === "zone") {
      item.coordinates.forEach(visit);
    } else {
      visit(item.coordinates);
    }
  }

  if (!Number.isFinite(minLng) || !Number.isFinite(minLat)) return null;
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

export function resolveInitialCadViewport(
  viewportKey: string,
  fallback: { lng: number; lat: number; zoom: number }
): { center: [number, number]; zoom: number } {
  const saved = loadMapViewport(viewportKey);
  if (saved) {
    return { center: [saved.lng, saved.lat], zoom: saved.zoom };
  }
  return { center: [fallback.lng, fallback.lat], zoom: Math.max(fallback.zoom, 15) };
}

export function fitMapToDrafts(
  map: { fitBounds: (bounds: [[number, number], [number, number]], opts: Record<string, unknown>) => void } | null,
  items: CadDraftItem[]
): void {
  const bounds = computeDraftBounds(items);
  if (bounds && map) {
    map.fitBounds(bounds, { padding: 80, maxZoom: 18, duration: 500 });
  }
}
