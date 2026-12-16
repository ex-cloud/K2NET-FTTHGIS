import * as React from "react";
import { useParams, useNavigate } from "@tanstack/react-router";
import {
  Flame,
  Info,
  Map as MapIcon,
} from "lucide-react";
import {
  Badge,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TierQuotaGuard,
  useTheme,
} from "@k2net/ui";
import {
  maplibregl,
  MAP_COLORS,
  getBasemapStyle,
  createTenantMvtSource,
  FTTH_HEATMAP_LAYERS,
  type BasemapMode,
} from "@k2net/map";
import { useMapStore } from "../../../store/map-store";
import { loadMapViewport, saveMapViewport } from "../../../components/gis/cad/cad-viewport";
import { getApiAuthToken, getImpersonationSessionId } from "../../../lib/api-client";
import { extractTenantSlug } from "../../../lib/keycloak-config";
import { useTenantSubscription } from "../../../hooks/useTenantSubscription";
import { useTranslation } from "@k2net/i18n";

function buildHeatmapPopupElement(
  code: string,
  address: string,
  signalDb: string,
  status: string,
  statusColor: string
): HTMLDivElement {
  const root = document.createElement("div");
  root.className = "min-w-[160px] space-y-1.5 text-[11px] font-sans text-foreground";

  const codeEl = document.createElement("div");
  codeEl.className = "font-mono text-xs font-semibold text-foreground";
  codeEl.textContent = code;
  root.appendChild(codeEl);

  if (address) {
    const addrEl = document.createElement("div");
    addrEl.className = "text-[10px] text-muted-foreground truncate";
    addrEl.textContent = address;
    root.appendChild(addrEl);
  }

  const rxRow = document.createElement("div");
  rxRow.className = "flex items-center justify-between gap-3 border-t border-border pt-1.5 text-[10px]";
  const rxLbl = document.createElement("span");
  rxLbl.className = "text-muted-foreground";
  rxLbl.textContent = "Optical Rx";
  const rxVal = document.createElement("span");
  rxVal.className = "font-mono font-semibold";
  rxVal.style.color = statusColor;
  rxVal.textContent = `${signalDb} dBm`;
  rxRow.appendChild(rxLbl);
  rxRow.appendChild(rxVal);
  root.appendChild(rxRow);

  const stRow = document.createElement("div");
  stRow.className = "flex items-center justify-between gap-3 text-[10px]";
  const stLbl = document.createElement("span");
  stLbl.className = "text-muted-foreground";
  stLbl.textContent = "Status";
  const stVal = document.createElement("span");
  stVal.className = "font-mono font-semibold";
  stVal.style.color = statusColor;
  stVal.textContent = status;
  stRow.appendChild(stLbl);
  stRow.appendChild(stVal);
  root.appendChild(stRow);

  return root;
}

export function HeatmapPage() {
  const { t } = useTranslation();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  const params = useParams({ strict: false }) as { projectId?: string };
  const navigate = useNavigate();
  const projectId = params?.projectId || "";
  const { canAccessHeatmap, tier } = useTenantSubscription();

  const mapContainer = React.useRef<HTMLDivElement>(null);
  const mapInstance = React.useRef<maplibregl.Map | null>(null);
  const popupRef = React.useRef<maplibregl.Popup | null>(null);
  const { mapCenter, setMapCenter } = useMapStore();
  const [basemapMode, setBasemapMode] = React.useState<BasemapMode>(isDark ? "dark" : "light");
  const appliedBasemapRef = React.useRef<BasemapMode>(basemapMode);
  const viewportKey = `k2net-map-viewport:${projectId}`;
  const initialCenterRef = React.useRef(loadMapViewport(viewportKey) || mapCenter);

  React.useEffect(() => {
    if (!canAccessHeatmap || !mapContainer.current || mapInstance.current) return;

    const basemapStyle = getBasemapStyle({
      mode: appliedBasemapRef.current,
    });

    const map = new maplibregl.Map({
      container: mapContainer.current,
      style: basemapStyle,
      center: [initialCenterRef.current.lng, initialCenterRef.current.lat],
      zoom: initialCenterRef.current.zoom,
      transformRequest: (url) => {
        const isSameOrigin =
          url.startsWith("/") ||
          (typeof window !== "undefined" && url.startsWith(window.location.origin));
        if (
          isSameOrigin &&
          (url.includes("/api/v1/network/mvt") || url.includes("/get_mvt_data") || url.includes("/tiles/"))
        ) {
          const token = getApiAuthToken();
          const headers: Record<string, string> = {};
          if (token) {
            headers.Authorization = `Bearer ${token}`;
          }
          const tenantSlug = extractTenantSlug();
          if (tenantSlug) {
            headers["X-Tenant-ID"] = tenantSlug;
          }
          const impSessionId = getImpersonationSessionId();
          if (impSessionId) {
            headers["X-Impersonation-Session-Id"] = impSessionId;
          }
          if (Object.keys(headers).length > 0) {
            return { url, headers };
          }
        }
        return { url };
      },
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "top-right");

    map.on("style.load", () => {
      // Re-attach Martin MVT Vector Source & Heatmap Layers on initial load and basemap switch
      if (!map.getSource("martin-mvt")) {
        map.addSource("martin-mvt", createTenantMvtSource({
          projectId,
        }));
      }
      if (!map.getLayer(FTTH_HEATMAP_LAYERS.heatmap.id)) {
        map.addLayer(FTTH_HEATMAP_LAYERS.heatmap);
      }
      if (!map.getLayer(FTTH_HEATMAP_LAYERS.points.id)) {
        map.addLayer(FTTH_HEATMAP_LAYERS.points);
      }
    });

    // Interactive popup inspector on customer ONT points
    map.on("mouseenter", FTTH_HEATMAP_LAYERS.points.id, () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", FTTH_HEATMAP_LAYERS.points.id, () => {
      map.getCanvas().style.cursor = "";
    });
    map.on("click", FTTH_HEATMAP_LAYERS.points.id, (e) => {
      if (!e.features || e.features.length === 0) return;
      const f = e.features[0];
      const props = f.properties || {};
      const coordinates = e.lngLat;

      if (popupRef.current) popupRef.current.remove();

      const code = String(props.code || f.id || "ONT-NODE");
      const signalDb = props.signal_db !== undefined && props.signal_db !== null
        ? Number(props.signal_db).toFixed(1)
        : "-19.5";
      const address = props.address ? String(props.address) : "";
      const numericDb = Number(signalDb);
      const status = numericDb >= -20 ? "OPTIMAL" : numericDb >= -25 ? "WARNING" : "CRITICAL";
      const statusColor = status === "OPTIMAL"
        ? MAP_COLORS.signalGood
        : status === "WARNING"
        ? MAP_COLORS.signalWarning
        : MAP_COLORS.signalCritical;

      const popupEl = buildHeatmapPopupElement(code, address, signalDb, status, statusColor);

      popupRef.current = new maplibregl.Popup({ closeButton: true, maxWidth: "240px", className: "k2-map-popup" })
        .setLngLat(coordinates)
        .setDOMContent(popupEl)
        .addTo(map);
    });

    map.on("moveend", () => {
      const c = map.getCenter();
      const nextVp = { lng: c.lng, lat: c.lat, zoom: map.getZoom() };
      setMapCenter(nextVp);
      saveMapViewport(viewportKey, nextVp);
    });

    mapInstance.current = map;

    return () => {
      if (popupRef.current) popupRef.current.remove();
      map.remove();
      mapInstance.current = null;
    };
  }, [canAccessHeatmap, projectId, setMapCenter, viewportKey]);

  React.useEffect(() => {
    const map = mapInstance.current;
    if (!map || appliedBasemapRef.current === basemapMode) return;
    appliedBasemapRef.current = basemapMode;
    map.setStyle(getBasemapStyle({ mode: basemapMode }));
  }, [basemapMode]);

  return (
    <div className="flex flex-col h-full bg-background overflow-hidden select-none">
      <PageHeader
        breadcrumbs={[
          { label: t("nav.projects"), href: "/projects" },
          { label: "GIS Infrastructure", href: `/project/${projectId}/infrastructure/topology` },
          { label: "Heatmap" },
        ]}
        title={t("gis.map_title")}
        badge={
          <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400 font-mono text-[10px] font-medium">
            dBm RX LIVE
          </Badge>
        }
        actions={
          <Select value={basemapMode} onValueChange={(v) => setBasemapMode(v as BasemapMode)}>
            <SelectTrigger className="h-7 w-36 text-xs font-medium gap-1">
              <MapIcon className="size-3.5 shrink-0" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="satellite-hybrid" className="text-xs">{t("gis.cad_basemap_sat_hybrid")}</SelectItem>
              <SelectItem value="satellite" className="text-xs">{t("gis.cad_basemap_satellite")}</SelectItem>
              <SelectItem value="dark" className="text-xs">{t("gis.cad_basemap_dark")}</SelectItem>
              <SelectItem value="light" className="text-xs">{t("gis.cad_basemap_light")}</SelectItem>
            </SelectContent>
          </Select>
        }
      />

      <TierQuotaGuard
        featureName={t("gis.optical_heatmap")}
        featureDescription={t("billing.upgrade_prompt")}
        isAllowed={canAccessHeatmap}
        requiredTier="pro"
        currentTier={tier}
        onUpgradeClick={() => navigate({ to: "/billing" })}
        className="flex-1 flex flex-col p-4"
      >
        <div className="relative flex-1 w-full overflow-hidden bg-muted/20 rounded-xl border border-border/60">
          <div ref={mapContainer} className="h-full w-full" />

          {/* Heatmap Legend Box */}
          <div className="absolute top-4 left-4 z-10 w-72 rounded-xl border border-border/80 bg-card/90 p-4 shadow-lg backdrop-blur-xl space-y-3">
            <div className="flex items-center gap-2 border-b border-border/70 pb-2">
              <Flame className="h-4 w-4 text-amber-500" />
              <span className="text-xs font-bold text-foreground">Rx Power (dBm)</span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: MAP_COLORS.signalGood }} />
                  -15 ~ -20 dBm
                </span>
                <span className="font-mono text-primary font-bold">OPTIMAL</span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-muted-foreground flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: MAP_COLORS.signalWarning }} />
                  -21 ~ -25 dBm
                </span>
                <span className="font-mono text-amber-600 dark:text-amber-400 font-bold">WARNING</span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-muted-foreground flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: MAP_COLORS.signalCritical }} />
                  &gt; -26 dBm (LOS)
                </span>
                <span className="font-mono text-rose-600 dark:text-rose-400 font-bold">CRITICAL</span>
              </div>
            </div>

            <div className="pt-2 border-t border-border/40 text-[10px] text-muted-foreground leading-relaxed flex items-start gap-1.5">
              <Info className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />
              <span>
                {t("gis.map_subtitle")}
              </span>
            </div>
          </div>
        </div>
      </TierQuotaGuard>
    </div>
  );
}


