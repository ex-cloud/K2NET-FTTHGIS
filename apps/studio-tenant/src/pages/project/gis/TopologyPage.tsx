import * as React from "react";
import { useParams } from "@tanstack/react-router";
import {
  Layers,
  Activity,
  Calculator,
  Eye,
  EyeOff,
  Map as MapIcon,
} from "lucide-react";
import {
  Button,
  Badge,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useTheme,
} from "@k2net/ui";
import {
  maplibregl,
  MAP_COLORS,
  calculateOpticalAttenuation,
  getBasemapStyle,
  createTenantMvtSource,
  FTTH_VECTOR_LAYERS,
  type BasemapMode,
} from "@k2net/map";
import { useMapStore } from "../../../store/map-store";
import { loadMapViewport, saveMapViewport } from "../../../components/gis/cad/cad-viewport";
import { getApiAuthToken, getImpersonationSessionId } from "../../../lib/api-client";
import { extractTenantSlug } from "../../../lib/keycloak-config";
import { useTranslation } from "@k2net/i18n";

function buildMultiFeaturePopupElement(
  rendered: maplibregl.MapGeoJSONFeature[]
): HTMLDivElement {
  const uniqueFeatures = rendered.filter((feat, idx, arr) => {
    const p = feat.properties || {};
    const key = `${String(p.node_type || p.cable_type || "ASSET")}:${String(p.code || feat.id || idx)}`;
    return (
      arr.findIndex((other, oIdx) => {
        const op = other.properties || {};
        return `${String(op.node_type || op.cable_type || "ASSET")}:${String(op.code || other.id || oIdx)}` === key;
      }) === idx
    );
  });

  const popupEl = document.createElement("div");
  popupEl.className = "min-w-[190px] max-h-[260px] overflow-y-auto space-y-2 text-[11px] font-sans text-foreground pr-1";

  uniqueFeatures.forEach((f, idx) => {
    const props = f.properties || {};
    const type = String(props.zone_type || props.node_type || props.cable_type || "Asset");
    const code = String(props.code || f.id || "N/A");
    const name = props.name ? String(props.name) : "";
    const status = props.zone_type ? "ZONE" : String(props.status || "ACTIVE");
    const areaSqm = props.area_sqm != null && props.area_sqm !== "" ? Number(props.area_sqm) : null;
    const signalDb = props.signal_db != null && props.signal_db !== "" ? Number(props.signal_db) : null;

    const card = document.createElement("div");
    card.className = idx > 0 ? "space-y-1 border-t border-border pt-2" : "space-y-1";

    const header = document.createElement("div");
    header.className = "flex items-center justify-between gap-2";
    const codeEl = document.createElement("div");
    codeEl.className = "font-mono text-xs font-semibold text-foreground";
    codeEl.textContent = code;
    const typeBadge = document.createElement("span");
    typeBadge.className = "font-mono text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground";
    typeBadge.textContent = type;
    header.appendChild(codeEl);
    header.appendChild(typeBadge);
    card.appendChild(header);

    if (name) {
      const nameEl = document.createElement("div");
      nameEl.className = "text-[11px] font-medium text-muted-foreground truncate";
      nameEl.textContent = name;
      card.appendChild(nameEl);
    }

    const statusRow = document.createElement("div");
    statusRow.className = "flex items-center justify-between gap-3 text-[10px]";
    const stLabel = document.createElement("span");
    stLabel.className = "text-muted-foreground";
    stLabel.textContent = "Status";
    const stVal = document.createElement("span");
    stVal.className =
      status.toUpperCase() === "ACTIVE" || status.toUpperCase() === "COVERED" || status.toUpperCase() === "LEAD"
        ? "font-mono font-semibold text-primary"
        : "font-mono font-semibold text-muted-foreground";
    stVal.textContent = status;
    statusRow.appendChild(stLabel);
    statusRow.appendChild(stVal);
    card.appendChild(statusRow);

    if (areaSqm !== null && Number.isFinite(areaSqm)) {
      const areaRow = document.createElement("div");
      areaRow.className = "flex items-center justify-between gap-3 text-[10px]";
      const aLabel = document.createElement("span");
      aLabel.className = "text-muted-foreground";
      aLabel.textContent = "Area";
      const aVal = document.createElement("span");
      aVal.className = "font-mono font-semibold text-foreground";
      aVal.textContent = areaSqm >= 10000 ? `${(areaSqm / 10000).toFixed(2)} Ha` : `${Math.round(areaSqm).toLocaleString()} m²`;
      areaRow.appendChild(aLabel);
      areaRow.appendChild(aVal);
      card.appendChild(areaRow);
    }

    if (signalDb !== null && Number.isFinite(signalDb)) {
      const sigRow = document.createElement("div");
      sigRow.className = "flex items-center justify-between gap-3 text-[10px]";
      const sigLabel = document.createElement("span");
      sigLabel.className = "text-muted-foreground";
      sigLabel.textContent = "Signal";
      const sigVal = document.createElement("span");
      sigVal.className = "font-mono font-semibold text-foreground";
      sigVal.textContent = `${signalDb.toFixed(2)} dBm`;
      sigRow.appendChild(sigLabel);
      sigRow.appendChild(sigVal);
      card.appendChild(sigRow);
    }

    popupEl.appendChild(card);
  });

  return popupEl;
}

function attachTopologyZonesAndLayers(map: maplibregl.Map, projectId: string) {
  if (!map.getSource("martin-mvt")) {
    const baseSrc = createTenantMvtSource({ projectId });
    const cacheBust = Date.now();
    map.addSource("martin-mvt", {
      ...baseSrc,
      tiles: (baseSrc.tiles || []).map((u) => `${u}${u.includes("?") ? "&" : "?"}_v=${cacheBust}`),
    });
  }
  if (!map.getLayer("ftth-zones-fill")) {
    map.addLayer({
      id: "ftth-zones-fill",
      type: "fill",
      source: "martin-mvt",
      "source-layer": "zones",
      paint: { "fill-color": ["coalesce", ["get", "fill_color"], "#38bdf8"], "fill-opacity": 0.14 },
    });
  }
  if (!map.getLayer("ftth-zones-outline")) {
    map.addLayer({
      id: "ftth-zones-outline",
      type: "line",
      source: "martin-mvt",
      "source-layer": "zones",
      paint: { "line-color": ["coalesce", ["get", "fill_color"], "#38bdf8"], "line-width": 2 },
    });
  }
  if (!map.getLayer("ftth-annotations")) {
    map.addLayer({ id: "ftth-annotations", type: "circle", source: "martin-mvt", "source-layer": "annotations", paint: { "circle-radius": 6, "circle-color": "#ec4899", "circle-stroke-width": 2, "circle-stroke-color": "#ffffff" } });
  }
  const layerSpecs = [
    FTTH_VECTOR_LAYERS.cables,
    FTTH_VECTOR_LAYERS.pole,
    FTTH_VECTOR_LAYERS.closure,
    FTTH_VECTOR_LAYERS.homepass,
    FTTH_VECTOR_LAYERS.customer,
    FTTH_VECTOR_LAYERS.odp,
    FTTH_VECTOR_LAYERS.odc,
    FTTH_VECTOR_LAYERS.olt,
    FTTH_VECTOR_LAYERS.pop,
  ];
  layerSpecs.forEach((spec) => {
    if (!map.getLayer(spec.id)) map.addLayer(spec);
  });
}

export function TopologyPage() {
  const { t } = useTranslation();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";

  const mapContainer = React.useRef<HTMLDivElement>(null);
  const mapInstance = React.useRef<maplibregl.Map | null>(null);
  const popupRef = React.useRef<maplibregl.Popup | null>(null);

  const { layerVisibility, setLayerVisibility, mapCenter, setMapCenter } = useMapStore();
  const [showZones, setShowZones] = React.useState(true);
  const [showAnnotations, setShowAnnotations] = React.useState(true);
  const [showSimModal, setShowSimModal] = React.useState(false);
  const [simKm, setSimKm] = React.useState(4.5);
  const [basemapMode, setBasemapMode] = React.useState<BasemapMode>(isDark ? "dark" : "light");
  const [styleVersion, setStyleVersion] = React.useState(0);
  const appliedBasemapRef = React.useRef<BasemapMode>(basemapMode);
  const viewportKey = `k2net-map-viewport:${projectId}`;
  const initialCenterRef = React.useRef(loadMapViewport(viewportKey) || mapCenter);

  const attenuationResult = calculateOpticalAttenuation({
    fiberLengthKm: simKm,
    spliceCount: 4,
    connectorCount: 2,
    splitterRatios: [8, 8],
  });

  // 1. Initialize MapLibre with Centralized Basemap & Martin MVT Vector Source
  React.useEffect(() => {
    if (!mapContainer.current || mapInstance.current) return;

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

    const interactiveLayers = [
      FTTH_VECTOR_LAYERS.pop.id,
      FTTH_VECTOR_LAYERS.olt.id,
      FTTH_VECTOR_LAYERS.odc.id,
      FTTH_VECTOR_LAYERS.odp.id,
      FTTH_VECTOR_LAYERS.closure.id,
      FTTH_VECTOR_LAYERS.pole.id,
      FTTH_VECTOR_LAYERS.homepass.id,
      FTTH_VECTOR_LAYERS.customer.id,
      FTTH_VECTOR_LAYERS.cables.id,
      "ftth-zones-fill",
    ];

    map.on("style.load", () => {
      attachTopologyZonesAndLayers(map, projectId);
      setStyleVersion((v) => v + 1);
    });

    interactiveLayers.forEach((layerId) => {
      map.on("mouseenter", layerId, () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", layerId, () => {
        map.getCanvas().style.cursor = "";
      });
    });

    // Unified multi-feature inspector so co-located assets (e.g. Pole + ODP + JC + Homepass) all show cleanly
    map.on("click", (e) => {
      const activeLayerIds = interactiveLayers.filter((id) => Boolean(map.getLayer(id)));
      const rendered = map.queryRenderedFeatures(e.point, { layers: activeLayerIds });
      if (!rendered || rendered.length === 0) return;

      if (popupRef.current) popupRef.current.remove();
      const popupEl = buildMultiFeaturePopupElement(rendered);

      popupRef.current = new maplibregl.Popup({
        closeButton: true,
        maxWidth: "280px",
        className: "k2-map-popup",
      })
        .setLngLat(e.lngLat)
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
  }, [projectId, setMapCenter, viewportKey]);

  React.useEffect(() => {
    const map = mapInstance.current;
    if (!map || appliedBasemapRef.current === basemapMode) return;
    appliedBasemapRef.current = basemapMode;
    map.setStyle(getBasemapStyle({ mode: basemapMode }));
  }, [basemapMode]);

  // 2. Synchronize Layer Visibility Control with MapLibre
  React.useEffect(() => {
    const map = mapInstance.current;
    if (!map) return;

    const toggle = (layerId: string, visible: boolean) => {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
      }
    };

    toggle(FTTH_VECTOR_LAYERS.cables.id, layerVisibility.CABLE);
    toggle(FTTH_VECTOR_LAYERS.pop.id, layerVisibility.POP ?? true);
    toggle(FTTH_VECTOR_LAYERS.olt.id, layerVisibility.OLT);
    toggle(FTTH_VECTOR_LAYERS.odc.id, layerVisibility.ODC);
    toggle(FTTH_VECTOR_LAYERS.odp.id, layerVisibility.ODP);
    toggle(FTTH_VECTOR_LAYERS.pole.id, layerVisibility.POLE ?? true);
    toggle(FTTH_VECTOR_LAYERS.closure.id, layerVisibility.CLOSURE ?? true);
    toggle(FTTH_VECTOR_LAYERS.homepass.id, layerVisibility.HOMEPASS ?? true);
    toggle(FTTH_VECTOR_LAYERS.customer.id, layerVisibility.CUSTOMER);
    toggle("ftth-zones-fill", showZones);
    toggle("ftth-zones-outline", showZones);
    toggle("ftth-annotations", showAnnotations);
  }, [layerVisibility, showZones, showAnnotations, styleVersion]);

  return (
    <div className="flex flex-col h-full bg-background overflow-hidden select-none">
      {/* Page Header */}
      <PageHeader
        breadcrumbs={[
          { label: t("nav.projects"), href: "/projects" },
          { label: "GIS Infrastructure", href: `/project/${projectId}/infrastructure/topology` },
          { label: "Topology" },
        ]}
        title={t("gis.map_title")}
        badge={
          <Badge variant="outline" className="border-primary/40 bg-primary/10 text-primary font-mono text-[10px] font-medium">
            MARTIN MVT LIVE
          </Badge>
        }
        actions={
          <div className="flex items-center gap-2">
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
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowSimModal(!showSimModal)}
              className="h-7 px-2.5 text-xs font-medium gap-1.5 shadow-xs cursor-pointer rounded-md"
            >
              <Calculator className="h-3.5 w-3.5 text-primary" />
              <span>{t("inventory.attenuation")}</span>
            </Button>
          </div>
        }
      />

      {/* Full-Bleed Map Canvas Area */}
      <div className="relative flex-1 w-full overflow-hidden bg-muted/20">
        <div ref={mapContainer} className="h-full w-full" />

        {/* Floating Layer Control */}
        <div className="absolute top-4 left-4 z-10 w-64 rounded-xl border border-border/80 bg-card/90 p-3.5 shadow-lg backdrop-blur-xl space-y-3">
          <div className="flex items-center justify-between border-b border-border/70 pb-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" />
              <span className="text-xs font-bold text-foreground">{t("gis.layers")}</span>
            </div>
            <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-primary/10 text-primary border border-primary/20">
              VECTOR
            </span>
          </div>

          <div className="space-y-1 text-xs">
            <div
              onClick={() => setLayerVisibility("POP", !(layerVisibility.POP ?? true))}
              className="flex items-center justify-between p-1.5 rounded-lg hover:bg-muted/40 cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: MAP_COLORS.popSite }} />
                <span className="text-foreground font-medium">{t("gis.layer_pops")}</span>
              </div>
              {(layerVisibility.POP ?? true) ? <Eye className="h-3.5 w-3.5 text-primary" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
            </div>

            <div
              onClick={() => setLayerVisibility("OLT", !layerVisibility.OLT)}
              className="flex items-center justify-between p-1.5 rounded-lg hover:bg-muted/40 cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: MAP_COLORS.oltPop }} />
                <span className="text-foreground font-medium">{t("gis.layer_olts")}</span>
              </div>
              {layerVisibility.OLT ? <Eye className="h-3.5 w-3.5 text-primary" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
            </div>

            <div
              onClick={() => setLayerVisibility("ODC", !layerVisibility.ODC)}
              className="flex items-center justify-between p-1.5 rounded-lg hover:bg-muted/40 cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: MAP_COLORS.odcClosure }} />
                <span className="text-foreground font-medium">{t("gis.layer_odcs")}</span>
              </div>
              {layerVisibility.ODC ? <Eye className="h-3.5 w-3.5 text-primary" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
            </div>

            <div
              onClick={() => setLayerVisibility("ODP", !layerVisibility.ODP)}
              className="flex items-center justify-between p-1.5 rounded-lg hover:bg-muted/40 cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: MAP_COLORS.odpFatBox }} />
                <span className="text-foreground font-medium">{t("gis.layer_odps")}</span>
              </div>
              {layerVisibility.ODP ? <Eye className="h-3.5 w-3.5 text-primary" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
            </div>

            <div
              onClick={() => setLayerVisibility("CABLE", !layerVisibility.CABLE)}
              className="flex items-center justify-between p-1.5 rounded-lg hover:bg-muted/40 cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: MAP_COLORS.backboneCable }} />
                <span className="text-foreground font-medium">{t("gis.layer_cables")}</span>
              </div>
              {layerVisibility.CABLE ? <Eye className="h-3.5 w-3.5 text-primary" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
            </div>

            <div
              onClick={() => setLayerVisibility("POLE", !(layerVisibility.POLE ?? true))}
              className="flex items-center justify-between p-1.5 rounded-lg hover:bg-muted/40 cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: MAP_COLORS.pole }} />
                <span className="text-foreground font-medium">{t("gis.layer_poles")}</span>
              </div>
              {(layerVisibility.POLE ?? true) ? <Eye className="h-3.5 w-3.5 text-primary" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
            </div>

            <div
              onClick={() => setLayerVisibility("CLOSURE", !(layerVisibility.CLOSURE ?? true))}
              className="flex items-center justify-between p-1.5 rounded-lg hover:bg-muted/40 cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: MAP_COLORS.jointClosure }} />
                <span className="text-foreground font-medium">{t("gis.layer_closures")}</span>
              </div>
              {(layerVisibility.CLOSURE ?? true) ? <Eye className="h-3.5 w-3.5 text-primary" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
            </div>

            <div
              onClick={() => setLayerVisibility("HOMEPASS", !(layerVisibility.HOMEPASS ?? true))}
              className="flex items-center justify-between p-1.5 rounded-lg hover:bg-muted/40 cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: MAP_COLORS.homepass }} />
                <span className="text-foreground font-medium">{t("gis.layer_homepasses")}</span>
              </div>
              {(layerVisibility.HOMEPASS ?? true) ? <Eye className="h-3.5 w-3.5 text-primary" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
            </div>

            <div
              onClick={() => setLayerVisibility("CUSTOMER", !layerVisibility.CUSTOMER)}
              className="flex items-center justify-between p-1.5 rounded-lg hover:bg-muted/40 cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: MAP_COLORS.customerOnt }} />
                <span className="text-foreground font-medium">{t("inventory.customer_title")}</span>
              </div>
              {layerVisibility.CUSTOMER ? <Eye className="h-3.5 w-3.5 text-primary" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
            </div>

            <div
              onClick={() => setShowZones((v) => !v)}
              className="flex items-center justify-between p-1.5 rounded-lg hover:bg-muted/40 cursor-pointer border-t border-border/50 mt-1 pt-2"
            >
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-xs border border-primary bg-primary/25" />
                <span className="text-foreground font-medium">{t("gis.cad_layer_zones")}</span>
              </div>
              {showZones ? <Eye className="h-3.5 w-3.5 text-primary" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
            </div>
            <div onClick={() => setShowAnnotations((v) => !v)} className="flex items-center justify-between p-1.5 rounded-lg hover:bg-muted/40 cursor-pointer">
              <div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-primary" /><span className="text-foreground font-medium">{t("gis.cad_layer_annotations")}</span></div>
              {showAnnotations ? <Eye className="h-3.5 w-3.5 text-primary" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
            </div>
          </div>
        </div>

        {/* Floating Simulation Panel */}
        {showSimModal && (
          <div className="absolute top-4 right-16 z-20 w-80 rounded-xl border border-border bg-card/95 p-4 shadow-xl backdrop-blur-xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-border/70 pb-2">
              <span className="font-bold text-foreground flex items-center gap-1.5">
                <Calculator className="h-4 w-4 text-primary" />
                {t("inventory.attenuation")}
              </span>
              <button
                onClick={() => setShowSimModal(false)}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground font-medium">{t("inventory.length_meters")}:</span>
                <input
                  type="number"
                  step="0.5"
                  min="0.1"
                  max="30"
                  value={simKm}
                  onChange={(e) => setSimKm(Number(e.target.value))}
                  className="w-20 rounded border border-border bg-background px-2 py-1 text-right text-foreground font-mono"
                />
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Fiber Loss (0.35dB/km):</span>
                <span className="text-foreground font-bold font-mono">{attenuationResult.fiberLossDb} dB</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Splitter (1:8 + 1:8):</span>
                <span className="text-foreground font-bold font-mono">{attenuationResult.splitterLossDb} dB</span>
              </div>
              <div className="border-t border-border pt-2 flex justify-between items-center">
                <span className="font-bold text-foreground">Total Loss:</span>
                <span
                  className={`text-sm font-bold font-mono ${
                    attenuationResult.isWithinStandard ? "text-primary" : "text-destructive"
                  }`}
                >
                  {attenuationResult.totalLossDb} dB
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Bottom Status Bar */}
        <div className="absolute bottom-4 left-4 right-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card/90 px-4 py-2.5 shadow-lg backdrop-blur-xl text-xs">
          <div className="flex items-center gap-3 text-muted-foreground">
            <span className="font-medium">MapLibre GL JS</span>
            <span>·</span>
            <span className="font-medium">Martin MVT PostGIS</span>
            <span>·</span>
            <span className="text-primary font-medium flex items-center gap-1">
              <Activity className="h-3.5 w-3.5" /> Vector Pipeline Active
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
