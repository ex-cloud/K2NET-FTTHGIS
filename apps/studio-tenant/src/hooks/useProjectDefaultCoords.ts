import { useQuery } from "@tanstack/react-query";
import { apiClient } from "../lib/api-client";
import { useMapStore } from "../store/map-store";

interface ProjectCoordsResponse {
  id: string;
  centerLat?: number;
  centerLng?: number;
  defaultZoom?: number;
}

/**
 * Resolves live WGS84 center coordinates from the active project in PostgreSQL
 * (fallback: user's last map viewport in useMapStore) — zero hardcoded city coordinates.
 */
export function useProjectDefaultCoords(projectId?: string) {
  const mapCenter = useMapStore((s) => s.mapCenter);

  const { data } = useQuery<ProjectCoordsResponse | null>({
    queryKey: ["project-default-coords", projectId],
    enabled: Boolean(projectId),
    queryFn: () =>
      apiClient<ProjectCoordsResponse>(`/api/v1/projects/${encodeURIComponent(projectId || "")}`)
        .catch(() => null),
    staleTime: 5 * 60 * 1000,
  });

  const lat =
    typeof data?.centerLat === "number" && Number.isFinite(data.centerLat)
      ? data.centerLat
      : mapCenter.lat;
  const lng =
    typeof data?.centerLng === "number" && Number.isFinite(data.centerLng)
      ? data.centerLng
      : mapCenter.lng;
  const zoom =
    typeof data?.defaultZoom === "number" && Number.isFinite(data.defaultZoom)
      ? data.defaultZoom
      : mapCenter.zoom;

  return { lat, lng, zoom };
}
