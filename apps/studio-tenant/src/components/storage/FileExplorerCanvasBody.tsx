import * as React from "react";
import { FolderOpen } from "lucide-react";
import { DataTable } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { StorageVaultSummaryResponse, TrashItemDto, VaultFileItemResponse } from "./file-manager-types";
import type { useTenantFileManager } from "./useTenantFileManager";
import type { buildFileManagerColumns } from "./file-manager-columns";
import type { VaultQuickView } from "./VaultFolderSidebar";
import type { ExplorerViewMode } from "./FileExplorerHeader";
import { FileGridView } from "./FileGridView";
import { FileContextMenu } from "./FileManagerContextMenus";
import { AllFoldersExplorerView } from "./AllFoldersExplorerView";
import { VaultTrashView } from "./VaultTrashView";

export function computeFolderCounts(summary?: StorageVaultSummaryResponse): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of summary?.folderBreakdown ?? []) {
    const f = item.folder || "";
    map.set(f, (map.get(f) ?? 0) + item.fileCount);
    const parts = f.split("/");
    for (let i = 1; i < parts.length; i++) {
      const parent = parts.slice(0, i).join("/");
      map.set(parent, (map.get(parent) ?? 0) + item.fileCount);
    }
  }
  return map;
}

export function computeChildFolders(
  quickView: VaultQuickView,
  activeFolder: string,
  folders: string[]
): string[] {
  if (quickView === "folder" && activeFolder) {
    const prefix = `${activeFolder}/`;
    const children = new Set<string>();
    for (const f of folders) {
      if (!f.startsWith(prefix)) continue;
      const firstSeg = f.slice(prefix.length).split("/")[0];
      if (firstSeg) children.add(`${activeFolder}/${firstSeg}`);
    }
    return Array.from(children).sort();
  }
  if (quickView === "all") {
    return [
      "documents/legal",
      "documents/technical",
      "documents/compliance",
      "documents/billing",
      "cad-annotations",
    ];
  }
  return [];
}

export function FileExplorerCanvasBody({
  quickView,
  viewMode,
  folders,
  summary,
  projects,
  searchQuery,
  visibleObjects,
  isLoadingObjects,
  columns,
  selectedKeys,
  inspectedKey,
  canUpload,
  canDelete,
  emptyUploadAction,
  onSelectFolder,
  onNewSubfolder,
  onUploadHere,
  onRenameFolder,
  onDeleteFolder,
  onToggleSelect,
  onInspect,
  onPreview,
  onDownload,
  onEdit,
  onMove,
  onDelete,
  trashItems,
  isLoadingTrash,
  isRestoringTrash,
  onRestoreTrashItem,
  onRestoreTrashBatch,
  onPurgeTrashItem,
}: {
  quickView: VaultQuickView;
  viewMode: ExplorerViewMode;
  folders: string[];
  summary: ReturnType<typeof useTenantFileManager>["summary"];
  projects: ReturnType<typeof useTenantFileManager>["projects"];
  searchQuery: string;
  visibleObjects: VaultFileItemResponse[];
  isLoadingObjects: boolean;
  columns: ReturnType<typeof buildFileManagerColumns>;
  selectedKeys: Set<string>;
  inspectedKey: string | null;
  canUpload: boolean;
  canDelete: boolean;
  emptyUploadAction: React.ReactNode;
  onSelectFolder: (folder: string) => void;
  onNewSubfolder: (parentFolder: string) => void;
  onUploadHere: (folder: string) => void;
  onRenameFolder: (folder: string) => void;
  onDeleteFolder: (folder: string) => void;
  onToggleSelect: (key: string, checked: boolean) => void;
  onInspect: (item: VaultFileItemResponse) => void;
  onPreview: (item: VaultFileItemResponse) => void;
  onDownload: (item: VaultFileItemResponse) => void;
  onEdit: (item: VaultFileItemResponse) => void;
  onMove: (item: VaultFileItemResponse) => void;
  onDelete: (item: VaultFileItemResponse) => void;
  trashItems: TrashItemDto[];
  isLoadingTrash: boolean;
  isRestoringTrash: boolean;
  onRestoreTrashItem: (id: string) => void;
  onRestoreTrashBatch: (batchId: string) => void;
  onPurgeTrashItem: (item: TrashItemDto) => void;
}) {
  const { t } = useTranslation();

  if (quickView === "trash") {
    return (
      <VaultTrashView
        items={trashItems}
        isLoading={isLoadingTrash}
        canDelete={canDelete}
        isRestoring={isRestoringTrash}
        onRestoreItem={onRestoreTrashItem}
        onRestoreBatch={onRestoreTrashBatch}
        onPurgeItem={onPurgeTrashItem}
      />
    );
  }

  if (quickView === "folders") {
    return (
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <AllFoldersExplorerView
          viewMode={viewMode}
          folders={folders}
          summary={summary}
          projects={projects}
          searchQuery={searchQuery}
          canUpload={canUpload}
          canDelete={canDelete}
          onOpenFolder={onSelectFolder}
          onNewSubfolder={onNewSubfolder}
          onUploadHere={onUploadHere}
          onRenameFolder={onRenameFolder}
          onDeleteFolder={onDeleteFolder}
        />
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {viewMode === "list" ? (
        <DataTable
          columns={columns}
          data={visibleObjects}
          isLoading={isLoadingObjects}
          density="compact"
          onRowClick={onInspect}
          renderRow={(item, rowEl) => (
            <FileContextMenu
              key={item.key}
              item={item}
              canUpload={canUpload}
              canDelete={canDelete}
              onInspect={onInspect}
              onPreview={onPreview}
              onDownload={onDownload}
              onEdit={onEdit}
              onMove={onMove}
              onDelete={onDelete}
            >
              {rowEl}
            </FileContextMenu>
          )}
          emptyState={{
            icon: <FolderOpen className="size-5 text-muted-foreground/60" />,
            title: t("workspace.fm_empty_title"),
            description: t("workspace.fm_empty_desc"),
            action: emptyUploadAction,
          }}
          containerClassName="h-full flex-1 border-0 rounded-none shadow-none bg-transparent"
        />
      ) : visibleObjects.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-10 text-center gap-3">
          <FolderOpen className="size-8 text-muted-foreground/50" />
          <div className="space-y-1 max-w-sm">
            <div className="text-sm font-medium text-foreground">{t("workspace.fm_empty_title")}</div>
            <p className="text-xs text-muted-foreground">{t("workspace.fm_empty_desc")}</p>
          </div>
          {emptyUploadAction}
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto">
          <FileGridView
            items={visibleObjects}
            selectedKeys={selectedKeys}
            inspectedKey={inspectedKey}
            canUpload={canUpload}
            canDelete={canDelete}
            onToggleSelect={onToggleSelect}
            onInspect={onInspect}
            onPreview={onPreview}
            onDownload={onDownload}
            onEdit={onEdit}
            onMove={onMove}
            onDelete={onDelete}
          />
        </div>
      )}
    </div>
  );
}
