import type { StyleSpecification } from "maplibre-gl";
import { PMTiles, type Source } from "pmtiles";
import { initPMTilesProtocol } from "../basemap";

/**
 * Registers an in-memory or filesystem-backed PMTiles archive under a canonical key
 * (e.g. `offline://bundle/<id>.pmtiles`) on the shared MapLibre PMTiles Protocol singleton
 * so MapLibre can stream vector tiles 100% offline.
 */
export function registerOfflinePmtilesArchive(source: Source): string {
  const protocol = initPMTilesProtocol();
  const archive = new PMTiles(source);
  protocol.add(archive);
  const key = source.getKey();
  return key.startsWith("pmtiles://") ? key : `pmtiles://${key}`;
}

/**
 * Builds a clean, zero-external-network MapLibre StyleSpecification backed by a local PMTiles archive.
 * Designed for Protomaps / OpenMapTiles vector layers with Monochrome Enterprise contrast.
 */
export function buildOfflinePmtilesStyle(
  pmtilesUrl: string,
  theme: "dark" | "light" = "dark",
  maxZoom = 18
): StyleSpecification {
  const isLight = theme === "light";
  const normalizedUrl = pmtilesUrl.startsWith("pmtiles://")
    ? pmtilesUrl
    : `pmtiles://${pmtilesUrl}`;

  return {
    version: 8,
    name: "K2NET Offline Vector Map (PMTiles)",
    sources: {
      offline_vector: {
        type: "vector",
        url: normalizedUrl,
        maxzoom: Math.min(18, Math.max(10, maxZoom)),
      },
    },
    layers: [
      {
        id: "offline-bg",
        type: "background",
        paint: {
          "background-color": isLight ? "#f4f4f5" : "#0e0e11",
        },
      },
      {
        id: "offline-water",
        type: "fill",
        source: "offline_vector",
        "source-layer": "water",
        paint: {
          "fill-color": isLight ? "#d4d4d8" : "#18181f",
        },
      },
      {
        id: "offline-landuse",
        type: "fill",
        source: "offline_vector",
        "source-layer": "landuse",
        paint: {
          "fill-color": isLight ? "#e4e4e7" : "#141418",
          "fill-opacity": 0.65,
        },
      },
      {
        id: "offline-buildings",
        type: "fill",
        source: "offline_vector",
        "source-layer": "buildings",
        minzoom: 13,
        paint: {
          "fill-color": isLight ? "#d4d4d8" : "#1f1f26",
          "fill-outline-color": isLight ? "#a1a1aa" : "#2e2e38",
        },
      },
      {
        id: "offline-roads-minor",
        type: "line",
        source: "offline_vector",
        "source-layer": "roads",
        paint: {
          "line-color": isLight ? "#a1a1aa" : "#3f3f46",
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.5, 16, 2.5],
        },
      },
      {
        id: "offline-roads-transport",
        type: "line",
        source: "offline_vector",
        "source-layer": "transportation",
        paint: {
          "line-color": isLight ? "#71717a" : "#52525b",
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 16, 3],
        },
      },
    ],
  };
}

export type { Source as PMTilesSource };
