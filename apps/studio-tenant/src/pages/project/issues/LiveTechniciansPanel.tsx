import * as React from "react";
import {
  AlertTriangle,
  Battery,
  Download,
  Loader2,
  Map as MapIcon,
  Navigation,
  Plus,
  Radio,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  useTheme,
} from "@k2net/ui";
import { Map, Marker, NavigationControl, getBasemapStyle } from "@k2net/map";
import { useTranslation } from "@k2net/i18n";
import {
  fetchTenantOfflineMapBundles,
  registerTenantOfflineMapBundle,
  type LiveTechnicianLocationDto,
} from "../../../lib/field-ops";

export function LiveTechniciansRadarDialog({
  open,
  onOpenChange,
  locations,
  isLoading,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locations: LiveTechnicianLocationDto[];
  isLoading: boolean;
}) {
  const { t } = useTranslation();
  const { resolvedTheme } = useTheme();

  const mapStyle = React.useMemo(
    () =>
      getBasemapStyle({
        mode: resolvedTheme === "light" ? "light" : "dark",
        theme: resolvedTheme === "light" ? "light" : "dark",
      }),
    [resolvedTheme]
  );

  const initialCenter = React.useMemo(() => {
    const first = locations[0];
    if (first) {
      return { latitude: first.latitude, longitude: first.longitude, zoom: 13 };
    }
    return { latitude: -6.9175, longitude: 107.6191, zoom: 11 };
  }, [locations]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-2">
            <Radio className="size-4 text-foreground" />
            {t("fieldOps.noc_live_radar_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("fieldOps.noc_live_radar_desc")}
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="py-10 flex items-center justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : locations.length === 0 ? (
          <div className="rounded-md border border-border bg-muted/20 p-6 text-center text-xs text-muted-foreground">
            {t("fieldOps.noc_live_radar_empty")}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="h-[300px] w-full rounded-md overflow-hidden border border-border relative">
              <Map
                initialViewState={initialCenter}
                mapStyle={mapStyle}
                style={{ width: "100%", height: "100%" }}
              >
                <NavigationControl position="top-right" />
                {locations.map((loc) => (
                  <Marker
                    key={loc.id}
                    latitude={loc.latitude}
                    longitude={loc.longitude}
                    anchor="bottom"
                  >
                    <div className="flex flex-col items-center">
                      <div className="rounded-md border border-border bg-card px-2 py-0.5 text-[10px] font-mono text-foreground shadow-sm whitespace-nowrap">
                        {loc.technicianLabel.split("@")[0]} · {loc.dutyStatus}
                      </div>
                      <div className="size-3 rounded-full bg-primary border-2 border-background shadow-sm mt-0.5" />
                    </div>
                  </Marker>
                ))}
              </Map>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {locations.map((loc) => (
                <div
                  key={loc.id}
                  className="rounded-md border border-border bg-card p-3 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <Navigation className="size-3.5 text-muted-foreground shrink-0" />
                      <span className="text-xs font-semibold truncate">{loc.technicianLabel}</span>
                    </div>
                    <p className="text-[11px] font-mono text-muted-foreground">
                      {loc.latitude.toFixed(5)}, {loc.longitude.toFixed(5)}
                      {loc.accuracyMeters !== null
                        ? ` · ${t("fieldOps.noc_live_radar_accuracy", { meters: Math.round(loc.accuracyMeters) })}`
                        : ""}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <Badge variant="outline" className="text-[10px] font-mono">
                        {loc.dutyStatus}
                      </Badge>
                      {loc.batteryPct !== null && (
                        <Badge variant="secondary" className="text-[10px] font-mono gap-1">
                          <Battery className="size-3" />
                          {t("fieldOps.noc_live_radar_battery", { pct: loc.batteryPct })}
                        </Badge>
                      )}
                      {loc.mockLocationDetected && (
                        <Badge variant="destructive" className="text-[10px] font-mono gap-1">
                          <AlertTriangle className="size-3" />
                          {t("fieldOps.noc_live_radar_mock_alert")}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                    {new Date(loc.recordedAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function ProjectOfflineMapBundlesDialog({
  open,
  onOpenChange,
  projectId,
  canManage,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  canManage: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [name, setName] = React.useState("");
  const [objectKey, setObjectKey] = React.useState("");
  const [bundleVersion, setBundleVersion] = React.useState("1.0.0");
  const [sha256, setSha256] = React.useState("");

  const { data: bundles = [], isLoading } = useQuery({
    queryKey: ["project-pmtiles-bundles", projectId],
    queryFn: () => fetchTenantOfflineMapBundles(projectId || undefined),
    enabled: open && Boolean(projectId),
  });

  const registerMutation = useMutation({
    mutationFn: () =>
      registerTenantOfflineMapBundle({
        projectId,
        name: name.trim(),
        pmtilesObjectKey: objectKey.trim(),
        bundleVersion: bundleVersion.trim() || "1.0.0",
        sha256Checksum: sha256.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success(t("fieldOps.noc_pmtiles_registered_ok"));
      setName("");
      setObjectKey("");
      setSha256("");
      void queryClient.invalidateQueries({ queryKey: ["project-pmtiles-bundles", projectId] });
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-2">
            <MapIcon className="size-4" />
            {t("fieldOps.noc_pmtiles_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("fieldOps.noc_pmtiles_desc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          {canManage && (
            <div className="rounded-md border border-border bg-muted/20 p-3 space-y-2.5">
              <div className="space-y-1">
                <Label className="text-xs">{t("fieldOps.noc_pmtiles_name")}</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("fieldOps.noc_pmtiles_name_placeholder")}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{t("fieldOps.noc_pmtiles_key")}</Label>
                <Input
                  value={objectKey}
                  onChange={(e) => setObjectKey(e.target.value)}
                  placeholder={t("fieldOps.noc_pmtiles_key_placeholder")}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">{t("fieldOps.noc_pmtiles_version")}</Label>
                  <Input
                    value={bundleVersion}
                    onChange={(e) => setBundleVersion(e.target.value)}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("fieldOps.noc_pmtiles_sha256")}</Label>
                  <Input
                    value={sha256}
                    onChange={(e) => setSha256(e.target.value)}
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  disabled={!name.trim() || !objectKey.trim() || registerMutation.isPending}
                  onClick={() => registerMutation.mutate()}
                >
                  {registerMutation.isPending ? (
                    <Loader2 className="size-3.5 mr-1 animate-spin" />
                  ) : (
                    <Plus className="size-3.5 mr-1" />
                  )}
                  {t("fieldOps.noc_pmtiles_register_btn")}
                </Button>
              </div>
            </div>
          )}

          {isLoading ? (
            <div className="py-6 flex justify-center">
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            </div>
          ) : bundles.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-4">
              {t("fieldOps.pmtiles_empty")}
            </p>
          ) : (
            <div className="space-y-2">
              {bundles.map((b) => (
                <div
                  key={b.id}
                  className="rounded-md border border-border bg-card p-3 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{b.name}</p>
                    <p className="text-[11px] font-mono text-muted-foreground truncate">
                      {b.pmtilesObjectKey}
                    </p>
                  </div>
                  <Badge variant="outline" className="text-[10px] font-mono shrink-0 gap-1">
                    <Download className="size-3" />v{b.bundleVersion}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
