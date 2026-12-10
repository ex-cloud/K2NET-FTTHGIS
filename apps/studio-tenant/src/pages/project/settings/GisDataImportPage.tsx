import * as React from "react";
import { useParams } from "@tanstack/react-router";
import {
  UploadCloud,
  FileCode2,
  CheckCircle2,
  Loader2,
  X,
  RefreshCw,
} from "lucide-react";
import { PageLayout, PageHero, Card, Button } from "@k2net/ui";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import {
  ALLOWED_GIS_EXTENSIONS,
  MAX_GIS_IMPORT_BYTES,
  prepareGeoJsonUploadFile,
} from "./gis-kml-parser";
import {
  ImportStepIndicator,
  ImportFormatGuideCard,
  ImportPreviewKpiGrid,
  ImportPreviewTable,
  ImportCommitResultCard,
  type ConflictResolution,
  type ImportAnalysisResult,
  type ImportCommitResult,
} from "./GisImportParts";

function initResolutions(analysis: ImportAnalysisResult): Record<string, ConflictResolution> {
  const map: Record<string, ConflictResolution> = {};
  for (const item of analysis.previewItems || []) {
    if (item.canOverwrite) {
      map[item.code] = "SKIP";
    }
  }
  return map;
}

function showHonestCommitToast(
  res: ImportCommitResult,
  t: ReturnType<typeof useTranslation>["t"]
) {
  const imported = Number(res.importedNodes ?? 0);
  const skipped = Number(res.ignoredNodes ?? 0);
  if (res.status === "NO_CHANGES" || imported === 0) {
    toast.warning(t("projects.import_no_changes_toast", { skipped }));
  } else if (res.status === "PARTIAL" || skipped > 0) {
    toast.success(t("projects.import_partial_toast", { imported, skipped }));
  } else {
    toast.success(t("projects.import_success_count", { imported }));
  }
}

function ActiveFileHeaderCard({
  selectedFile,
  isBusy,
  isAnalyzing,
  isImporting,
  exceedsQuota,
  onSelectClick,
  onReanalyze,
  onCommit,
  onClear,
}: {
  selectedFile: File;
  isBusy: boolean;
  isAnalyzing: boolean;
  isImporting: boolean;
  exceedsQuota: boolean;
  onSelectClick: () => void;
  onReanalyze: () => void;
  onCommit: () => void;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Card className="p-4 border-border/60 bg-card flex flex-wrap items-center justify-between gap-4 shadow-xs">
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <FileCode2 className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground truncate">{selectedFile.name}</p>
          <p className="text-xs text-muted-foreground">
            {t("projects.import_selected_file")}: {(selectedFile.size / 1024).toFixed(1)} KB
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={onSelectClick}
          disabled={isBusy}
          className="h-7 px-2.5 text-xs font-medium gap-1.5"
        >
          <UploadCloud className="size-3.5" />
          {t("projects.import_select_file")}
        </Button>

        <Button
          size="sm"
          variant="outline"
          onClick={onReanalyze}
          disabled={isBusy}
          className="h-7 px-2.5 text-xs font-medium gap-1.5"
        >
          {isAnalyzing ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <RefreshCw className="size-3.5" />
          )}
          {t("projects.import_reanalyze")}
        </Button>

        <Button
          size="sm"
          onClick={onCommit}
          disabled={isBusy || exceedsQuota}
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
      </div>
    </Card>
  );
}

function ImportDropzoneCard({
  selectedFile,
  isDragging,
  isAnalyzing,
  isBusy,
  canManageNetwork,
  onDragChange,
  onDropFile,
  onSelectClick,
}: {
  selectedFile: File | null;
  isDragging: boolean;
  isAnalyzing: boolean;
  isBusy: boolean;
  canManageNetwork: boolean;
  onDragChange: (dragging: boolean) => void;
  onDropFile: (file: File | null) => void;
  onSelectClick: () => void;
}) {
  const { t } = useTranslation();
  const title = isAnalyzing
    ? t("projects.importing")
    : selectedFile
      ? selectedFile.name
      : t("projects.upload_dropzone");
  const subtitle = selectedFile
    ? `${t("projects.import_selected_file")}: ${(selectedFile.size / 1024).toFixed(1)} KB`
    : t("projects.supported_formats");

  return (
    <Card className="lg:col-span-7 p-6 border-border/60 bg-card shadow-xs flex flex-col justify-center">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (canManageNetwork) onDragChange(true);
        }}
        onDragLeave={() => onDragChange(false)}
        onDrop={(e) => {
          e.preventDefault();
          onDragChange(false);
          if (canManageNetwork) onDropFile(e.dataTransfer.files?.[0] || null);
        }}
        className={`flex flex-col items-center justify-center p-10 rounded-xl border border-dashed text-center space-y-4 transition-colors ${
          isDragging ? "border-primary bg-primary/5" : "border-border bg-muted/20"
        }`}
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
          {isAnalyzing ? (
            <Loader2 className="h-6 w-6 animate-spin" />
          ) : selectedFile ? (
            <FileCode2 className="h-6 w-6" />
          ) : (
            <UploadCloud className="h-6 w-6" />
          )}
        </div>

        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>

        {!canManageNetwork ? (
          <p className="text-xs text-muted-foreground">
            {t("projects.import_permission_denied")}
          </p>
        ) : (
          <Button
            size="sm"
            onClick={onSelectClick}
            disabled={isBusy}
            className="h-7 px-3 text-xs font-medium gap-1.5"
          >
            <UploadCloud className="size-3.5" />
            {t("projects.import_select_file")}
          </Button>
        )}
      </div>
    </Card>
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
  const [resolutions, setResolutions] = React.useState<Record<string, ConflictResolution>>({});

  const isBusy = isAnalyzing || isImporting;
  const currentStep: 1 | 2 | 3 = commitResult ? 3 : analysis ? 2 : 1;

  const analyzeFile = React.useCallback(
    async (file: File) => {
      if (!projectId) return;
      setIsAnalyzing(true);
      setCommitResult(null);
      try {
        const uploadFile = await prepareGeoJsonUploadFile(file);
        const formData = new FormData();
        formData.append("file", uploadFile);
        const endpoint = `/api/v1/network/import/${encodeURIComponent(projectId)}/analyze`;
        const res = await apiClient<ImportAnalysisResult>(endpoint, {
          method: "POST",
          body: formData,
        });
        setAnalysis(res);
        setResolutions(initResolutions(res));
      } catch (err) {
        setAnalysis(null);
        toast.error(err instanceof Error ? err.message : t("projects.import_error"));
      } finally {
        setIsAnalyzing(false);
      }
    },
    [projectId, t]
  );

  const validateAndSelectFile = React.useCallback(
    (file: File | null) => {
      if (!file) return;
      const lower = file.name.toLowerCase();
      if (!ALLOWED_GIS_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
        toast.error(t("projects.import_invalid_type"));
        return;
      }
      if (file.size > MAX_GIS_IMPORT_BYTES) {
        toast.error(t("projects.import_file_too_large"));
        return;
      }
      setSelectedFile(file);
      setAnalysis(null);
      setCommitResult(null);
      setResolutions({});
      void analyzeFile(file);
    },
    [analyzeFile, t]
  );

  const handleClear = React.useCallback(() => {
    setSelectedFile(null);
    setAnalysis(null);
    setCommitResult(null);
    setResolutions({});
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  const handleCommit = React.useCallback(async () => {
    if (!selectedFile || !projectId) return;
    setIsImporting(true);
    try {
      const uploadFile = await prepareGeoJsonUploadFile(selectedFile);
      const formData = new FormData();
      formData.append("file", uploadFile);
      if (Object.keys(resolutions).length > 0) {
        formData.append("resolutions", JSON.stringify(resolutions));
      }
      const endpoint = `/api/v1/network/import/${encodeURIComponent(projectId)}?dryRun=false`;
      const res = await apiClient<ImportCommitResult>(endpoint, {
        method: "POST",
        body: formData,
      });
      setCommitResult(res);
      showHonestCommitToast(res, t);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("projects.import_error"));
    } finally {
      setIsImporting(false);
    }
  }, [projectId, resolutions, selectedFile, t]);

  const handleResolutionChange = React.useCallback((code: string, value: ConflictResolution) => {
    setResolutions((prev) => ({ ...prev, [code]: value }));
  }, []);

  const handleBulkResolution = React.useCallback(
    (value: ConflictResolution) => {
      if (!analysis?.previewItems) return;
      const next: Record<string, ConflictResolution> = {};
      for (const item of analysis.previewItems) {
        if (item.canOverwrite) {
          next[item.code] = value;
        }
      }
      setResolutions(next);
    },
    [analysis]
  );

  const overwriteSelectedCount = React.useMemo(
    () => Object.values(resolutions).filter((v) => v === "OVERWRITE").length,
    [resolutions]
  );

  const exceedsQuota = Boolean(
    analysis?.quotaImpact?.exceedsOdpQuota || analysis?.quotaImpact?.exceedsOdcQuota
  );

  return (
    <PageLayout variant="workspace" spaceY="space-y-6" maxWidth="max-w-7xl">
      <PageHero
        title={t("projects.gis_import_title")}
        subtitle={t("projects.gis_import_subtitle")}
        icon={UploadCloud}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept=".geojson,.json,.kml"
        onChange={(e) => validateAndSelectFile(e.target.files?.[0] || null)}
        className="hidden"
        disabled={!canManageNetwork || isBusy}
      />

      <ImportStepIndicator currentStep={currentStep} />

      {currentStep === 1 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <ImportDropzoneCard
            selectedFile={selectedFile}
            isDragging={isDragging}
            isAnalyzing={isAnalyzing}
            isBusy={isBusy}
            canManageNetwork={canManageNetwork}
            onDragChange={setIsDragging}
            onDropFile={validateAndSelectFile}
            onSelectClick={() => fileInputRef.current?.click()}
          />

          <div className="lg:col-span-5">
            <ImportFormatGuideCard />
          </div>
        </div>
      )}

      {currentStep === 2 && selectedFile && analysis && (
        <div className="space-y-6">
          <ActiveFileHeaderCard
            selectedFile={selectedFile}
            isBusy={isBusy}
            isAnalyzing={isAnalyzing}
            isImporting={isImporting}
            exceedsQuota={exceedsQuota}
            onSelectClick={() => fileInputRef.current?.click()}
            onReanalyze={() => void analyzeFile(selectedFile)}
            onCommit={() => void handleCommit()}
            onClear={handleClear}
          />

          <ImportPreviewKpiGrid
            analysis={analysis}
            overwriteSelectedCount={overwriteSelectedCount}
          />

          <ImportPreviewTable
            items={analysis.previewItems || []}
            resolutions={resolutions}
            onResolutionChange={handleResolutionChange}
            onBulkResolution={handleBulkResolution}
            disabled={isBusy}
          />
        </div>
      )}

      {currentStep === 3 && commitResult && (
        <ImportCommitResultCard
          projectId={projectId}
          commitResult={commitResult}
          onReset={handleClear}
          onReanalyze={() => {
            if (selectedFile) void analyzeFile(selectedFile);
          }}
        />
      )}
    </PageLayout>
  );
}
