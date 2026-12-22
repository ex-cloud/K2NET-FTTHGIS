import * as React from "react";
import { Link } from "@tanstack/react-router";
import { FolderOpen, HardDrive, Link2, Trash2, Upload } from "lucide-react";
import {
  Button,
  DataTable,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  RichKpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { usePermissions } from "../../hooks/use-permissions";
import {
  CATEGORY_FILTER_OPTIONS,
  formatBytes,
  type StorageVaultSummaryResponse,
  type VaultFileItemResponse,
} from "../../components/storage/file-manager-types";
import { useTenantFileManager } from "../../components/storage/useTenantFileManager";
import { buildFileManagerColumns } from "../../components/storage/file-manager-columns";
import {
  FileDeleteConfirmDialog,
  FileEditMetadataModal,
  FilePreviewModal,
  FileUploadModal,
} from "../../components/storage/FileManagerModals";

function FileManagerKpiSection({
  summary,
  objectCount,
  usedPct,
}: {
  summary?: StorageVaultSummaryResponse;
  objectCount: number;
  usedPct: number;
}) {
  const { t } = useTranslation();
  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("workspace.fm_kpi_storage")}
        value={formatBytes(summary?.totalBytes ?? 0)}
        description={t("workspace.fm_kpi_storage_sub", {
          pct: usedPct.toFixed(1),
          max: summary?.effectiveMaxStorageGb ?? 2,
        })}
        icon={<HardDrive className="size-4" />}
      />
      <RichKpiCard
        title={t("workspace.fm_kpi_files")}
        value={String(summary?.totalFiles ?? objectCount)}
        description={t("workspace.fm_kpi_files_sub")}
        icon={<FolderOpen className="size-4" />}
      />
      <RichKpiCard
        title={t("workspace.fm_kpi_in_use")}
        value={String(summary?.inUseFiles ?? 0)}
        description={t("workspace.fm_kpi_in_use_sub")}
        icon={<Link2 className="size-4" />}
      />
      <RichKpiCard
        title={t("workspace.fm_kpi_orphans")}
        value={String(summary?.orphanFiles ?? 0)}
        description={t("workspace.fm_kpi_orphans_sub", { size: formatBytes(summary?.orphanBytes ?? 0) })}
        icon={<Trash2 className="size-4" />}
      />
    </EnterpriseKpiGrid>
  );
}

function FileManagerPrimaryActions({
  usedPct,
  canUpload,
  canDelete,
  orphanCount,
  onCleanOrphans,
  onOpenUpload,
}: {
  usedPct: number;
  canUpload: boolean;
  canDelete: boolean;
  orphanCount: number;
  onCleanOrphans: () => void;
  onOpenUpload: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-1.5">
      {usedPct >= 80 && (
        <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-xs font-medium">
          <Link to="/billing/marketplace">{t("workspace.fm_btn_upgrade_storage")}</Link>
        </Button>
      )}
      {canDelete && orphanCount > 0 && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onCleanOrphans}
          className="h-7 px-2.5 text-xs font-medium gap-1.5"
        >
          <Trash2 className="size-3.5" />
          {t("workspace.fm_btn_clean_orphans")}
        </Button>
      )}
      {canUpload && (
        <Button
          type="button"
          size="sm"
          onClick={onOpenUpload}
          className="h-7 px-2.5 text-xs font-medium gap-1.5"
        >
          <Upload className="size-3.5" />
          {t("workspace.fm_btn_upload")}
        </Button>
      )}
    </div>
  );
}

export function FileManagerPage() {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const canUpload = canAccess("storage.files.upload");
  const canDelete = canAccess("storage.files.delete");

  const initialParams = React.useMemo(() => {
    if (typeof window === "undefined") return { category: "all", orphanOnly: false };
    const sp = new URLSearchParams(window.location.search);
    return {
      category: sp.get("category") || "all",
      orphanOnly: sp.get("orphanOnly") === "true",
    };
  }, []);

  const [searchQuery, setSearchQuery] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState(initialParams.category);
  const [projectFilter, setProjectFilter] = React.useState("all");
  const [orphanOnly, setOrphanOnly] = React.useState(initialParams.orphanOnly);
  const [compactView, setCompactView] = React.useState(false);

  const [selectedKeys, setSelectedKeys] = React.useState<Set<string>>(new Set());
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [previewTarget, setPreviewTarget] = React.useState<VaultFileItemResponse | null>(null);
  const [editTarget, setEditTarget] = React.useState<VaultFileItemResponse | null>(null);
  const [deleteSingleTarget, setDeleteSingleTarget] = React.useState<VaultFileItemResponse | null>(null);
  const [deleteBulkTargets, setDeleteBulkTargets] = React.useState<VaultFileItemResponse[]>([]);

  const {
    summary,
    objects,
    isLoadingObjects,
    projects,
    refetchAll,
    uploadMutation,
    updateMetadataMutation,
    deleteSingleMutation,
    bulkDeleteMutation,
    downloadFile,
  } = useTenantFileManager({
    category: categoryFilter,
    projectId: projectFilter,
    search: searchQuery,
    orphanOnly,
  });

  React.useEffect(() => {
    const valid = new Set(objects.map((o) => o.key));
    setSelectedKeys((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      prev.forEach((k) => {
        if (valid.has(k)) next.add(k);
      });
      return next.size === prev.size ? prev : next;
    });
  }, [objects]);

  const toggleSelectKey = React.useCallback((key: string, checked: boolean) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  const allVisibleSelected = objects.length > 0 && objects.every((o) => selectedKeys.has(o.key));

  const toggleSelectAll = React.useCallback(
    (checked: boolean) => {
      setSelectedKeys(checked ? new Set(objects.map((o) => o.key)) : new Set());
    },
    [objects]
  );

  const selectedItems = React.useMemo(
    () => objects.filter((o) => selectedKeys.has(o.key)),
    [objects, selectedKeys]
  );
  const selectedTotalBytes = React.useMemo(
    () => selectedItems.reduce((sum, item) => sum + item.sizeBytes, 0),
    [selectedItems]
  );
  const orphanItems = React.useMemo(() => objects.filter((o) => o.orphan), [objects]);

  const columns = React.useMemo(
    () =>
      buildFileManagerColumns({
        t,
        canUpload,
        canDelete,
        allVisibleSelected,
        selectedKeys,
        onToggleSelectAll: toggleSelectAll,
        onToggleSelectKey: toggleSelectKey,
        onPreview: setPreviewTarget,
        onDownload: (item) => void downloadFile(item),
        onEdit: setEditTarget,
        onDelete: setDeleteSingleTarget,
      }),
    [allVisibleSelected, canDelete, canUpload, downloadFile, selectedKeys, t, toggleSelectAll, toggleSelectKey]
  );

  const usedPct = summary?.usedPercentage ?? 0;

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<FolderOpen className="size-5" />}
        title={t("workspace.fm_title")}
        description={t("workspace.fm_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("workspace.fm_kpi_files"), count: summary?.totalFiles ?? objects.length },
          { label: t("workspace.fm_kpi_orphans"), count: summary?.orphanFiles ?? 0, variant: "muted" },
        ]}
        kpiGrid={
          <FileManagerKpiSection summary={summary} objectCount={objects.length} usedPct={usedPct} />
        }
        toolbar={
          <div className="space-y-2.5">
            <EnterpriseToolbar
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder={t("workspace.fm_search_placeholder")}
              compactView={compactView}
              onToggleCompactView={() => setCompactView((v) => !v)}
              onRefresh={refetchAll}
              isRefreshing={isLoadingObjects}
              filters={
                <div className="flex flex-wrap items-center gap-1.5">
                  <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                    <SelectTrigger className="h-7 w-40 text-xs">
                      <SelectValue placeholder={t("workspace.fm_filter_all_folders")} />
                    </SelectTrigger>
                    <SelectContent>
                      {CATEGORY_FILTER_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value} className="text-xs">
                          {t(opt.labelKey)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select value={projectFilter} onValueChange={setProjectFilter}>
                    <SelectTrigger className="h-7 w-40 text-xs">
                      <SelectValue placeholder={t("workspace.fm_filter_all_projects")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all" className="text-xs">
                        {t("workspace.fm_filter_all_projects")}
                      </SelectItem>
                      {projects.map((p) => (
                        <SelectItem key={p.id} value={p.id} className="text-xs">
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Button
                    type="button"
                    size="sm"
                    variant={orphanOnly ? "secondary" : "outline"}
                    onClick={() => setOrphanOnly((v) => !v)}
                    className="h-7 px-2.5 text-xs font-medium"
                  >
                    {t("workspace.fm_filter_orphans_only")}
                  </Button>
                </div>
              }
              primaryAction={
                <FileManagerPrimaryActions
                  usedPct={usedPct}
                  canUpload={canUpload}
                  canDelete={canDelete}
                  orphanCount={orphanItems.length}
                  onCleanOrphans={() => setDeleteBulkTargets(orphanItems)}
                  onOpenUpload={() => setUploadOpen(true)}
                />
              }
            />

            {canDelete && selectedItems.length > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-muted/40 px-3 py-1.5">
                <span className="text-xs font-medium text-foreground">
                  {t("workspace.fm_selected_count", {
                    count: selectedItems.length,
                    size: formatBytes(selectedTotalBytes),
                  })}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedKeys(new Set())}
                    className="h-7 px-2.5 text-xs font-medium"
                  >
                    {t("workspace.fm_clear_selection")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    onClick={() => setDeleteBulkTargets(selectedItems)}
                    className="h-7 px-2.5 text-xs font-medium gap-1.5"
                  >
                    <Trash2 className="size-3.5" />
                    {t("workspace.fm_btn_bulk_delete", { count: selectedItems.length })}
                  </Button>
                </div>
              </div>
            )}
          </div>
        }
      >
        <DataTable
          columns={columns}
          data={objects}
          isLoading={isLoadingObjects}
          density="compact"
          emptyState={{
            icon: <FolderOpen className="size-5 text-muted-foreground/60" />,
            title: t("workspace.fm_empty_title"),
            description: t("workspace.fm_empty_desc"),
            action: canUpload ? (
              <Button type="button" size="sm" onClick={() => setUploadOpen(true)} className="gap-1.5">
                <Upload className="size-3.5" />
                {t("workspace.fm_btn_upload")}
              </Button>
            ) : undefined,
          }}
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
        />
      </EnterpriseCommandCenterShell>

      <FileUploadModal
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        projects={projects}
        isUploading={uploadMutation.isPending}
        onSubmit={(payload) =>
          uploadMutation.mutate(payload, {
            onSuccess: () => setUploadOpen(false),
          })
        }
      />

      <FileEditMetadataModal
        file={editTarget}
        projects={projects}
        isSaving={updateMetadataMutation.isPending}
        onClose={() => setEditTarget(null)}
        onSave={(payload) =>
          updateMetadataMutation.mutate(payload, {
            onSuccess: () => setEditTarget(null),
          })
        }
      />

      <FilePreviewModal
        file={previewTarget}
        onClose={() => setPreviewTarget(null)}
        onDownload={(item) => void downloadFile(item)}
      />

      <FileDeleteConfirmDialog
        singleTarget={deleteSingleTarget}
        bulkTargets={deleteBulkTargets}
        isDeleting={deleteSingleMutation.isPending || bulkDeleteMutation.isPending}
        onClose={() => {
          setDeleteSingleTarget(null);
          setDeleteBulkTargets([]);
        }}
        onConfirmSingle={(key, force) =>
          deleteSingleMutation.mutate(
            { key, force },
            {
              onSuccess: () => {
                setDeleteSingleTarget(null);
                setSelectedKeys((prev) => {
                  const next = new Set(prev);
                  next.delete(key);
                  return next;
                });
              },
            }
          )
        }
        onConfirmBulk={(keys, force) =>
          bulkDeleteMutation.mutate(
            { keys, force },
            {
              onSuccess: () => {
                setDeleteBulkTargets([]);
                setSelectedKeys(new Set());
              },
            }
          )
        }
      />
    </>
  );
}
