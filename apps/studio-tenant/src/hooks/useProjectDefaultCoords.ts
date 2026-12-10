import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "../lib/api-client";
import { getCurrentOrgSlug } from "../lib/domain";
import { useMapStore } from "../store/map-store";

interface GeoJsonPolygonLike {
  type?: string;
  coordinates?: number[][][];
}

interface ProjectCoordsResponse {
  id: string;
  centerLat?: number;
  centerLng?: number;
  defaultZoom?: number;
  boundaryGeom?: GeoJsonPolygonLike | null;
}

function extractPolygonCentroid(geom?: GeoJsonPolygonLike | null): { lat: number; lng: number } | null {
  if (!geom || geom.type !== "Polygon" || !Array.isArray(geom.coordinates)) return null;
  const ring = geom.coordinates[0];
  if (!Array.isArray(ring) || ring.length === 0) return null;
  let sumLng = 0;
  let sumLat = 0;
  let count = 0;
  for (const pt of ring) {
    if (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
      sumLng += pt[0];
      sumLat += pt[1];
      count += 1;
    }
  }
  if (count === 0) return null;
  return { lat: Number((sumLat / count).toFixed(6)), lng: Number((sumLng / count).toFixed(6)) };
}

/**
 * Resolves live WGS84 center coordinates from the active project in PostgreSQL
 * (via /api/v1/organizations/{orgSlug}/projects/{projectId} boundaryGeom centroid,
 * fallback: user's last map viewport in useMapStore) — zero hardcoded city coordinates.
 */
export function useProjectDefaultCoords(projectId?: string) {
  const mapCenter = useMapStore((s) => s.mapCenter);
  const orgSlug = getCurrentOrgSlug();

  const { data } = useQuery<ProjectCoordsResponse | null>({
    queryKey: ["project-default-coords", orgSlug, projectId],
    enabled: Boolean(orgSlug && projectId),
    queryFn: () =>
      apiClient<ProjectCoordsResponse>(
        `/api/v1/organizations/${encodeURIComponent(orgSlug || "")}/projects/${encodeURIComponent(projectId || "")}`
      ).catch(() => null),
    staleTime: 5 * 60 * 1000,
  });

  const centroid = extractPolygonCentroid(data?.boundaryGeom);
  const lat =
    typeof data?.centerLat === "number" && Number.isFinite(data.centerLat)
      ? data.centerLat
      : centroid
        ? centroid.lat
        : mapCenter.lat;
  const lng =
    typeof data?.centerLng === "number" && Number.isFinite(data.centerLng)
      ? data.centerLng
      : centroid
        ? centroid.lng
        : mapCenter.lng;
  const zoom =
    typeof data?.defaultZoom === "number" && Number.isFinite(data.defaultZoom)
      ? data.defaultZoom
      : mapCenter.zoom;

  return React.useMemo(() => ({ lat, lng, zoom }), [lat, lng, zoom]);
}
