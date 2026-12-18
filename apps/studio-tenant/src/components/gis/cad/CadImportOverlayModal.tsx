import * as React from "react";
import type { FeatureCollection } from "geojson";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from "@k2net/ui";
import { FileUp, Layers, Loader2, Trash2, Upload } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import { parseSpatialFileToGeoJson, QgisProjectFileError } from "./cad-import-parser";

export interface ReferenceOverlayEntry {
  id: string;
  name: string;
  featureCount: number;
  data: FeatureCollection;
  visible: boolean;
}

export function CadImportOverlayModal({
  open,
  onOpenChange,
  readOnly,
  overlays,
  onAddOverlay,
  onRemoveOverlay,
  onImportIntoDraft,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  readOnly: boolean;
  overlays: ReferenceOverlayEntry[];
  onAddOverlay: (entry: ReferenceOverlayEntry) => void;
  onRemoveOverlay: (id: string) => void;
  onImportIntoDraft: (fc: FeatureCollection, fileName: string) => void;
}) {
  const { t } = useTranslation();
  const [mode, setMode] = React.useState<"overlay" | "draft">("draft");
  const [file, setFile] = React.useState<File | null>(null);
  const [parsing, setParsing] = React.useState(false);

  React.useEffect(() => {
    if (!open) setFile(null);
    if (readOnly) setMode("overlay");
  }, [open, readOnly]);

  const handleProcess = async () => {
    if (!file) return;
    setParsing(true);
    try {
      const parsed = await parseSpatialFileToGeoJson(file);
      if (parsed.featureCollection.features.length === 0) {
        toast.error(t("gis.cad_import_empty"));
        return;
      }
      if (parsed.droppedInvalid > 0 || parsed.truncated) {
        toast.info(t("gis.cad_import_filtered", { dropped: parsed.droppedInvalid }));
      }
      if (mode === "overlay" || readOnly) {
        onAddOverlay({
          id: `ovl-${Date.now()}`,
          name: parsed.fileName,
          featureCount: parsed.featureCollection.features.length,
          data: parsed.featureCollection,
          visible: true,
        });
        toast.success(t("gis.cad_overlay_added", { count: parsed.featureCollection.features.length }));
      } else {
        onImportIntoDraft(parsed.featureCollection, parsed.fileName);
      }
      onOpenChange(false);
    } catch (err: unknown) {
      if (err instanceof QgisProjectFileError) {
        const files = err.referencedFiles.length > 0 ? err.referencedFiles.join(", ") : ".kmz / .gpkg / .geojson";
        toast.info(t("gis.cad_import_qgz_hint", { files }), { duration: 8000 });
      } else {
        toast.error(err instanceof Error ? err.message : t("common.error"));
      }
    } finally {
      setParsing(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <FileUp className="size-4 text-primary" />
            {t("gis.cad_import_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">{t("gis.cad_import_desc")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={readOnly}
              onClick={() => setMode("draft")}
              className={`rounded-md border p-2.5 text-left text-xs transition-colors ${
                mode === "draft" ? "border-foreground/50 bg-muted text-foreground" : "border-border bg-background text-muted-foreground"
              } ${readOnly ? "opacity-50 cursor-not-allowed" : ""}`}
            >
              <div className="font-medium text-foreground">{t("gis.cad_import_mode_draft")}</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">{t("gis.cad_import_mode_draft_desc")}</div>
            </button>
            <button
              type="button"
              onClick={() => setMode("overlay")}
              className={`rounded-md border p-2.5 text-left text-xs transition-colors ${
                mode === "overlay" ? "border-foreground/50 bg-muted text-foreground" : "border-border bg-background text-muted-foreground"
              }`}
            >
              <div className="font-medium text-foreground">{t("gis.cad_import_mode_overlay")}</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">{t("gis.cad_import_mode_overlay_desc")}</div>
            </button>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">{t("gis.cad_import_file_label")}</Label>
            <Input
              type="file"
              accept=".gpkg,.kml,.kmz,.geojson,.json,.zip,.shp,.qgz,.qgs"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="h-9 text-xs file:mr-2 file:text-xs"
            />
            <p className="text-[11px] text-muted-foreground">{t("gis.cad_import_limits")}</p>
          </div>

          {overlays.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-border">
              <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Layers className="size-3.5 text-muted-foreground" />
                {t("gis.cad_overlay_active_list")}
              </div>
              <div className="space-y-1 max-h-28 overflow-y-auto">
                {overlays.map((ov) => (
                  <div key={ov.id} className="flex items-center justify-between rounded border border-border bg-muted/20 px-2 py-1 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate font-mono text-[11px]">{ov.name}</span>
                      <Badge variant="outline" className="text-[10px] font-mono shrink-0">{ov.featureCount}</Badge>
                    </div>
                    <Button type="button" size="xs" variant="ghost" onClick={() => onRemoveOverlay(ov.id)} className="h-6 px-1.5 text-destructive">
                      <Trash2 className="size-3" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">
            {t("common.cancel")}
          </Button>
          <Button type="button" size="sm" disabled={!file || parsing} onClick={() => void handleProcess()} className="h-7 px-2.5 text-xs font-medium gap-1.5">
            {parsing ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
            {t(mode === "overlay" ? "gis.cad_overlay_btn_add" : "gis.cad_import_btn_draft")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
