import * as React from "react";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { Download, Loader2, Printer } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import { getApiAuthToken } from "../../../lib/api-client";
import type { PdfPaperSize } from "./cad-pdf-export";
import type { CadWorkspaceRecord } from "./cad-types";

export function CadExportModal({
  open,
  onOpenChange,
  projectId,
  workspace,
  onExportPdf,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  projectId: string;
  workspace?: CadWorkspaceRecord;
  onExportPdf: (paperSize: PdfPaperSize, sheetTitle: string) => void;
}) {
  const { t } = useTranslation();
  const [format, setFormat] = React.useState<"gpkg" | "geojson" | "kml">("gpkg");
  const [includeLive, setIncludeLive] = React.useState(true);
  const [includeDraft, setIncludeDraft] = React.useState(true);
  const [downloading, setDownloading] = React.useState(false);

  const [paperSize, setPaperSize] = React.useState<PdfPaperSize>("a3");
  const [sheetTitle, setSheetTitle] = React.useState("");

  React.useEffect(() => {
    if (open) setSheetTitle(workspace ? `${workspace.code} — ${workspace.name}` : "FTTH Map Sheet");
  }, [open, workspace]);

  const handleDownloadSpatial = async () => {
    if (!projectId) return;
    setDownloading(true);
    try {
      const qs = new URLSearchParams({
        projectId,
        format,
        includeLive: String(includeLive),
        includeDraft: String(includeDraft),
      });
      if (workspace?.id) qs.set("workspaceId", workspace.id);
      const token = getApiAuthToken();
      const res = await fetch(`/api/v1/network/cad/export?${qs.toString()}`, {
        credentials: "include",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const stem = (workspace?.code || "k2net-project").replace(/[^a-zA-Z0-9_-]/g, "_");
      a.download = `${stem}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(t("gis.cad_export_success", { format: format.toUpperCase() }));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t("common.error"));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <Download className="size-4 text-primary" />
            {t("gis.cad_export_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">{t("gis.cad_export_desc")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2.5">
            <div className="text-xs font-semibold text-foreground">{t("gis.cad_export_spatial_heading")}</div>
            <Select value={format} onValueChange={(v) => setFormat(v as "gpkg" | "geojson" | "kml")}>
              <SelectTrigger className="h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="gpkg" className="text-xs font-mono">GeoPackage (.gpkg — QGIS OGC 1.2)</SelectItem>
                <SelectItem value="geojson" className="text-xs font-mono">GeoJSON (.geojson — RFC 7946)</SelectItem>
                <SelectItem value="kml" className="text-xs font-mono">KML (.kml — Google Earth)</SelectItem>
              </SelectContent>
            </Select>
            <div className="flex items-center gap-4 text-xs">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <Checkbox checked={includeLive} onCheckedChange={(v) => setIncludeLive(Boolean(v))} />
                <span>{t("gis.cad_export_include_live")}</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <Checkbox checked={includeDraft} onCheckedChange={(v) => setIncludeDraft(Boolean(v))} />
                <span>{t("gis.cad_export_include_draft")}</span>
              </label>
            </div>
            <Button type="button" size="sm" disabled={downloading || (!includeLive && !includeDraft)} onClick={() => void handleDownloadSpatial()} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {downloading ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
              {t("gis.cad_export_btn_download")}
            </Button>
          </div>

          <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2.5">
            <div className="text-xs font-semibold text-foreground">{t("gis.cad_export_pdf_heading")}</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="sm:col-span-2 space-y-1">
                <Label className="text-[11px]">{t("gis.cad_export_pdf_title")}</Label>
                <Input value={sheetTitle} onChange={(e) => setSheetTitle(e.target.value)} className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">{t("gis.cad_export_pdf_paper")}</Label>
                <Select value={paperSize} onValueChange={(v) => setPaperSize(v as PdfPaperSize)}>
                  <SelectTrigger className="h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="a3" className="text-xs font-mono">A3 Landscape</SelectItem>
                    <SelectItem value="a4" className="text-xs font-mono">A4 Landscape</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <Button type="button" size="sm" variant="secondary" onClick={() => { onExportPdf(paperSize, sheetTitle); onOpenChange(false); }} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              <Printer className="size-3.5" />
              {t("gis.cad_export_btn_pdf")}
            </Button>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
