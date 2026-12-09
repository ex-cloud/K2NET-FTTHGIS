import * as React from "react";
import { useParams } from "@tanstack/react-router";
import {
  UploadCloud,
  FileCode2,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  X,
  SearchCheck,
} from "lucide-react";
import { PageLayout, PageHero, Card, Button, Badge } from "@k2net/ui";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_EXTENSIONS = [".geojson", ".json", ".kml"];

interface ImportAnalysisResult {
  totalFeatures?: number;
  conflicts?: Array<{ code?: string; reason?: string; message?: string }>;
  newNodes?: number;
  existingNodes?: number;
  [key: string]: unknown;
}

interface ImportCommitResult {
  imported?: number;
  importedCount?: number;
  ignored?: number;
  ignoredCount?: number;
  nodesImported?: number;
  nodesIgnored?: number;
  status?: string;
  message?: string;
  [key: string]: unknown;
}

function parseKmlCoordinates(coordText: string): number[][] {
  return coordText
    .trim()
    .split(/\s+/)
    .map((tuple) => {
      const parts = tuple.split(",").map((n) => Number(n.trim()));
      return parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])
        ? [parts[0], parts[1]]
        : null;
    })
    .filter((c): c is number[] => c !== null);
}

/**
 * Converts basic KML Placemarks (Point & LineString) into a GeoJSON FeatureCollection File
 * using browser DOMParser (safe XML parsing, zero innerHTML).
 */
async function prepareGeoJsonUploadFile(file: File): Promise<File> {
  const lowerName = file.name.toLowerCase();
  if (!lowerName.endsWith(".kml")) {
    return file;
  }

  const rawText = await file.text();
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(rawText, "application/xml");
  if (xmlDoc.querySelector("parsererror")) {
    throw new Error("Invalid KML XML syntax");
  }

  const placemarks = Array.from(xmlDoc.getElementsByTagName("Placemark"));
  const features: Array<Record<string, unknown>> = [];

  placemarks.forEach((pm, index) => {
    const nameEl = pm.getElementsByTagName("name")[0];
    const descEl = pm.getElementsByTagName("description")[0];
    const code = (nameEl?.textContent || `KML-NODE-${index + 1}`).trim();
    const description = (descEl?.textContent || "").trim();

    const pointEl = pm.getElementsByTagName("Point")[0];
    if (pointEl) {
      const coordsEl = pointEl.getElementsByTagName("coordinates")[0];
      const coords = coordsEl?.textContent ? parseKmlCoordinates(coordsEl.textContent) : [];
      if (coords.length > 0) {
        features.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: coords[0] },
          properties: { code, name: code, description, type: "ODP" },
        });
      }
      return;
    }

    const lineEl = pm.getElementsByTagName("LineString")[0];
    if (lineEl) {
      const coordsEl = lineEl.getElementsByTagName("coordinates")[0];
      const coords = coordsEl?.textContent ? parseKmlCoordinates(coordsEl.textContent) : [];
      if (coords.length >= 2) {
        features.push({
          type: "Feature",
          geometry: { type: "LineString", coordinates: coords },
          properties: { code, name: code, description, type: "CABLE" },
        });
      }
    }
  });

  const geoJsonBlob = new Blob(
    [JSON.stringify({ type: "FeatureCollection", features })],
    { type: "application/geo+json" }
  );
  const convertedName = file.name.replace(/\.kml$/i, ".geojson");
  return new File([geoJsonBlob], convertedName, { type: "application/geo+json" });
}

function ImportAnalysisSummary({ analysis }: { analysis: ImportAnalysisResult }) {
  const { t } = useTranslation();
  const conflicts = Array.isArray(analysis.conflicts) ? analysis.conflicts : [];
  const conflictCount = conflicts.length;

  return (
    <div className="rounded-lg border border-border/60 bg-muted/20 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
          <SearchCheck className="size-3.5 text-primary" />
          {t("projects.import_analysis_title")}
        </h4>
        <Badge variant={conflictCount > 0 ? "outline" : "secondary"} className="text-[10px]">
          {t("projects.import_conflicts_count")}: {conflictCount}
        </Badge>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
        <div className="rounded-md border border-border/50 bg-card p-2.5">
          <span className="text-[11px] text-muted-foreground block">
            {t("projects.import_total_features")}
          </span>
          <span className="font-mono text-sm font-semibold text-foreground">
            {Number(analysis.totalFeatures ?? 0)}
          </span>
        </div>
        <div className="rounded-md border border-border/50 bg-card p-2.5">
          <span className="text-[11px] text-muted-foreground block">
            {t("projects.import_imported_count")}
          </span>
          <span className="font-mono text-sm font-semibold text-foreground">
            {Number(analysis.newNodes ?? 0)}
          </span>
        </div>
        <div className="rounded-md border border-border/50 bg-card p-2.5">
          <span className="text-[11px] text-muted-foreground block">
            {t("projects.import_conflicts_count")}
          </span>
          <span className="font-mono text-sm font-semibold text-foreground">
            {conflictCount}
          </span>
        </div>
      </div>
      {conflictCount > 0 && (
        <div className="flex items-start gap-2 text-xs text-muted-foreground pt-1">
          <AlertTriangle className="size-3.5 shrink-0 mt-0.5 text-foreground" />
          <span>
            {conflicts
              .slice(0, 5)
              .map((c) => c.code || c.message || c.reason)
              .filter(Boolean)
              .join(", ")}
          </span>
        </div>
      )}
    </div>
  );
}

function ImportCommitSummary({ commitResult }: { commitResult: ImportCommitResult }) {
  const { t } = useTranslation();
  const importedCount =
    commitResult.nodesImported ?? commitResult.importedCount ?? commitResult.imported ?? 0;
  const skippedCount =
    commitResult.nodesIgnored ?? commitResult.ignoredCount ?? commitResult.ignored ?? 0;

  return (
    <div className="rounded-lg border border-border/60 bg-muted/20 p-4 space-y-2">
      <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
        <CheckCircle2 className="size-3.5 text-primary" />
        {t("projects.import_result_title")}
      </h4>
      <div className="flex flex-wrap gap-4 text-xs">
        <span className="text-muted-foreground">
          {t("projects.import_imported_count")}:{" "}
          <strong className="font-mono text-foreground">{Number(importedCount)}</strong>
        </span>
        <span className="text-muted-foreground">
          {t("projects.import_skipped_count")}:{" "}
          <strong className="font-mono text-foreground">{Number(skippedCount)}</strong>
        </span>
      </div>
    </div>
  );
}

function ImportActionBar({
  selectedFile,
  isBusy,
  isAnalyzing,
  isImporting,
  onSelectClick,
  onAnalyze,
  onCommit,
  onClear,
}: {
  selectedFile: File | null;
  isBusy: boolean;
  isAnalyzing: boolean;
  isImporting: boolean;
  onSelectClick: () => void;
  onAnalyze: () => void;
  onCommit: () => void;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
      <Button
        size="sm"
        variant={selectedFile ? "outline" : "default"}
        onClick={onSelectClick}
        disabled={isBusy}
        className="h-7 px-2.5 text-xs font-medium gap-1.5"
      >
        <UploadCloud className="size-3.5" />
        {t("projects.import_select_file")}
      </Button>

      {selectedFile && (
        <>
          <Button
            size="sm"
            variant="outline"
            onClick={onAnalyze}
            disabled={isBusy}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isAnalyzing ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <SearchCheck className="size-3.5" />
            )}
            {t("projects.import_analyze_btn")}
          </Button>

          <Button
            size="sm"
            onClick={onCommit}
            disabled={isBusy}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            {isImporting ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="size-3.5" />
            )}
            {isImporting ? t("projects.importing") : t("projects.import_commit_btn")}
          </Button>

          <Button
            size="sm"
            variant="ghost"
            onClick={onClear}
            disabled={isBusy}
            className="h-7 px-2 text-xs font-medium gap-1"
          >
            <X className="size-3.5" />
            {t("projects.import_clear_btn")}
          </Button>
        </>
      )}
    </div>
  );
}

export function GisDataImportPage() {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const canManageNetwork = canAccess("network.manage");

  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const [isAnalyzing, setIsAnalyzing] = React.useState(false);
  const [isImporting, setIsImporting] = React.useState(false);
  const [analysis, setAnalysis] = React.useState<ImportAnalysisResult | null>(null);
  const [commitResult, setCommitResult] = React.useState<ImportCommitResult | null>(null);

  const isBusy = isAnalyzing || isImporting;

  const validateAndSelectFile = React.useCallback(
    (file: File | null) => {
      if (!file) return;
      const lower = file.name.toLowerCase();
      if (!ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
        toast.error(t("projects.import_invalid_type"));
        return;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        toast.error(t("projects.import_file_too_large"));
        return;
      }
      setSelectedFile(file);
      setAnalysis(null);
      setCommitResult(null);
    },
    [t]
  );

  const handleClear = () => {
    setSelectedFile(null);
    setAnalysis(null);
    setCommitResult(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const runUpload = async (mode: "analyze" | "commit") => {
    if (!selectedFile || !projectId) return;
    if (mode === "analyze") {
      setIsAnalyzing(true);
      setCommitResult(null);
    } else {
      setIsImporting(true);
    }
    try {
      const uploadFile = await prepareGeoJsonUploadFile(selectedFile);
      const formData = new FormData();
      formData.append("file", uploadFile);
      const encodedId = encodeURIComponent(projectId);
      const endpoint =
        mode === "analyze"
          ? `/api/v1/network/import/${encodedId}/analyze`
          : `/api/v1/network/import/${encodedId}?dryRun=false`;

      if (mode === "analyze") {
        const res = await apiClient<ImportAnalysisResult>(endpoint, { method: "POST", body: formData });
        setAnalysis(res);
      } else {
        const res = await apiClient<ImportCommitResult>(endpoint, { method: "POST", body: formData });
        setCommitResult(res);
        toast.success(t("projects.import_success"));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("projects.import_error"));
    } finally {
      setIsAnalyzing(false);
      setIsImporting(false);
    }
  };

  return (
    <PageLayout variant="workspace" spaceY="space-y-6" maxWidth="max-w-4xl">
      <PageHero
        title={t("projects.gis_import_title")}
        subtitle={t("projects.gis_import_subtitle")}
        icon={UploadCloud}
      />

      <Card className="p-6 border-border/60 bg-card space-y-5 shadow-xs">
        <input
          ref={fileInputRef}
          type="file"
          accept=".geojson,.json,.kml"
          onChange={(e) => validateAndSelectFile(e.target.files?.[0] || null)}
          className="hidden"
          disabled={!canManageNetwork || isBusy}
        />

        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (canManageNetwork) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (canManageNetwork) validateAndSelectFile(e.dataTransfer.files?.[0] || null);
          }}
          className={`flex flex-col items-center justify-center p-8 rounded-xl border border-dashed text-center space-y-3 transition-colors ${
            isDragging ? "border-primary bg-primary/5" : "border-border bg-muted/20"
          }`}
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            {selectedFile ? <FileCode2 className="h-6 w-6" /> : <UploadCloud className="h-6 w-6" />}
          </div>

          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-foreground">
              {selectedFile ? selectedFile.name : t("projects.upload_dropzone")}
            </h3>
            <p className="text-xs text-muted-foreground">
              {selectedFile
                ? `${t("projects.import_selected_file")}: ${(selectedFile.size / 1024).toFixed(1)} KB`
                : t("projects.supported_formats")}
            </p>
          </div>

          {!canManageNetwork ? (
            <p className="text-xs text-muted-foreground">{t("projects.import_permission_denied")}</p>
          ) : (
            <ImportActionBar
              selectedFile={selectedFile}
              isBusy={isBusy}
              isAnalyzing={isAnalyzing}
              isImporting={isImporting}
              onSelectClick={() => fileInputRef.current?.click()}
              onAnalyze={() => void runUpload("analyze")}
              onCommit={() => void runUpload("commit")}
              onClear={handleClear}
            />
          )}
        </div>

        {analysis && <ImportAnalysisSummary analysis={analysis} />}
        {commitResult && <ImportCommitSummary commitResult={commitResult} />}

        <div className="pt-2 border-t border-border/40 space-y-2">
          <h4 className="text-xs font-semibold text-foreground">{t("projects.kml_guide_title")}</h4>
          <ul className="text-xs text-muted-foreground space-y-1 list-disc pl-4 leading-relaxed">
            <li>{t("projects.kml_guide_odc")}</li>
            <li>{t("projects.kml_guide_odp")}</li>
            <li>{t("projects.kml_guide_cable")}</li>
          </ul>
        </div>
      </Card>
    </PageLayout>
  );
}
