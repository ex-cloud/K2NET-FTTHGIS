import * as React from "react";
import {
  Compass,
  ExternalLink,
  List,
  Loader2,
  Map as MapIcon,
  MapPin,
  Navigation,
  Search,
  WifiOff,
} from "lucide-react";
import { Badge, Button, Card, CardContent, Input, useTheme } from "@k2net/ui";
import { Map, Marker, NavigationControl, getBasemapStyle } from "@k2net/map";
import { useTranslation } from "@k2net/i18n";
import { computeHaversineMeters, type FieldOfflineOdpItem } from "../../lib/field-ops";
import type { FieldOpsSessionState } from "./useFieldOpsSession";

interface FieldOdpMapTabProps {
  session: FieldOpsSessionState;
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

export function FieldOdpMapTab({ session }: FieldOdpMapTabProps) {
  const { t } = useTranslation();
  const { resolvedTheme } = useTheme();
  const [viewMode, setViewMode] = React.useState<"map" | "list">(() =>
    session.isOnline ? "map" : "list"
  );
  const [search, setSearch] = React.useState("");
  const [selectedOdp, setSelectedOdp] = React.useState<FieldOfflineOdpItem | null>(null);

  const mapStyle = React.useMemo(
    () => getBasemapStyle({ theme: resolvedTheme === "dark" ? "dark" : "light" }),
    [resolvedTheme]
  );

  const filteredOdps = React.useMemo(() => {
    const list = session.offlinePack?.odps ?? [];
    const q = search.trim().toLowerCase();
    const filtered = list.filter((odp) => {
      if (session.selectedProjectId && odp.projectId !== session.selectedProjectId) {
        return false;
      }
      if (!q) return true;
      return (
        odp.code.toLowerCase().includes(q) ||
        (odp.address ?? "").toLowerCase().includes(q)
      );
    });

    if (session.currentGps) {
      const { latitude, longitude } = session.currentGps;
      return [...filtered].sort((a, b) => {
        const distA =
          a.latitude !== null && a.longitude !== null
            ? computeHaversineMeters(latitude, longitude, a.latitude, a.longitude)
            : Number.MAX_SAFE_INTEGER;
        const distB =
          b.latitude !== null && b.longitude !== null
            ? computeHaversineMeters(latitude, longitude, b.latitude, b.longitude)
            : Number.MAX_SAFE_INTEGER;
        return distA - distB;
      });
    }
    return filtered;
  }, [session.offlinePack, session.selectedProjectId, session.currentGps, search]);

  const initialCenter = React.useMemo(() => {
    if (session.currentGps) {
      return { latitude: session.currentGps.latitude, longitude: session.currentGps.longitude, zoom: 15 };
    }
    const firstWithCoords = filteredOdps.find((o) => o.latitude !== null && o.longitude !== null);
    if (firstWithCoords && firstWithCoords.latitude !== null && firstWithCoords.longitude !== null) {
      return { latitude: firstWithCoords.latitude, longitude: firstWithCoords.longitude, zoom: 14 };
    }
    return { latitude: -6.9175, longitude: 107.6191, zoom: 12 };
  }, [session.currentGps, filteredOdps]);

  const openExternalNav = (lat: number, lng: number, provider: "google" | "osm") => {
    const url =
      provider === "google"
        ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`
        : `https://www.openstreetmap.org/directions?to=${encodeURIComponent(`${lat},${lng}`)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="space-y-3">
      {/* Controls Row */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("fieldOps.map_search_odp")}
            className="pl-8 h-9 text-xs"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void session.captureCurrentGps()}
            disabled={session.isCapturingGps}
          >
            {session.isCapturingGps ? (
              <Loader2 className="size-3.5 mr-1 animate-spin" />
            ) : (
              <Compass className="size-3.5 mr-1" />
            )}
            {t("fieldOps.map_locate_me")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={viewMode === "map" ? "default" : "outline"}
            onClick={() => setViewMode("map")}
          >
            <MapIcon className="size-3.5 mr-1" />
            {t("fieldOps.map_mode_map")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={viewMode === "list" ? "default" : "outline"}
            onClick={() => setViewMode("list")}
          >
            <List className="size-3.5 mr-1" />
            {t("fieldOps.map_mode_list")}
          </Button>
        </div>
      </div>

      {!session.isOnline && (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <WifiOff className="size-3.5 shrink-0" />
          <span>{t("fieldOps.map_offline_notice")}</span>
        </div>
      )}

      {/* Interactive Map View */}
      {viewMode === "map" && (
        <div className="space-y-2.5">
          <div className="h-[360px] sm:h-[440px] w-full rounded-lg overflow-hidden border border-border bg-card relative">
            <Map
              initialViewState={initialCenter}
              mapStyle={mapStyle}
              style={{ width: "100%", height: "100%" }}
            >
              <NavigationControl position="top-right" />
              {session.currentGps && (
                <Marker
                  latitude={session.currentGps.latitude}
                  longitude={session.currentGps.longitude}
                  anchor="center"
                >
                  <div
                    className="size-4 rounded-full bg-primary border-2 border-background shadow-md"
                    title={t("fieldOps.map_locate_me")}
                  />
                </Marker>
              )}
              {filteredOdps.map((odp) => {
                if (odp.latitude === null || odp.longitude === null) return null;
                const isSelected = selectedOdp?.id === odp.id;
                return (
                  <Marker
                    key={odp.id}
                    latitude={odp.latitude}
                    longitude={odp.longitude}
                    anchor="bottom"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedOdp(odp)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold border shadow-sm transition-transform cursor-pointer ${
                        isSelected
                          ? "bg-primary text-primary-foreground border-primary scale-110"
                          : "bg-card text-foreground border-border hover:scale-105"
                      }`}
                    >
                      {odp.code}
                    </button>
                  </Marker>
                );
              })}
            </Map>
          </div>

          {selectedOdp && (
            <OdpCoordinateCard
              odp={selectedOdp}
              gps={session.currentGps}
              onNavigate={openExternalNav}
            />
          )}
        </div>
      )}

      {/* Offline Coordinate List View */}
      {viewMode === "list" && (
        <div className="space-y-2">
          {filteredOdps.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center space-y-2">
                <MapPin className="size-7 mx-auto text-muted-foreground/60" />
                <p className="text-xs text-muted-foreground">{t("fieldOps.map_empty_odp")}</p>
              </CardContent>
            </Card>
          ) : (
            filteredOdps.map((odp) => (
              <OdpCoordinateCard
                key={odp.id}
                odp={odp}
                gps={session.currentGps}
                onNavigate={openExternalNav}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}

function OdpCoordinateCard({
  odp,
  gps,
  onNavigate,
}: {
  odp: FieldOfflineOdpItem;
  gps: { latitude: number; longitude: number } | null;
  onNavigate: (lat: number, lng: number, provider: "google" | "osm") => void;
}) {
  const { t } = useTranslation();
  const hasCoords = odp.latitude !== null && odp.longitude !== null;
  const distanceMeters =
    hasCoords && gps
      ? computeHaversineMeters(gps.latitude, gps.longitude, odp.latitude!, odp.longitude!)
      : null;

  return (
    <Card className="border-border/80">
      <CardContent className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-mono font-semibold text-foreground">{odp.code}</span>
            <Badge variant="outline" className="text-[10px]">
              {odp.status}
            </Badge>
            {distanceMeters !== null && (
              <Badge variant="secondary" className="text-[10px] font-mono">
                {t("fieldOps.map_distance_away", { distance: formatDistance(distanceMeters) })}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {t("fieldOps.map_odp_ports", {
              available: odp.availablePort ?? 0,
              total: odp.totalPort ?? 0,
              used: odp.usedPort ?? 0,
            })}
          </p>
          {odp.address && (
            <p className="text-[11px] text-muted-foreground truncate">{odp.address}</p>
          )}
          {hasCoords && (
            <p className="text-[11px] font-mono text-muted-foreground">
              {odp.latitude!.toFixed(6)}, {odp.longitude!.toFixed(6)}
            </p>
          )}
        </div>
        {hasCoords && (
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="default"
              onClick={() => onNavigate(odp.latitude!, odp.longitude!, "google")}
            >
              <Navigation className="size-3.5 mr-1" />
              {t("fieldOps.map_nav_google")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onNavigate(odp.latitude!, odp.longitude!, "osm")}
            >
              <ExternalLink className="size-3.5 mr-1" />
              {t("fieldOps.map_nav_osm")}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
