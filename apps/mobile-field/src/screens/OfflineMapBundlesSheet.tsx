import * as React from "react";
import { Download, HardDrive, Loader2, Map as MapIcon, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  downloadAndCacheMapBundle,
  fetchRemoteMapBundles,
  formatBundleBytes,
  listCachedMapBundles,
  removeCachedMapBundle,
  type CachedMapBundleRecord,
  type FieldOfflineTileBundleDto,
} from "../native";

export function OfflineMapBundlesSheet({
  open,
  projectId,
  isOnline,
  onOpenChange,
  onBundlesChanged,
}: {
  open: boolean;
  projectId?: string;
  isOnline: boolean;
  onOpenChange: (open: boolean) => void;
  onBundlesChanged?: () => void;
}) {
  const { t } = useTranslation();
  const [remoteBundles, setRemoteBundles] = React.useState<FieldOfflineTileBundleDto[]>([]);
  const [cachedBundles, setCachedBundles] = React.useState<CachedMapBundleRecord[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const loadBundles = React.useCallback(async () => {
    setLoading(true);
    try {
      const local = await listCachedMapBundles();
      setCachedBundles(local);
      if (isOnline) {
        const remote = await fetchRemoteMapBundles(projectId || undefined);
        setRemoteBundles(remote);
      }
    } catch {
      // keep locally cached items visible offline
    } finally {
      setLoading(false);
    }
  }, [isOnline, projectId]);

  React.useEffect(() => {
    if (open) {
      void loadBundles();
    }
  }, [open, loadBundles]);

  const cachedById = React.useMemo(
    () => new Map(cachedBundles.map((c) => [c.id, c])),
    [cachedBundles]
  );

  const totalLocalBytes = React.useMemo(
    () => cachedBundles.reduce((sum, item) => sum + (item.sizeBytes || 0), 0),
    [cachedBundles]
  );

  // Merge remote + locally cached bundles so already-downloaded items remain manageable offline
  const mergedItems = React.useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{
      id: string;
      name: string;
      sizeBytes: number;
      minZoom: number;
      maxZoom: number;
      bundleVersion: string;
      remote: FieldOfflineTileBundleDto | null;
      cached: CachedMapBundleRecord | null;
    }> = [];

    for (const r of remoteBundles) {
      seen.add(r.id);
      list.push({
        id: r.id,
        name: r.name,
        sizeBytes: r.sizeBytes,
        minZoom: r.minZoom,
        maxZoom: r.maxZoom,
        bundleVersion: r.bundleVersion,
        remote: r,
        cached: cachedById.get(r.id) ?? null,
      });
    }
    for (const c of cachedBundles) {
      if (seen.has(c.id)) continue;
      list.push({
        id: c.id,
        name: c.name,
        sizeBytes: c.sizeBytes,
        minZoom: c.minZoom,
        maxZoom: c.maxZoom,
        bundleVersion: c.bundleVersion,
        remote: null,
        cached: c,
      });
    }
    return list;
  }, [remoteBundles, cachedBundles, cachedById]);

  const handleDownload = async (bundle: FieldOfflineTileBundleDto) => {
    setBusyId(bundle.id);
    try {
      await downloadAndCacheMapBundle(bundle);
      toast.success(t("fieldOps.pmtiles_toast_downloaded", { name: bundle.name }));
      await loadBundles();
      onBundlesChanged?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg === "PMTILES_CHECKSUM_MISMATCH") {
        toast.error(t("fieldOps.pmtiles_toast_checksum_error"));
      } else {
        toast.error(t("fieldOps.pmtiles_toast_download_failed"));
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (id: string, name: string) => {
    setBusyId(id);
    try {
      await removeCachedMapBundle(id);
      toast.success(t("fieldOps.pmtiles_toast_removed", { name }));
      await loadBundles();
      onBundlesChanged?.();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-1.5">
            <MapIcon className="size-4" />
            {t("fieldOps.pmtiles_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("fieldOps.pmtiles_desc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <div className="flex items-center justify-between rounded-md border border-border bg-muted/30 px-3 py-2 text-xs">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <HardDrive className="size-3.5" />
              {t("fieldOps.pmtiles_total_used", { size: formatBundleBytes(totalLocalBytes) })}
            </span>
            <Badge variant="outline" className="text-[10px] font-mono">
              {cachedBundles.length}
            </Badge>
          </div>

          {loading ? (
            <div className="py-8 flex items-center justify-center">
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            </div>
          ) : mergedItems.length === 0 ? (
            <div className="rounded-md border border-border p-4 text-center text-xs text-muted-foreground">
              {t("fieldOps.pmtiles_empty")}
            </div>
          ) : (
            <div className="space-y-2">
              {mergedItems.map((item) => {
                const isBusy = busyId === item.id;
                return (
                  <div
                    key={item.id}
                    className="rounded-md border border-border bg-card p-3 flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-medium text-foreground truncate">{item.name}</p>
                        <Badge
                          variant={item.cached ? "default" : "outline"}
                          className="text-[10px] font-mono shrink-0"
                        >
                          {item.cached
                            ? t("fieldOps.pmtiles_status_cached")
                            : t("fieldOps.pmtiles_status_remote")}
                        </Badge>
                      </div>
                      <p className="text-[11px] font-mono text-muted-foreground">
                        {formatBundleBytes(item.sizeBytes)} · z{item.minZoom}-z{item.maxZoom} · v
                        {item.bundleVersion}
                      </p>
                    </div>

                    <div className="shrink-0 flex items-center gap-1.5">
                      {item.cached ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => void handleRemove(item.id, item.name)}
                        >
                          {isBusy ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="size-3.5 mr-1" />
                          )}
                          {t("fieldOps.pmtiles_btn_delete")}
                        </Button>
                      ) : (
                        item.remote && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={!isOnline || isBusy}
                            onClick={() => void handleDownload(item.remote!)}
                          >
                            {isBusy ? (
                              <Loader2 className="size-3.5 mr-1 animate-spin" />
                            ) : (
                              <Download className="size-3.5 mr-1" />
                            )}
                            {isBusy
                              ? t("fieldOps.pmtiles_btn_downloading")
                              : t("fieldOps.pmtiles_btn_download")}
                          </Button>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
