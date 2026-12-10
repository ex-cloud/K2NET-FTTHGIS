import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  FileCode2,
  Download,
  CheckCircle2,
  AlertTriangle,
  Layers,
  Gauge,
  Map as MapIcon,
  Radio,
  Cable,
  UploadCloud,
  RefreshCw,
} from "lucide-react";
import {
  Card,
  Badge,
  Button,
  EnterpriseKpiGrid,
  RichKpiCard,
  EnterpriseToolbar,
  DataTable,
  DataTableColumnHeader,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  type ColumnDef,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { downloadSampleGeoJson, downloadSampleKml } from "./gis-kml-parser";

export type ConflictResolution = "SKIP" | "OVERWRITE";

export interface ImportPreviewItem {
  code: string;
  name: string;
  assetType: "ODC" | "ODP" | "CABLE" | string;
  geometryType: string;
  coordinatesSummary: string;
  validationStatus: "READY" | "DUPLICATE_CODE" | "CODE_UNAVAILABLE" | "INVALID_COORDS" | "UNSUPPORTED_GEOM" | string;
  canOverwrite: boolean;
  message: string;
}

export interface ImportQuotaImpact {
  usedOdps: number;
  maxOdps: number;
  remainingOdps: number;
  incomingOdps: number;
  exceedsOdpQuota: boolean;
  usedOdcs: number;
  maxOdcs: number;
  remainingOdcs: number;
  incomingOdcs: number;
  exceedsOdcQuota: boolean;
}

export interface ImportAnalysisResult {
  totalFeatures: number;
  validCount: number;
  invalidCount: number;
  conflictCount: number;
  countsByType?: { odc: number; odp: number; cable: number };
  previewItems?: ImportPreviewItem[];
  quotaImpact?: ImportQuotaImpact;
  conflicts?: Array<{ code?: string; type?: string; conflictType?: string; message?: string }>;
}

export interface ImportCommitResult {
  totalFeatures?: number;
  importedNodes?: number;
  importedOdcs?: number;
  importedOdps?: number;
  importedCables?: number;
  overwrittenNodes?: number;
  ignoredNodes?: number;
  status?: "SUCCESS" | "PARTIAL" | "NO_CHANGES" | string;
  projectName?: string;
}

export function ImportStepIndicator({ currentStep }: { currentStep: 1 | 2 | 3 }) {
  const { t } = useTranslation();
  const steps: Array<{ id: 1 | 2 | 3; label: string }> = [
    { id: 1, label: t("projects.import_step_upload") },
    { id: 2, label: t("projects.import_step_review") },
    { id: 3, label: t("projects.import_step_result") },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      {steps.map((step) => {
        const isActive = currentStep === step.id;
        const isDone = currentStep > step.id;
        return (
          <div
            key={step.id}
            className={`flex items-center gap-3 rounded-lg border px-4 py-3 transition-colors ${
              isActive
                ? "border-primary bg-primary/5"
                : isDone
                  ? "border-border bg-card"
                  : "border-border/50 bg-muted/20"
            }`}
          >
            <div
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-mono font-semibold ${
                isActive || isDone
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {isDone ? <CheckCircle2 className="size-3.5" /> : step.id}
            </div>
            <span
              className={`text-xs font-medium ${
                isActive || isDone ? "text-foreground" : "text-muted-foreground"
              }`}
            >
              {step.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function ImportFormatGuideCard() {
  const { t } = useTranslation();
  return (
    <Card className="p-6 border-border/60 bg-card flex flex-col justify-between gap-5 shadow-xs h-full">
      <div className="space-y-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <FileCode2 className="size-4 text-primary" />
            {t("projects.import_templates_title")}
          </h3>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {t("projects.import_templates_desc")}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={downloadSampleKml}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            <Download className="size-3.5" />
            {t("projects.import_download_kml")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={downloadSampleGeoJson}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            <Download className="size-3.5" />
            {t("projects.import_download_geojson")}
          </Button>
        </div>
      </div>

      <div className="pt-4 border-t border-border/50 space-y-2">
        <h4 className="text-xs font-semibold text-foreground">{t("projects.kml_guide_title")}</h4>
        <ul className="text-xs text-muted-foreground space-y-1.5 list-disc pl-4 leading-relaxed">
          <li>{t("projects.kml_guide_odc")}</li>
          <li>{t("projects.kml_guide_odp")}</li>
          <li>{t("projects.kml_guide_cable")}</li>
        </ul>
      </div>
    </Card>
  );
}

export function ImportPreviewKpiGrid({
  analysis,
  overwriteSelectedCount,
}: {
  analysis: ImportAnalysisResult;
  overwriteSelectedCount: number;
}) {
  const { t } = useTranslation();
  const counts = analysis.countsByType || { odc: 0, odp: 0, cable: 0 };
  const quota = analysis.quotaImpact;
  const exceedsQuota = Boolean(quota?.exceedsOdpQuota || quota?.exceedsOdcQuota);
  const effectiveReady = (analysis.validCount || 0) + overwriteSelectedCount;

  const breakdownText = `${counts.odc} ODC · ${counts.odp} ODP · ${counts.cable} Cables`;
  const quotaDelta = `+${quota?.incomingOdps ?? counts.odp} ODP / +${quota?.incomingOdcs ?? counts.odc} ODC`;
  const quotaSub = exceedsQuota
    ? t("projects.import_kpi_quota_exceeded")
    : t("projects.import_kpi_quota_ok", {
        remaining: (quota?.remainingOdps ?? 0).toLocaleString(),
      });

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("projects.import_kpi_total")}
        value={analysis.totalFeatures ?? 0}
        description={breakdownText}
        icon={<Layers className="size-3.5" />}
      />
      <RichKpiCard
        title={t("projects.import_kpi_ready")}
        value={effectiveReady}
        description={t("projects.import_kpi_ready_sub")}
        icon={<CheckCircle2 className="size-3.5" />}
      />
      <RichKpiCard
        title={t("projects.import_kpi_conflicts")}
        value={analysis.conflictCount ?? 0}
        description={t("projects.import_kpi_conflicts_sub")}
        icon={<AlertTriangle className="size-3.5" />}
      />
      <RichKpiCard
        title={t("projects.import_kpi_quota")}
        value={quotaDelta}
        description={quotaSub}
        icon={<Gauge className="size-3.5" />}
      />
    </EnterpriseKpiGrid>
  );
}

export function ImportPreviewTable({
  items,
  resolutions,
  onResolutionChange,
  onBulkResolution,
  disabled,
}: {
  items: ImportPreviewItem[];
  resolutions: Record<string, ConflictResolution>;
  onResolutionChange: (code: string, value: ConflictResolution) => void;
  onBulkResolution: (value: ConflictResolution) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = React.useState("");

  const hasOverwritableConflicts = React.useMemo(
    () => items.some((i) => i.canOverwrite),
    [items]
  );

  const filteredItems = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.code.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.assetType.toLowerCase().includes(q) ||
        item.validationStatus.toLowerCase().includes(q)
    );
  }, [items, search]);

  const columns = React.useMemo<ColumnDef<ImportPreviewItem>[]>(
    () => [
      {
        accessorKey: "code",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("projects.import_col_code")} />
        ),
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <div className="font-mono text-xs font-medium text-foreground">
              {row.original.code}
            </div>
            {row.original.name && row.original.name !== row.original.code && (
              <div className="text-[11px] text-muted-foreground">{row.original.name}</div>
            )}
          </div>
        ),
      },
      {
        accessorKey: "assetType",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("projects.import_col_type")} />
        ),
        cell: ({ row }) => (
          <Badge variant="outline" className="text-[10px] font-mono">
            {row.original.assetType}
          </Badge>
        ),
      },
      {
        accessorKey: "coordinatesSummary",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("projects.import_col_geometry")} />
        ),
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <div className="font-mono text-[11px] text-foreground">
              {row.original.coordinatesSummary}
            </div>
            <div className="text-[10px] text-muted-foreground">{row.original.geometryType}</div>
          </div>
        ),
      },
      {
        accessorKey: "validationStatus",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("projects.import_col_status")} />
        ),
        cell: ({ row }) => {
          const st = row.original.validationStatus;
          const variant =
            st === "READY"
              ? "secondary"
              : st === "DUPLICATE_CODE"
                ? "outline"
                : "destructive";
          return (
            <div className="space-y-0.5">
              <Badge variant={variant} className="text-[10px] font-mono">
                {st}
              </Badge>
              <div className="text-[11px] text-muted-foreground max-w-xs truncate">
                {row.original.message}
              </div>
            </div>
          );
        },
      },
      {
        id: "action",
        header: () => (
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {t("projects.import_col_action")}
          </span>
        ),
        cell: ({ row }) => {
          const item = row.original;
          if (!item.canOverwrite) {
            return (
              <span className="text-[11px] text-muted-foreground font-mono">
                {item.validationStatus === "READY" ? "CREATE" : "—"}
              </span>
            );
          }
          const currentVal = resolutions[item.code] || "SKIP";
          return (
            <Select
              value={currentVal}
              onValueChange={(val) => onResolutionChange(item.code, val as ConflictResolution)}
              disabled={disabled}
            >
              <SelectTrigger className="h-6 w-28 text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="SKIP" className="text-xs">
                  {t("projects.import_action_skip")}
                </SelectItem>
                <SelectItem value="OVERWRITE" className="text-xs">
                  {t("projects.import_action_overwrite")}
                </SelectItem>
              </SelectContent>
            </Select>
          );
        },
      },
    ],
    [disabled, onResolutionChange, resolutions, t]
  );

  return (
    <div className="rounded-lg border border-border/60 bg-card overflow-hidden">
      <div className="border-b border-border/60">
        <EnterpriseToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder={t("projects.import_search_placeholder")}
          secondaryActions={
            hasOverwritableConflicts ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => onBulkResolution("SKIP")}
                  className="h-7 px-2.5 text-xs font-medium"
                >
                  {t("projects.import_action_skip_all")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => onBulkResolution("OVERWRITE")}
                  className="h-7 px-2.5 text-xs font-medium"
                >
                  {t("projects.import_action_overwrite_all")}
                </Button>
              </div>
            ) : undefined
          }
        />
      </div>

      <DataTable
        columns={columns}
        data={filteredItems}
        density="compact"
        containerClassName="border-0 rounded-none shadow-none bg-transparent"
      />
    </div>
  );
}

export function ImportCommitResultCard({
  projectId,
  commitResult,
  onReset,
  onReanalyze,
}: {
  projectId: string;
  commitResult: ImportCommitResult;
  onReset: () => void;
  onReanalyze: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const importedTotal = Number(commitResult.importedNodes ?? 0);
  const importedOdcs = Number(commitResult.importedOdcs ?? 0);
  const importedOdps = Number(commitResult.importedOdps ?? 0);
  const importedCables = Number(commitResult.importedCables ?? 0);
  const overwritten = Number(commitResult.overwrittenNodes ?? 0);
  const skipped = Number(commitResult.ignoredNodes ?? 0);
  const isNoChanges = commitResult.status === "NO_CHANGES" || importedTotal === 0;

  return (
    <Card className="p-6 border-border/60 bg-card space-y-6 shadow-xs">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
          {isNoChanges ? (
            <AlertTriangle className="size-5 text-destructive" />
          ) : (
            <CheckCircle2 className="size-5 text-primary" />
          )}
        </div>
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-foreground">
            {isNoChanges
              ? t("projects.import_result_no_changes")
              : t("projects.import_result_title")}
          </h3>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {isNoChanges
              ? t("projects.import_result_no_changes_desc")
              : t("projects.import_result_success_desc")}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
          <span className="text-[11px] text-muted-foreground block">
            {t("projects.import_imported_count")}
          </span>
          <span className="font-mono text-base font-semibold text-foreground">{importedTotal}</span>
        </div>
        <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
          <span className="text-[11px] text-muted-foreground block">ODC / ODP</span>
          <span className="font-mono text-base font-semibold text-foreground">
            {importedOdcs} / {importedOdps}
          </span>
        </div>
        <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
          <span className="text-[11px] text-muted-foreground block">Cables</span>
          <span className="font-mono text-base font-semibold text-foreground">{importedCables}</span>
        </div>
        <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
          <span className="text-[11px] text-muted-foreground block">
            {t("projects.import_overwritten_count")}
          </span>
          <span className="font-mono text-base font-semibold text-foreground">{overwritten}</span>
        </div>
        <div className="rounded-lg border border-border/60 bg-muted/20 p-3">
          <span className="text-[11px] text-muted-foreground block">
            {t("projects.import_skipped_count")}
          </span>
          <span className="font-mono text-base font-semibold text-foreground">{skipped}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/50">
        {!isNoChanges && (
          <>
            <Button
              size="sm"
              onClick={() =>
                void navigate({
                  to: "/project/$projectId/infrastructure/topology",
                  params: { projectId },
                })
              }
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              <MapIcon className="size-3.5" />
              {t("projects.import_open_topology")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void navigate({
                  to: "/project/$projectId/inventory/odp",
                  params: { projectId },
                })
              }
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              <Radio className="size-3.5" />
              {t("projects.import_open_odp")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void navigate({
                  to: "/project/$projectId/inventory/cable",
                  params: { projectId },
                })
              }
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              <Cable className="size-3.5" />
              {t("projects.import_open_cables")}
            </Button>
          </>
        )}

        {isNoChanges && (
          <Button
            size="sm"
            variant="outline"
            onClick={onReanalyze}
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            <RefreshCw className="size-3.5" />
            {t("projects.import_reanalyze")}
          </Button>
        )}

        <Button
          size="sm"
          variant={isNoChanges ? "default" : "ghost"}
          onClick={onReset}
          className="h-7 px-2.5 text-xs font-medium gap-1.5"
        >
          <UploadCloud className="size-3.5" />
          {t("projects.import_another_file")}
        </Button>
      </div>
    </Card>
  );
}
