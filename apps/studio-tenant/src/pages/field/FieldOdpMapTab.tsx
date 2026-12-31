import * as React from "react";
import {
  Compass,
  ExternalLink,
  Layers,
  List,
  Loader2,
  Map as MapIcon,
  MapPin,
  Navigation,
  Search,
  WifiOff,
} from "lucide-react";
import { Badge, Button, Card, CardContent, Input, useTheme } from "@k2net/ui";
import {
  Map,
  Marker,
  NavigationControl,
  getBasemapStyle,
  type BasemapMode,
  type MapRef,
  type StyleSpecification,
} from "@k2net/map";
import { useTranslation } from "@k2net/i18n";
import {
  computeHaversineMeters,
  type FieldOfflineOdpItem,
  type FieldOfflineTaskItem,
} from "../../lib/field-ops";
import type { FieldOpsSessionState } from "./useFieldOpsSession";

interface FieldOdpMapTabProps {
  session: FieldOpsSessionState;
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

type FieldBasemapPreset = "satellite-hybrid" | "satellite" | "streets" | "dark" | "light";

const BASEMAP_STORAGE_KEY = "k2net_field_ops_basemap";

function readInitialBasemap(resolvedTheme: string | undefined): FieldBasemapPreset {
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem(BASEMAP_STORAGE_KEY);
      if (
        saved === "satellite-hybrid" ||
        saved === "satellite" ||
        saved === "streets" ||
        saved === "dark" ||
        saved === "light"
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
  }
  return resolvedTheme === "light" ? "light" : "satellite-hybrid";
}

function buildOfflineEmptyStyle(resolvedTheme: string | undefined): StyleSpecification {
  return {
    version: 8,
    name: "K2NET Offline Grid",
    sources: {},
    layers: [
      {
        id: "offline-bg",
        type: "background",
        paint: {
          "background-color": resolvedTheme === "light" ? "#f4f4f5" : "#18181b",
        },
      },
    ],
  };
}

function buildFieldBasemapStyle(
  preset: FieldBasemapPreset,
  resolvedTheme: string | undefined,
  isOnline: boolean
): StyleSpecification {
  if (!isOnline) {
    return buildOfflineEmptyStyle(resolvedTheme);
  }
  const theme: "dark" | "light" = resolvedTheme === "light" ? "light" : "dark";
  return getBasemapStyle({ mode: preset as BasemapMode, theme });
}

function BasemapModeSwitcher({
  value,
  onChange,
}: {
  value: FieldBasemapPreset;
  onChange: (next: FieldBasemapPreset) => void;
}) {
  const { t } = useTranslation();
  const options: ReadonlyArray<
    readonly [FieldBasemapPreset, "fieldOps.map_basemap_hybrid" | "fieldOps.map_basemap_satellite" | "fieldOps.map_basemap_streets" | "fieldOps.map_basemap_dark" | "fieldOps.map_basemap_light"]
  > = [
    ["satellite-hybrid", "fieldOps.map_basemap_hybrid"],
    ["satellite", "fieldOps.map_basemap_satellite"],
    ["streets", "fieldOps.map_basemap_streets"],
    ["dark", "fieldOps.map_basemap_dark"],
    ["light", "fieldOps.map_basemap_light"],
  ];

  return (
    <div className="absolute top-2.5 left-2.5 z-10 flex flex-wrap items-center gap-1 rounded-md border border-border bg-card/90 backdrop-blur px-1.5 py-1 shadow-sm max-w-[calc(100%-3.5rem)]">
      <Layers className="size-3.5 text-muted-foreground mx-0.5 shrink-0" />
      {options.map(([key, labelKey]) => (
        <Button
          key={key}
          type="button"
          size="xs"
          variant={value === key ? "default" : "ghost"}
          className="h-6 px-2 text-[11px]"
          onClick={() => onChange(key)}
        >
          {t(labelKey)}
        </Button>
      ))}
    </div>
  );
}

export function FieldOdpMapTab({ session }: FieldOdpMapTabProps) {
  const { t } = useTranslation();
  const { resolvedTheme } = useTheme();
  const mapRef = React.useRef<MapRef | null>(null);
  const [viewMode, setViewMode] = React.useState<"map" | "list">(() =>
    session.isOnline ? "map" : "list"
  );
  const [basemapPreset, setBasemapPreset] = React.useState<FieldBasemapPreset>(() =>
    readInitialBasemap(resolvedTheme)
  );
  const [search, setSearch] = React.useState("");
  const [selectedOdp, setSelectedOdp] = React.useState<FieldOfflineOdpItem | null>(null);
  const [selectedTask, setSelectedTask] = React.useState<FieldOfflineTaskItem | null>(null);

  React.useEffect(() => {
    if (!session.isOnline) {
      setViewMode("list");
    }
  }, [session.isOnline]);

  const handleLocateMe = React.useCallback(async () => {
    const acquired = await session.captureCurrentGps();
    if (acquired && mapRef.current) {
      mapRef.current.flyTo({
        center: [acquired.longitude, acquired.latitude],
        zoom: 17,
        duration: 700,
      });
    }
  }, [session]);

  const handleBasemapChange = React.useCallback((next: FieldBasemapPreset) => {
    setBasemapPreset(next);
    try {
      window.localStorage.setItem(BASEMAP_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const mapStyle = React.useMemo(
    () => buildFieldBasemapStyle(basemapPreset, resolvedTheme, session.isOnline),
    [basemapPreset, resolvedTheme, session.isOnline]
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

  const filteredTasksWithCoords = React.useMemo(() => {
    const list = session.offlinePack?.tasks ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((task) => {
      if (task.latitude === null || task.longitude === null) return false;
      if (session.selectedProjectId && task.projectId !== session.selectedProjectId) {
        return false;
      }
      if (!q) return true;
      return (
        task.title.toLowerCase().includes(q) ||
        task.id.toLowerCase().includes(q)
      );
    });
  }, [session.offlinePack, session.selectedProjectId, search]);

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
            onClick={() => void handleLocateMe()}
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
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            <Badge variant="outline" className="text-[10px] font-mono">
              {t("fieldOps.map_legend_odp", { count: filteredOdps.length })}
            </Badge>
            <Badge variant="destructive" className="text-[10px] font-mono">
              {t("fieldOps.map_legend_wo", { count: filteredTasksWithCoords.length })}
            </Badge>
            {session.currentGps && (
              <Badge variant="secondary" className="text-[10px] font-mono">
                {t("fieldOps.wo_gps_acquired", {
                  lat: session.currentGps.latitude.toFixed(5),
                  lng: session.currentGps.longitude.toFixed(5),
                  acc: Math.round(session.currentGps.accuracyMeters ?? 0),
                })}
              </Badge>
            )}
          </div>
          <div className="h-[360px] sm:h-[440px] w-full rounded-lg overflow-hidden border border-border bg-card relative">
            {session.isOnline && (
              <BasemapModeSwitcher value={basemapPreset} onChange={handleBasemapChange} />
            )}
            <Map
              ref={mapRef}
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
                      onClick={() => {
                        setSelectedOdp(odp);
                        setSelectedTask(null);
                      }}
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
              {filteredTasksWithCoords.map((task) => {
                const isSelected = selectedTask?.id === task.id;
                return (
                  <Marker
                    key={`wo-${task.id}`}
                    latitude={task.latitude!}
                    longitude={task.longitude!}
                    anchor="bottom"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTask(task);
                        setSelectedOdp(null);
                      }}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold border shadow-sm transition-transform cursor-pointer ${
                        isSelected
                          ? "bg-destructive text-destructive-foreground border-destructive scale-110"
                          : "bg-destructive/90 text-destructive-foreground border-destructive/80 hover:scale-105"
                      }`}
                    >
                      WO #{task.id.slice(0, 6).toUpperCase()}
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

          {selectedTask && (
            <WorkOrderMapCard
              task={selectedTask}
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

function WorkOrderMapCard({
  task,
  gps,
  onNavigate,
}: {
  task: FieldOfflineTaskItem;
  gps: { latitude: number; longitude: number } | null;
  onNavigate: (lat: number, lng: number, provider: "google" | "osm") => void;
}) {
  const { t } = useTranslation();
  const hasCoords = task.latitude !== null && task.longitude !== null;
  const distanceMeters =
    hasCoords && gps
      ? computeHaversineMeters(gps.latitude, gps.longitude, task.latitude!, task.longitude!)
      : null;

  return (
    <Card className="border-destructive/40">
      <CardContent className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-mono font-semibold text-foreground">
              #{task.id.slice(0, 8).toUpperCase()}
            </span>
            <Badge variant="destructive" className="text-[10px]">
              {task.priority}
            </Badge>
            <Badge variant="secondary" className="text-[10px]">
              {task.status}
            </Badge>
            {distanceMeters !== null && (
              <Badge variant="outline" className="text-[10px] font-mono">
                {t("fieldOps.map_distance_away", { distance: formatDistance(distanceMeters) })}
              </Badge>
            )}
          </div>
          <p className="text-sm font-medium text-foreground truncate">{task.title}</p>
          {hasCoords && (
            <p className="text-[11px] font-mono text-muted-foreground">
              {task.latitude!.toFixed(6)}, {task.longitude!.toFixed(6)}
            </p>
          )}
        </div>
        {hasCoords && (
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="default"
              onClick={() => onNavigate(task.latitude!, task.longitude!, "google")}
            >
              <Navigation className="size-3.5 mr-1" />
              {t("fieldOps.map_nav_google")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onNavigate(task.latitude!, task.longitude!, "osm")}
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
