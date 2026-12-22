import * as React from "react";
import { FolderOpen, Upload } from "lucide-react";
import { Button, DataTable } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { usePermissions } from "../../hooks/use-permissions";
import type { VaultFileItemResponse } from "../../components/storage/file-manager-types";
import { useTenantFileManager } from "../../components/storage/useTenantFileManager";
import { buildFileManagerColumns } from "../../components/storage/file-manager-columns";
import {
  FileDeleteConfirmDialog,
  FileEditMetadataModal,
  FilePreviewModal,
  FileUploadModal,
} from "../../components/storage/FileManagerModals";
import {
  CreateFolderModal,
  MoveFileModal,
} from "../../components/storage/FileManagerActionModals";
import {
  VaultFolderSidebar,
  type VaultQuickView,
} from "../../components/storage/VaultFolderSidebar";
import {
  FileExplorerHeader,
  type ExplorerViewMode,
  type FileTypeFilter,
} from "../../components/storage/FileExplorerHeader";
import { FileGridView } from "../../components/storage/FileGridView";
import { FileInspectorDrawer } from "../../components/storage/FileInspectorDrawer";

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
  const [dragActive, setDragActive] = React.useState(false);
  const [droppedFile, setDroppedFile] = React.useState<File | null>(null);

  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [newFolderOpen, setNewFolderOpen] = React.useState(false);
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

  const folderCounts = React.useMemo(() => {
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
  }, [summary]);

  const childFolders = React.useMemo(() => {
    if (quickView === "folder" && activeFolder) {
      const prefix = `${activeFolder}/`;
      const children = new Set<string>();
      for (const f of folders) {
        if (!f.startsWith(prefix)) continue;
        const remainder = f.slice(prefix.length);
        const firstSeg = remainder.split("/")[0];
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
  }, [activeFolder, folders, quickView]);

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

  const handleSelectQuickView = React.useCallback((view: Exclude<VaultQuickView, "folder">) => {
    setQuickView(view);
    setActiveFolder("");
    setSelectedKeys(new Set());
  }, []);

  const handleSelectFolder = React.useCallback((folder: string) => {
    setQuickView("folder");
    setActiveFolder(folder);
    setSelectedKeys(new Set());
  }, []);

  const handleOpenUpload = React.useCallback(() => {
    setDroppedFile(null);
    setUploadOpen(true);
  }, []);

  const handleCanvasDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    if (!canUpload) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setDroppedFile(file);
      setUploadOpen(true);
    }
  };

  const emptyUploadAction = canUpload ? (
    <Button type="button" size="sm" onClick={handleOpenUpload} className="gap-1.5">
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
          onSelectQuickView={handleSelectQuickView}
          onSelectFolder={handleSelectFolder}
        />

        <section
          className="relative flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-background"
          onDragOver={(e) => {
            if (!canUpload) return;
            e.preventDefault();
            if (!dragActive) setDragActive(true);
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setDragActive(false);
          }}
          onDrop={handleCanvasDrop}
        >
          {dragActive && canUpload && (
            <div className="absolute inset-3 z-30 rounded-lg border-2 border-dashed border-primary bg-background/90 backdrop-blur-xs flex flex-col items-center justify-center gap-2 pointer-events-none text-center p-6">
              <Upload className="size-8 text-primary" />
              <div className="text-sm font-semibold text-foreground">
                {t("workspace.fm_drop_overlay_title", { folder: targetUploadFolder })}
              </div>
              <div className="text-xs text-muted-foreground">{t("workspace.fm_drop_overlay_hint")}</div>
            </div>
          )}

          <FileExplorerHeader
            quickView={quickView}
            activeFolder={activeFolder}
            visibleCount={visibleObjects.length}
            orphanCount={orphanItems.length}
            canUpload={canUpload}
            canDelete={canDelete}
            searchQuery={searchQuery}
            projectFilter={projectFilter}
            fileTypeFilter={fileTypeFilter}
            viewMode={viewMode}
            isFetching={isFetchingObjects}
            projects={projects}
            childFolders={childFolders}
            folderCounts={folderCounts}
            selectedItems={selectedItems}
            onSelectRoot={() => handleSelectQuickView("all")}
            onSelectFolder={handleSelectFolder}
            onSearchChange={setSearchQuery}
            onProjectFilterChange={setProjectFilter}
            onFileTypeFilterChange={setFileTypeFilter}
            onViewModeChange={setViewMode}
            onRefresh={refetchAll}
            onOpenNewFolder={() => setNewFolderOpen(true)}
            onCleanOrphans={() => setDeleteBulkTargets(orphanItems)}
            onOpenUpload={handleOpenUpload}
            onClearSelection={() => setSelectedKeys(new Set())}
            onBulkMove={() => setMoveKeys(selectedItems.map((i) => i.key))}
            onBulkDelete={() => setDeleteBulkTargets(selectedItems)}
          />

          <div className="flex-1 min-h-0 overflow-y-auto">
            {viewMode === "list" ? (
              <DataTable
                columns={columns}
                data={visibleObjects}
                isLoading={isLoadingObjects}
                density="compact"
                emptyState={{
                  icon: <FolderOpen className="size-5 text-muted-foreground/60" />,
                  title: t("workspace.fm_empty_title"),
                  description: t("workspace.fm_empty_desc"),
                  action: emptyUploadAction,
                }}
                containerClassName="border-0 rounded-none shadow-none bg-transparent"
              />
            ) : visibleObjects.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-10 text-center gap-3">
                <FolderOpen className="size-8 text-muted-foreground/50" />
                <div className="space-y-1 max-w-sm">
                  <div className="text-sm font-medium text-foreground">{t("workspace.fm_empty_title")}</div>
                  <p className="text-xs text-muted-foreground">{t("workspace.fm_empty_desc")}</p>
                </div>
                {emptyUploadAction}
              </div>
            ) : (
              <FileGridView
                items={visibleObjects}
                selectedKeys={selectedKeys}
                inspectedKey={inspectedKey}
                canSelect={canUpload || canDelete}
                onToggleSelect={toggleSelectKey}
                onInspect={(item) => setInspectedKey(item.key)}
              />
            )}
          </div>
        </section>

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

      <FileManagerDialogs
        projects={projects}
        folders={folders}
        targetUploadFolder={targetUploadFolder}
        defaultParentFolder={quickView === "folder" && activeFolder ? activeFolder : "documents/legal"}
        uploadOpen={uploadOpen}
        droppedFile={droppedFile}
        newFolderOpen={newFolderOpen}
        moveKeys={moveKeys}
        editTarget={editTarget}
        previewTarget={previewTarget}
        deleteSingleTarget={deleteSingleTarget}
        deleteBulkTargets={deleteBulkTargets}
        uploadMutation={uploadMutation}
        createFolderMutation={createFolderMutation}
        moveObjectsMutation={moveObjectsMutation}
        updateMetadataMutation={updateMetadataMutation}
        deleteSingleMutation={deleteSingleMutation}
        bulkDeleteMutation={bulkDeleteMutation}
        downloadFile={downloadFile}
        onUploadOpenChange={(o) => {
          setUploadOpen(o);
          if (!o) setDroppedFile(null);
        }}
        onUploadSuccess={(key) => {
          setUploadOpen(false);
          setDroppedFile(null);
          if (key) setInspectedKey(key);
        }}
        onNewFolderOpenChange={setNewFolderOpen}
        onFolderCreated={(folder) => {
          setNewFolderOpen(false);
          if (folder) handleSelectFolder(folder);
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

type FileManagerHook = ReturnType<typeof useTenantFileManager>;

function FileManagerDialogs({
  projects,
  folders,
  targetUploadFolder,
  defaultParentFolder,
  uploadOpen,
  droppedFile,
  newFolderOpen,
  moveKeys,
  editTarget,
  previewTarget,
  deleteSingleTarget,
  deleteBulkTargets,
  uploadMutation,
  createFolderMutation,
  moveObjectsMutation,
  updateMetadataMutation,
  deleteSingleMutation,
  bulkDeleteMutation,
  downloadFile,
  onUploadOpenChange,
  onUploadSuccess,
  onNewFolderOpenChange,
  onFolderCreated,
  onMoveClose,
  onMoveSuccess,
  onEditClose,
  onPreviewClose,
  onDeleteClose,
  onDeleteSingleSuccess,
  onDeleteBulkSuccess,
}: {
  projects: FileManagerHook["projects"];
  folders: string[];
  targetUploadFolder: string;
  defaultParentFolder: string;
  uploadOpen: boolean;
  droppedFile: File | null;
  newFolderOpen: boolean;
  moveKeys: string[];
  editTarget: VaultFileItemResponse | null;
  previewTarget: VaultFileItemResponse | null;
  deleteSingleTarget: VaultFileItemResponse | null;
  deleteBulkTargets: VaultFileItemResponse[];
  uploadMutation: FileManagerHook["uploadMutation"];
  createFolderMutation: FileManagerHook["createFolderMutation"];
  moveObjectsMutation: FileManagerHook["moveObjectsMutation"];
  updateMetadataMutation: FileManagerHook["updateMetadataMutation"];
  deleteSingleMutation: FileManagerHook["deleteSingleMutation"];
  bulkDeleteMutation: FileManagerHook["bulkDeleteMutation"];
  downloadFile: FileManagerHook["downloadFile"];
  onUploadOpenChange: (open: boolean) => void;
  onUploadSuccess: (key?: string) => void;
  onNewFolderOpenChange: (open: boolean) => void;
  onFolderCreated: (folder?: string) => void;
  onMoveClose: () => void;
  onMoveSuccess: () => void;
  onEditClose: () => void;
  onPreviewClose: () => void;
  onDeleteClose: () => void;
  onDeleteSingleSuccess: (key: string) => void;
  onDeleteBulkSuccess: (keys: string[]) => void;
}) {
  return (
    <>
      <FileUploadModal
        open={uploadOpen}
        onOpenChange={onUploadOpenChange}
        projects={projects}
        availableFolders={folders}
        defaultFolder={targetUploadFolder}
        initialFile={droppedFile}
        isUploading={uploadMutation.isPending}
        onSubmit={(payload) =>
          uploadMutation.mutate(payload, {
            onSuccess: (created) => onUploadSuccess(created?.key),
          })
        }
      />

      <CreateFolderModal
        open={newFolderOpen}
        defaultParent={defaultParentFolder}
        folders={folders}
        isCreating={createFolderMutation.isPending}
        onOpenChange={onNewFolderOpenChange}
        onSubmit={(payload) =>
          createFolderMutation.mutate(payload, {
            onSuccess: (res) => onFolderCreated(res?.folder),
          })
        }
      />

      <MoveFileModal
        keys={moveKeys}
        folders={folders}
        isMoving={moveObjectsMutation.isPending}
        onClose={onMoveClose}
        onConfirm={(targetFolder) =>
          moveObjectsMutation.mutate(
            { keys: moveKeys, targetFolder },
            { onSuccess: onMoveSuccess }
          )
        }
      />

      <FileEditMetadataModal
        file={editTarget}
        projects={projects}
        isSaving={updateMetadataMutation.isPending}
        onClose={onEditClose}
        onSave={(payload) =>
          updateMetadataMutation.mutate(payload, { onSuccess: onEditClose })
        }
      />

      <FilePreviewModal
        file={previewTarget}
        onClose={onPreviewClose}
        onDownload={(item) => void downloadFile(item)}
      />

      <FileDeleteConfirmDialog
        singleTarget={deleteSingleTarget}
        bulkTargets={deleteBulkTargets}
        isDeleting={deleteSingleMutation.isPending || bulkDeleteMutation.isPending}
        onClose={onDeleteClose}
        onConfirmSingle={(key, force) =>
          deleteSingleMutation.mutate(
            { key, force },
            { onSuccess: () => onDeleteSingleSuccess(key) }
          )
        }
        onConfirmBulk={(keys, force) =>
          bulkDeleteMutation.mutate(
            { keys, force },
            { onSuccess: () => onDeleteBulkSuccess(keys) }
          )
        }
      />
    </>
  );
}
