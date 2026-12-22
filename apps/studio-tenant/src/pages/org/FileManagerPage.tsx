import * as React from "react";
import { Upload } from "lucide-react";
import { Button } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { usePermissions } from "../../hooks/use-permissions";
import type { VaultFileItemResponse } from "../../components/storage/file-manager-types";
import { useTenantFileManager } from "../../components/storage/useTenantFileManager";
import { buildFileManagerColumns } from "../../components/storage/file-manager-columns";
import { FileManagerDialogs } from "../../components/storage/FileManagerDialogs";
import {
  VaultFolderSidebar,
  type VaultQuickView,
} from "../../components/storage/VaultFolderSidebar";
import {
  FileExplorerHeader,
  type ExplorerViewMode,
  type FileTypeFilter,
} from "../../components/storage/FileExplorerHeader";
import { FileInspectorDrawer } from "../../components/storage/FileInspectorDrawer";
import { useCanvasFileDrop } from "../../components/storage/useCanvasFileDrop";
import {
  computeChildFolders,
  computeFolderCounts,
  FileExplorerCanvasBody,
} from "../../components/storage/FileExplorerCanvasBody";

const CATEGORY_TO_FOLDER: Record<string, string> = {
  LEGAL: "documents/legal",
  TECHNICAL: "documents/technical",
  COMPLIANCE: "documents/compliance",
  BILLING: "documents/billing",
  SURVEY_PHOTOS: "cad-annotations",
  NETWORK_ASSETS: "network/assets",
  TASKS: "tasks/attachments",
  EXPORTS: "exports",
  BRANDING: "branding",
};

function matchesFileType(item: VaultFileItemResponse, filter: FileTypeFilter): boolean {
  if (filter === "all") return true;
  const ct = (item.contentType || "").toLowerCase();
  const name = (item.fileName || "").toLowerCase();
  if (filter === "pdf") return ct.includes("pdf") || name.endsWith(".pdf");
  if (filter === "image") return ct.startsWith("image/");
  if (filter === "gis") {
    return (
      name.endsWith(".kml") ||
      name.endsWith(".kmz") ||
      name.endsWith(".geojson") ||
      name.endsWith(".gpkg") ||
      name.endsWith(".json")
    );
  }
  if (filter === "sheet") {
    return name.endsWith(".csv") || name.endsWith(".xls") || name.endsWith(".xlsx");
  }
  if (filter === "archive") return name.endsWith(".zip") || ct.includes("zip");
  return true;
}

function resolveInitialNavigation(): { quickView: VaultQuickView; folder: string } {
  if (typeof window === "undefined") return { quickView: "all", folder: "" };
  const sp = new URLSearchParams(window.location.search);
  if (sp.get("orphanOnly") === "true") return { quickView: "orphans", folder: "" };
  const folderParam = sp.get("folder");
  if (folderParam) return { quickView: "folder", folder: folderParam };
  const categoryParam = sp.get("category");
  if (categoryParam && CATEGORY_TO_FOLDER[categoryParam]) {
    return { quickView: "folder", folder: CATEGORY_TO_FOLDER[categoryParam] };
  }
  return { quickView: "all", folder: "" };
}

export function FileManagerPage() {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const canUpload = canAccess("storage.files.upload");
  const canDelete = canAccess("storage.files.delete");

  const initialNav = React.useMemo(() => resolveInitialNavigation(), []);
  const [quickView, setQuickView] = React.useState<VaultQuickView>(initialNav.quickView);
  const [activeFolder, setActiveFolder] = React.useState<string>(initialNav.folder);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [projectFilter, setProjectFilter] = React.useState("all");
  const [fileTypeFilter, setFileTypeFilter] = React.useState<FileTypeFilter>("all");
  const [viewMode, setViewMode] = React.useState<ExplorerViewMode>("list");

  const [selectedKeys, setSelectedKeys] = React.useState<Set<string>>(new Set());
  const [inspectedKey, setInspectedKey] = React.useState<string | null>(null);
  const [droppedFile, setDroppedFile] = React.useState<File | null>(null);

  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [uploadFolderOverride, setUploadFolderOverride] = React.useState<string | null>(null);
  const [newFolderOpen, setNewFolderOpen] = React.useState(false);
  const [newFolderParentOverride, setNewFolderParentOverride] = React.useState<string | null>(null);
  const [renameFolderTarget, setRenameFolderTarget] = React.useState<string | null>(null);
  const [deleteFolderTarget, setDeleteFolderTarget] = React.useState<string | null>(null);
  const [moveKeys, setMoveKeys] = React.useState<string[]>([]);
  const [previewTarget, setPreviewTarget] = React.useState<VaultFileItemResponse | null>(null);
  const [editTarget, setEditTarget] = React.useState<VaultFileItemResponse | null>(null);
  const [deleteSingleTarget, setDeleteSingleTarget] = React.useState<VaultFileItemResponse | null>(null);
  const [deleteBulkTargets, setDeleteBulkTargets] = React.useState<VaultFileItemResponse[]>([]);

  const {
    summary,
    folders,
    objects,
    isLoadingObjects,
    isFetchingObjects,
    projects,
    refetchAll,
    uploadMutation,
    updateMetadataMutation,
    deleteSingleMutation,
    bulkDeleteMutation,
    createFolderMutation,
    renameFolderMutation,
    deleteFolderMutation,
    moveObjectsMutation,
    downloadFile,
  } = useTenantFileManager({
    folder: quickView === "folder" ? activeFolder : "all",
    category: "all",
    projectId: projectFilter,
    search: searchQuery,
    orphanOnly: quickView === "orphans",
  });

  const visibleObjects = React.useMemo(() => {
    let list = objects.filter((item) => matchesFileType(item, fileTypeFilter));
    if (quickView === "in_use") {
      list = list.filter((item) => item.inUse);
    } else if (quickView === "recent") {
      list = [...list].sort((a, b) =>
        (b.lastModified || "").localeCompare(a.lastModified || "")
      );
    }
    return list;
  }, [fileTypeFilter, objects, quickView]);

  const inspectedFile = React.useMemo(
    () => (inspectedKey ? visibleObjects.find((o) => o.key === inspectedKey) ?? null : null),
    [inspectedKey, visibleObjects]
  );

  React.useEffect(() => {
    const valid = new Set(visibleObjects.map((o) => o.key));
    setSelectedKeys((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      prev.forEach((k) => {
        if (valid.has(k)) next.add(k);
      });
      return next.size === prev.size ? prev : next;
    });
  }, [visibleObjects]);

  const folderCounts = React.useMemo(() => computeFolderCounts(summary), [summary]);
  const childFolders = React.useMemo(
    () => computeChildFolders(quickView, activeFolder, folders),
    [activeFolder, folders, quickView]
  );

  const toggleSelectKey = React.useCallback((key: string, checked: boolean) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  const allVisibleSelected =
    visibleObjects.length > 0 && visibleObjects.every((o) => selectedKeys.has(o.key));

  const toggleSelectAll = React.useCallback(
    (checked: boolean) => {
      setSelectedKeys(checked ? new Set(visibleObjects.map((o) => o.key)) : new Set());
    },
    [visibleObjects]
  );

  const selectedItems = React.useMemo(
    () => visibleObjects.filter((o) => selectedKeys.has(o.key)),
    [selectedKeys, visibleObjects]
  );
  const orphanItems = React.useMemo(
    () => visibleObjects.filter((o) => o.orphan),
    [visibleObjects]
  );

  const columns = React.useMemo(
    () =>
      buildFileManagerColumns({
        t,
        canUpload,
        canDelete,
        allVisibleSelected,
        selectedKeys,
        inspectedKey,
        onToggleSelectAll: toggleSelectAll,
        onToggleSelectKey: toggleSelectKey,
        onInspect: (item) => setInspectedKey(item.key),
        onPreview: setPreviewTarget,
        onDownload: (item) => void downloadFile(item),
        onMove: (item) => setMoveKeys([item.key]),
        onEdit: setEditTarget,
        onDelete: setDeleteSingleTarget,
      }),
    [
      allVisibleSelected,
      canDelete,
      canUpload,
      downloadFile,
      inspectedKey,
      selectedKeys,
      t,
      toggleSelectAll,
      toggleSelectKey,
    ]
  );

  const targetUploadFolder =
    quickView === "folder" && activeFolder ? activeFolder : "documents/technical";

  const { dragActive, clearDragOverlay, dragHandlers } = useCanvasFileDrop({
    enabled: canUpload,
    onFileDropped: (file) => {
      setDroppedFile(file);
      setUploadOpen(true);
    },
  });

  const handleSelectQuickView = React.useCallback(
    (view: Exclude<VaultQuickView, "folder">) => {
      clearDragOverlay();
      setQuickView(view);
      setActiveFolder("");
      setSelectedKeys(new Set());
    },
    [clearDragOverlay]
  );

  const handleSelectFolder = React.useCallback(
    (folder: string) => {
      clearDragOverlay();
      setQuickView("folder");
      setActiveFolder(folder);
      setSelectedKeys(new Set());
    },
    [clearDragOverlay]
  );

  const handleOpenUpload = React.useCallback(
    (folderOverride?: string) => {
      clearDragOverlay();
      setDroppedFile(null);
      setUploadFolderOverride(folderOverride || null);
      setUploadOpen(true);
    },
    [clearDragOverlay]
  );

  const handleOpenNewSubfolder = React.useCallback(
    (parentOverride?: string) => {
      clearDragOverlay();
      setNewFolderParentOverride(parentOverride || null);
      setNewFolderOpen(true);
    },
    [clearDragOverlay]
  );

  const emptyUploadAction = canUpload ? (
    <Button type="button" size="sm" onClick={() => handleOpenUpload()} className="gap-1.5">
      <Upload className="size-3.5" />
      {t("workspace.fm_btn_upload")}
    </Button>
  ) : undefined;

  return (
    <>
      <div className="flex flex-col lg:flex-row flex-1 min-h-0 h-full bg-background overflow-hidden">
        <VaultFolderSidebar
          summary={summary}
          folders={folders}
          projects={projects}
          quickView={quickView}
          activeFolder={activeFolder}
          canUpload={canUpload}
          canDelete={canDelete}
          onSelectQuickView={handleSelectQuickView}
          onSelectFolder={handleSelectFolder}
          onNewSubfolder={handleOpenNewSubfolder}
          onUploadHere={handleOpenUpload}
          onRenameFolder={setRenameFolderTarget}
          onDeleteFolder={setDeleteFolderTarget}
        />

        <section
          className="relative flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-background"
          {...dragHandlers}
        >
          {dragActive && canUpload && (
            <div
              onClick={clearDragOverlay}
              className="absolute inset-3 z-30 rounded-lg border-2 border-dashed border-primary bg-background/90 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-center p-6 cursor-pointer"
            >
              <Upload className="size-8 text-primary pointer-events-none" />
              <div className="text-sm font-semibold text-foreground pointer-events-none">
                {t("workspace.fm_drop_overlay_title", { folder: targetUploadFolder })}
              </div>
              <div className="text-xs text-muted-foreground pointer-events-none">
                {t("workspace.fm_drop_overlay_hint")}
              </div>
            </div>
          )}

          <FileExplorerHeader
            quickView={quickView}
            activeFolder={activeFolder}
            visibleCount={quickView === "folders" ? folders.length : visibleObjects.length}
            orphanCount={orphanItems.length}
            canUpload={canUpload}
            canDelete={canDelete}
            searchQuery={searchQuery}
            projectFilter={projectFilter}
            fileTypeFilter={fileTypeFilter}
            viewMode={viewMode}
            isFetching={isFetchingObjects}
            projects={projects}
            childFolders={quickView === "folders" ? [] : childFolders}
            folderCounts={folderCounts}
            selectedItems={selectedItems}
            onSelectRoot={() => handleSelectQuickView("all")}
            onSelectFolder={handleSelectFolder}
            onSearchChange={setSearchQuery}
            onProjectFilterChange={setProjectFilter}
            onFileTypeFilterChange={setFileTypeFilter}
            onViewModeChange={setViewMode}
            onRefresh={refetchAll}
            onOpenNewFolder={() => handleOpenNewSubfolder()}
            onCleanOrphans={() => setDeleteBulkTargets(orphanItems)}
            onOpenUpload={() => handleOpenUpload()}
            onClearSelection={() => setSelectedKeys(new Set())}
            onBulkMove={() => setMoveKeys(selectedItems.map((i) => i.key))}
            onBulkDelete={() => setDeleteBulkTargets(selectedItems)}
            onNewSubfolder={handleOpenNewSubfolder}
            onUploadHere={handleOpenUpload}
            onRenameFolder={setRenameFolderTarget}
            onDeleteFolder={setDeleteFolderTarget}
          />

          <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
            <FileExplorerCanvasBody
              quickView={quickView}
              viewMode={viewMode}
              folders={folders}
              summary={summary}
              projects={projects}
              searchQuery={searchQuery}
              visibleObjects={visibleObjects}
              isLoadingObjects={isLoadingObjects}
              columns={columns}
              selectedKeys={selectedKeys}
              inspectedKey={inspectedKey}
              canUpload={canUpload}
              canDelete={canDelete}
              emptyUploadAction={emptyUploadAction}
              onSelectFolder={handleSelectFolder}
              onNewSubfolder={handleOpenNewSubfolder}
              onUploadHere={handleOpenUpload}
              onRenameFolder={setRenameFolderTarget}
              onDeleteFolder={setDeleteFolderTarget}
              onToggleSelect={toggleSelectKey}
              onInspect={(item) => setInspectedKey(item.key)}
              onPreview={setPreviewTarget}
              onDownload={(item) => void downloadFile(item)}
              onEdit={setEditTarget}
              onMove={(item) => setMoveKeys([item.key])}
              onDelete={setDeleteSingleTarget}
            />

            <FileInspectorDrawer
              file={inspectedFile}
              canUpload={canUpload}
              canDelete={canDelete}
              onClose={() => setInspectedKey(null)}
              onExpandPreview={setPreviewTarget}
              onDownload={(item) => void downloadFile(item)}
              onMove={(item) => setMoveKeys([item.key])}
              onEdit={setEditTarget}
              onDelete={setDeleteSingleTarget}
            />
          </div>
        </section>
      </div>

      <FileManagerDialogs
        projects={projects}
        folders={folders}
        targetUploadFolder={uploadFolderOverride || targetUploadFolder}
        defaultParentFolder={newFolderParentOverride || (quickView === "folder" && activeFolder ? activeFolder : "documents/legal")}
        uploadOpen={uploadOpen}
        droppedFile={droppedFile}
        newFolderOpen={newFolderOpen}
        renameFolderTarget={renameFolderTarget}
        deleteFolderTarget={deleteFolderTarget}
        moveKeys={moveKeys}
        editTarget={editTarget}
        previewTarget={previewTarget}
        deleteSingleTarget={deleteSingleTarget}
        deleteBulkTargets={deleteBulkTargets}
        uploadMutation={uploadMutation}
        createFolderMutation={createFolderMutation}
        renameFolderMutation={renameFolderMutation}
        deleteFolderMutation={deleteFolderMutation}
        moveObjectsMutation={moveObjectsMutation}
        updateMetadataMutation={updateMetadataMutation}
        deleteSingleMutation={deleteSingleMutation}
        bulkDeleteMutation={bulkDeleteMutation}
        downloadFile={downloadFile}
        onUploadOpenChange={(o) => {
          setUploadOpen(o);
          if (!o) {
            setDroppedFile(null);
            setUploadFolderOverride(null);
          }
        }}
        onUploadSuccess={(key) => {
          setUploadOpen(false);
          setDroppedFile(null);
          setUploadFolderOverride(null);
          if (key) setInspectedKey(key);
        }}
        onNewFolderOpenChange={(o) => {
          setNewFolderOpen(o);
          if (!o) setNewFolderParentOverride(null);
        }}
        onFolderCreated={(folder) => {
          setNewFolderOpen(false);
          setNewFolderParentOverride(null);
          if (folder) handleSelectFolder(folder);
        }}
        onRenameFolderClose={() => setRenameFolderTarget(null)}
        onFolderRenamed={(oldFolder, newFolder) => {
          setRenameFolderTarget(null);
          if (quickView === "folder" && activeFolder === oldFolder && newFolder) {
            setActiveFolder(newFolder);
          }
        }}
        onDeleteFolderClose={() => setDeleteFolderTarget(null)}
        onFolderDeleted={(deletedFolder) => {
          setDeleteFolderTarget(null);
          if (quickView === "folder" && (activeFolder === deletedFolder || activeFolder.startsWith(`${deletedFolder}/`))) {
            handleSelectQuickView("all");
          }
        }}
        onMoveClose={() => setMoveKeys([])}
        onMoveSuccess={() => {
          setMoveKeys([]);
          setSelectedKeys(new Set());
          setInspectedKey(null);
        }}
        onEditClose={() => setEditTarget(null)}
        onPreviewClose={() => setPreviewTarget(null)}
        onDeleteClose={() => {
          setDeleteSingleTarget(null);
          setDeleteBulkTargets([]);
        }}
        onDeleteSingleSuccess={(key) => {
          setDeleteSingleTarget(null);
          if (inspectedKey === key) setInspectedKey(null);
          setSelectedKeys((prev) => {
            const next = new Set(prev);
            next.delete(key);
            return next;
          });
        }}
        onDeleteBulkSuccess={(keys) => {
          setDeleteBulkTargets([]);
          setSelectedKeys(new Set());
          if (inspectedKey && keys.includes(inspectedKey)) setInspectedKey(null);
        }}
      />
    </>
  );
}
