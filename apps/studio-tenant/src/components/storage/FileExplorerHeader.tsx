import * as React from "react";
import {
  ChevronRight,
  Folder,
  FolderInput,
  FolderPlus,
  LayoutGrid,
  List,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import {
  Badge,
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { useTranslation, type TranslationKey } from "@k2net/i18n";
import {
  formatBytes,
  type ProjectOption,
  type VaultFileItemResponse,
} from "./file-manager-types";
import type { VaultQuickView } from "./VaultFolderSidebar";
import { FolderContextMenu } from "./FileManagerContextMenus";

export type FileTypeFilter = "all" | "pdf" | "image" | "gis" | "sheet" | "archive";
export type ExplorerViewMode = "list" | "grid";

const SEGMENT_LABELS: Record<string, TranslationKey> = {
  documents: "workspace.fm_nav_documents",
  "documents/legal": "workspace.fm_cat_legal",
  "documents/technical": "workspace.fm_cat_technical",
  "documents/compliance": "workspace.fm_cat_compliance",
  "documents/billing": "workspace.fm_cat_billing",
  "cad-annotations": "workspace.fm_cat_survey_photos",
  "network/assets": "workspace.fm_cat_network_assets",
  "tasks/attachments": "workspace.fm_cat_tasks",
  exports: "workspace.fm_cat_exports",
  branding: "workspace.fm_cat_branding",
  "users/avatars": "workspace.fm_cat_avatars",
};

function labelForPath(
  path: string,
  projectNameById: Map<string, string>,
  t: (k: TranslationKey) => string
): string {
  const mapped = SEGMENT_LABELS[path];
  if (mapped) return t(mapped);
  const parts = path.split("/");
  const last = parts[parts.length - 1] || path;
  return projectNameById.get(last.toLowerCase()) || last;
}

export function FileExplorerHeader({
  quickView,
  activeFolder,
  visibleCount,
  orphanCount,
  canUpload,
  canDelete,
  searchQuery,
  projectFilter,
  fileTypeFilter,
  viewMode,
  isFetching,
  projects,
  childFolders,
  folderCounts,
  selectedItems,
  onSelectRoot,
  onSelectFolder,
  onSearchChange,
  onProjectFilterChange,
  onFileTypeFilterChange,
  onViewModeChange,
  onRefresh,
  onOpenNewFolder,
  onCleanOrphans,
  onOpenUpload,
  onOpenRetentionPolicy,
  onEmptyTrash,
  onClearSelection,
  onBulkMove,
  onBulkDelete,
  onNewSubfolder,
  onUploadHere,
  onRenameFolder,
  onDeleteFolder,
}: {
  quickView: VaultQuickView;
  activeFolder: string;
  visibleCount: number;
  orphanCount: number;
  canUpload: boolean;
  canDelete: boolean;
  searchQuery: string;
  projectFilter: string;
  fileTypeFilter: FileTypeFilter;
  viewMode: ExplorerViewMode;
  isFetching: boolean;
  projects: ProjectOption[];
  childFolders: string[];
  folderCounts: Map<string, number>;
  selectedItems: VaultFileItemResponse[];
  onSelectRoot: () => void;
  onSelectFolder: (folder: string) => void;
  onSearchChange: (v: string) => void;
  onProjectFilterChange: (v: string) => void;
  onFileTypeFilterChange: (v: FileTypeFilter) => void;
  onViewModeChange: (v: ExplorerViewMode) => void;
  onRefresh: () => void;
  onOpenNewFolder: () => void;
  onCleanOrphans: () => void;
  onOpenUpload: () => void;
  onOpenRetentionPolicy?: () => void;
  onEmptyTrash?: () => void;
  onClearSelection: () => void;
  onBulkMove: () => void;
  onBulkDelete: () => void;
  onNewSubfolder: (parentFolder: string) => void;
  onUploadHere: (folder: string) => void;
  onRenameFolder: (folder: string) => void;
  onDeleteFolder: (folder: string) => void;
}) {
  const { t } = useTranslation();

  const projectNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects) {
      if (p.id && p.name) map.set(p.id.toLowerCase(), p.name);
    }
    return map;
  }, [projects]);

  const breadcrumbs = React.useMemo(() => {
    if (quickView !== "folder" || !activeFolder) return [];
    const parts = activeFolder.split("/").filter(Boolean);
    const items: Array<{ path: string; label: string }> = [];
    for (let i = 0; i < parts.length; i++) {
      const path = parts.slice(0, i + 1).join("/");
      items.push({ path, label: labelForPath(path, projectNameById, t) });
    }
    return items;
  }, [activeFolder, projectNameById, quickView, t]);

  const quickViewLabel =
    quickView === "folders"
      ? t("workspace.fm_nav_all_folders")
      : quickView === "recent"
        ? t("workspace.fm_nav_recent")
        : quickView === "in_use"
          ? t("workspace.fm_nav_in_use")
          : quickView === "orphans"
            ? t("workspace.fm_nav_orphans")
            : quickView === "trash"
              ? t("workspace.fm_nav_trash")
              : null;

  const selectedBytes = React.useMemo(
    () => selectedItems.reduce((sum, item) => sum + item.sizeBytes, 0),
    [selectedItems]
  );

  return (
    <div className="shrink-0 border-b border-border bg-card/30 px-4 py-3 space-y-2.5">
      {/* Row 1: Interactive Breadcrumbs + Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 min-w-0 flex-wrap text-xs">
          <button
            type="button"
            onClick={onSelectRoot}
            className={`font-medium cursor-pointer transition-colors ${
              quickView === "all" ? "text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t("workspace.fm_vault_root")}
          </button>

          {quickViewLabel && (
            <>
              <ChevronRight className="size-3.5 text-muted-foreground shrink-0" />
              <span className="font-medium text-foreground">{quickViewLabel}</span>
            </>
          )}

          {breadcrumbs.map((crumb, idx) => (
            <React.Fragment key={crumb.path}>
              <ChevronRight className="size-3.5 text-muted-foreground shrink-0" />
              {idx === breadcrumbs.length - 1 ? (
                <span className="font-medium text-foreground truncate">{crumb.label}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => onSelectFolder(crumb.path)}
                  className="text-muted-foreground hover:text-foreground cursor-pointer truncate"
                >
                  {crumb.label}
                </button>
              )}
            </React.Fragment>
          ))}

          <Badge variant="secondary" className="ml-1.5 text-[10px] font-mono">
            {visibleCount}
          </Badge>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {quickView === "trash" ? (
            <>
              {canDelete && onOpenRetentionPolicy && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onOpenRetentionPolicy}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5"
                >
                  <SlidersHorizontal className="size-3.5" />
                  {t("workspace.fm_trash_btn_retention")}
                </Button>
              )}
              {canDelete && visibleCount > 0 && onEmptyTrash && (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={onEmptyTrash}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5"
                >
                  <Trash2 className="size-3.5" />
                  {t("workspace.fm_trash_btn_empty")}
                </Button>
              )}
            </>
          ) : (
            <>
              {canUpload && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onOpenNewFolder}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5"
                >
                  <FolderPlus className="size-3.5" />
                  {t("workspace.fm_btn_new_folder")}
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
            </>
          )}
        </div>
      </div>

      {/* Row 2: Dense Toolbar (Search, Project, Type, Refresh, List/Grid Switcher) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[200px]">
          <div className="relative flex-1 max-w-xs min-w-[170px]">
            <Search className="size-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={t("workspace.fm_search_placeholder")}
              className="h-7 pl-8 text-xs"
            />
          </div>

          <Select value={projectFilter} onValueChange={onProjectFilterChange}>
            <SelectTrigger className="h-7 w-36 text-xs">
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

          <Select value={fileTypeFilter} onValueChange={(v) => onFileTypeFilterChange(v as FileTypeFilter)}>
            <SelectTrigger className="h-7 w-36 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">{t("workspace.fm_filter_type_all")}</SelectItem>
              <SelectItem value="pdf" className="text-xs">{t("workspace.fm_filter_type_pdf")}</SelectItem>
              <SelectItem value="image" className="text-xs">{t("workspace.fm_filter_type_image")}</SelectItem>
              <SelectItem value="gis" className="text-xs">{t("workspace.fm_filter_type_gis")}</SelectItem>
              <SelectItem value="sheet" className="text-xs">{t("workspace.fm_filter_type_sheet")}</SelectItem>
              <SelectItem value="archive" className="text-xs">{t("workspace.fm_filter_type_archive")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onRefresh}
            className="h-7 w-7 p-0"
            aria-label={t("common.refresh")}
          >
            <RefreshCw className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} />
          </Button>

          <div className="inline-flex items-center rounded-md border border-border bg-background p-0.5">
            <Button
              type="button"
              size="xs"
              variant={viewMode === "list" ? "secondary" : "ghost"}
              onClick={() => onViewModeChange("list")}
              className="h-6 px-2 gap-1 text-[11px]"
            >
              <List className="size-3" />
              {t("workspace.fm_view_list")}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={viewMode === "grid" ? "secondary" : "ghost"}
              onClick={() => onViewModeChange("grid")}
              className="h-6 px-2 gap-1 text-[11px]"
            >
              <LayoutGrid className="size-3" />
              {t("workspace.fm_view_grid")}
            </Button>
          </div>
        </div>
      </div>

      {/* Row 3: Compact Subfolder Strip (Right-click enabled!) */}
      {childFolders.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
          {childFolders.map((sub) => (
            <FolderContextMenu
              key={sub}
              folder={sub}
              canUpload={canUpload}
              canDelete={canDelete}
              onOpen={onSelectFolder}
              onNewSubfolder={onNewSubfolder}
              onUploadHere={onUploadHere}
              onRename={onRenameFolder}
              onDelete={onDeleteFolder}
            >
              <button
                type="button"
                onClick={() => onSelectFolder(sub)}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background hover:bg-accent/70 px-2.5 py-1 text-xs transition-colors cursor-pointer"
              >
                <Folder className="size-3.5 text-muted-foreground shrink-0" />
                <span className="font-medium text-foreground">{labelForPath(sub, projectNameById, t)}</span>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {folderCounts.get(sub) ?? 0}
                </span>
              </button>
            </FolderContextMenu>
          ))}
        </div>
      )}

      {/* Row 4: Floating Bulk Action Bar */}
      {selectedItems.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-1.5">
          <span className="text-xs font-medium text-foreground">
            {t("workspace.fm_selected_count", {
              count: selectedItems.length,
              size: formatBytes(selectedBytes),
            })}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onClearSelection}
              className="h-7 px-2.5 text-xs font-medium"
            >
              {t("workspace.fm_clear_selection")}
            </Button>
            {canUpload && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onBulkMove}
                className="h-7 px-2.5 text-xs font-medium gap-1.5"
              >
                <FolderInput className="size-3.5" />
                {t("workspace.fm_btn_move_selected", { count: selectedItems.length })}
              </Button>
            )}
            {canDelete && (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={onBulkDelete}
                className="h-7 px-2.5 text-xs font-medium gap-1.5"
              >
                <Trash2 className="size-3.5" />
                {t("workspace.fm_btn_bulk_delete", { count: selectedItems.length })}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
