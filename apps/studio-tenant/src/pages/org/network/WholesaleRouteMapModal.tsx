import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { getBasemapStyle, maplibregl, type BasemapMode } from "@k2net/map";
import { Loader2, Map as MapIcon } from "lucide-react";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import type { WholesaleLease, WholesaleRouteGeoJson } from "./wholesale-types";

function extractAllLngLats(fc: WholesaleRouteGeoJson): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (const feat of fc.features || []) {
    const coords = feat.geometry?.coordinates;
    if (!Array.isArray(coords)) continue;
    for (const entry of coords) {
      if (Array.isArray(entry) && typeof entry[0] === "number" && typeof entry[1] === "number") {
        pts.push([entry[0], entry[1]]);
      } else if (Array.isArray(entry)) {
        for (const sub of entry) {
          if (Array.isArray(sub) && typeof sub[0] === "number" && typeof sub[1] === "number") {
            pts.push([sub[0], sub[1]]);
          }
        }
      }
    }
  }
  return pts;
}

export function WholesaleRouteMapModal({
  lease,
  onClose,
}: {
  lease: WholesaleLease | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const mapContainerRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<maplibregl.Map | null>(null);
  const [basemapMode, setBasemapMode] = React.useState<BasemapMode>("satellite-hybrid");

  const { data: geoJson, isLoading } = useQuery<WholesaleRouteGeoJson>({
    queryKey: ["wholesale-route-geojson", lease?.id],
    queryFn: () =>
      apiClient<WholesaleRouteGeoJson>(
        `/api/v1/commercial/wholesale-leases/${encodeURIComponent(lease!.id)}/route-geojson`
      ),
    enabled: Boolean(lease?.id),
    staleTime: 15 * 1000,
  });

  React.useEffect(() => {
    if (!lease || !geoJson || !mapContainerRef.current) return;
    if (!geoJson.features || geoJson.features.length === 0) return;

    const pts = extractAllLngLats(geoJson);
    const center: [number, number] = pts.length > 0 ? pts[0] : [107.6191, -6.9175];

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: getBasemapStyle({
        mode: basemapMode,
        provider: basemapMode === "satellite-hybrid" ? "esri" : "carto",
      }),
      center,
      zoom: 14,
      attributionControl: false,
    });
    mapRef.current = map;

    map.on("load", () => {
      map.addSource("wholesale-route", {
        type: "geojson",
        data: geoJson as unknown as GeoJSON.FeatureCollection,
      });
      map.addLayer({
        id: "wholesale-route-casing",
        type: "line",
        source: "wholesale-route",
        paint: {
          "line-color": "#09090b",
          "line-width": 7,
          "line-opacity": 0.8,
        },
      });
      map.addLayer({
        id: "wholesale-route-line",
        type: "line",
        source: "wholesale-route",
        paint: {
          "line-color": "#22c55e",
          "line-width": 4,
        },
      });

      if (pts.length >= 2) {
        const bounds = new maplibregl.LngLatBounds(pts[0], pts[0]);
        pts.forEach((p) => bounds.extend(p));
        map.fitBounds(bounds, { padding: 48, maxZoom: 16, duration: 400 });
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [basemapMode, geoJson, lease]);

  const features = geoJson?.features || [];

  return (
    <Dialog open={Boolean(lease)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl border-border/80 bg-card">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-2">
            <MapIcon className="size-4 text-primary" />
            {t("gis.wholesale_map_title", { contract: lease?.contractNumber || "" })}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {t("gis.wholesale_map_desc", { lessee: lease?.lesseeCompanyName || "" })}
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="h-[340px] flex items-center justify-center rounded-md border border-border/50 bg-muted/20">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : features.length === 0 ? (
          <div className="h-[220px] flex flex-col items-center justify-center rounded-md border border-border/50 bg-muted/20 text-center px-6 gap-2">
            <MapIcon className="size-6 text-muted-foreground/60" />
            <p className="text-xs text-muted-foreground">{t("gis.wholesale_map_empty")}</p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-end gap-1.5">
              {(
                [
                  { id: "satellite-hybrid", label: t("gis.cad_basemap_sat_hybrid") },
                  { id: "dark", label: t("gis.cad_basemap_dark") },
                  { id: "light", label: t("gis.cad_basemap_light") },
                ] as const
              ).map((opt) => (
                <Button
                  key={opt.id}
                  type="button"
                  size="xs"
                  variant={basemapMode === opt.id ? "default" : "outline"}
                  onClick={() => setBasemapMode(opt.id)}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
            <div
              ref={mapContainerRef}
              className="h-[360px] w-full rounded-md border border-border/60 overflow-hidden bg-muted/20"
            />
            <div className="flex flex-wrap gap-2">
              {features.map((feat) => (
                <Badge key={feat.properties.cableId} variant="outline" className="text-[11px] font-mono">
                  {feat.properties.code} · {Math.round(feat.properties.lengthMeters)}m · Cores:{" "}
                  {feat.properties.leasedCores.map((c) => `#${c}`).join(", ")}
                </Badge>
              ))}
            </div>
          </div>
        )}

        <DialogFooter>
          <Button type="button" size="sm" variant="outline" onClick={onClose}>
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
