import * as React from "react";
import { Folder, FolderPlus, Pencil, Trash2 } from "lucide-react";
import {
  ActionTooltip,
  Badge,
  Button,
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import { useTranslation, type TranslationKey } from "@k2net/i18n";
import {
  formatBytes,
  type ProjectOption,
  type StorageVaultSummaryResponse,
} from "./file-manager-types";
import type { ExplorerViewMode } from "./FileExplorerHeader";
import {
  FolderContextMenu,
  isProtectedSystemFolder,
} from "./FileManagerContextMenus";

const FOLDER_LABELS: Record<string, TranslationKey> = {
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

interface FolderEntry {
  path: string;
  label: string;
  isSystem: boolean;
  files: number;
  bytes: number;
}

export function AllFoldersExplorerView({
  viewMode,
  folders,
  summary,
  projects,
  searchQuery,
  canUpload,
  canDelete,
  onOpenFolder,
  onNewSubfolder,
  onUploadHere,
  onRenameFolder,
  onDeleteFolder,
}: {
  viewMode: ExplorerViewMode;
  folders: string[];
  summary?: StorageVaultSummaryResponse;
  projects: ProjectOption[];
  searchQuery: string;
  canUpload: boolean;
  canDelete: boolean;
  onOpenFolder: (folder: string) => void;
  onNewSubfolder: (parentFolder: string) => void;
  onUploadHere: (folder: string) => void;
  onRenameFolder: (folder: string) => void;
  onDeleteFolder: (folder: string) => void;
}) {
  const { t } = useTranslation();

  const projectNameById = React.useMemo(() => {
    const m = new Map<string, string>();
    for (const p of projects) {
      if (p.id && p.name) m.set(p.id.toLowerCase(), p.name);
    }
    return m;
  }, [projects]);

  const statsByFolder = React.useMemo(() => {
    const map = new Map<string, { files: number; bytes: number }>();
    for (const item of summary?.folderBreakdown ?? []) {
      const f = item.folder || "";
      const add = (path: string) => {
        const cur = map.get(path) ?? { files: 0, bytes: 0 };
        map.set(path, { files: cur.files + item.fileCount, bytes: cur.bytes + item.totalBytes });
      };
      add(f);
      const parts = f.split("/");
      for (let i = 1; i < parts.length; i++) {
        add(parts.slice(0, i).join("/"));
      }
    }
    return map;
  }, [summary]);

  const folderEntries = React.useMemo<FolderEntry[]>(() => {
    const defaults = [
      "documents/legal",
      "documents/technical",
      "documents/compliance",
      "documents/billing",
      "cad-annotations",
      "network/assets",
      "tasks/attachments",
      "exports",
      "branding",
      "users/avatars",
    ];
    const merged = Array.from(new Set([...defaults, ...folders])).sort();
    const q = searchQuery.trim().toLowerCase();

    return merged
      .map((path) => {
        const mapped = FOLDER_LABELS[path];
        const seg = path.split("/").pop() || path;
        const label = mapped ? t(mapped) : projectNameById.get(seg.toLowerCase()) || seg;
        const stat = statsByFolder.get(path) ?? { files: 0, bytes: 0 };
        return {
          path,
          label,
          isSystem: isProtectedSystemFolder(path),
          files: stat.files,
          bytes: stat.bytes,
        };
      })
      .filter((entry) => {
        if (!q) return true;
        return entry.path.toLowerCase().includes(q) || entry.label.toLowerCase().includes(q);
      });
  }, [folders, projectNameById, searchQuery, statsByFolder, t]);

  const listColumns = React.useMemo<ColumnDef<FolderEntry>[]>(
    () => [
      {
        accessorKey: "label",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("workspace.fm_col_folder")} />
        ),
        cell: ({ row }) => {
          const entry = row.original;
          return (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="size-7 rounded-md border border-border bg-muted/50 flex items-center justify-center shrink-0">
                <Folder className="size-3.5 text-foreground" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium text-foreground truncate">{entry.label}</div>
                <div className="text-[10px] font-mono text-muted-foreground truncate">
                  {entry.path}
                </div>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "isSystem",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("workspace.fm_col_folder_type")} />
        ),
        cell: ({ row }) => (
          <Badge variant={row.original.isSystem ? "secondary" : "outline"} className="text-[10px] font-mono">
            {row.original.isSystem
              ? t("workspace.fm_badge_system_folder")
              : t("workspace.fm_badge_custom_folder")}
          </Badge>
        ),
      },
      {
        accessorKey: "bytes",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("workspace.fm_col_folder_contents")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {row.original.files} · {formatBytes(row.original.bytes)}
          </span>
        ),
      },
      {
        id: "actions",
        header: () => <div className="text-right text-xs">{t("workspace.fm_col_actions")}</div>,
        cell: ({ row }) => {
          const entry = row.original;
          return (
            <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
              {canUpload && (
                <ActionTooltip label={t("workspace.fm_ctx_new_subfolder")} enableGlobalShortcut={false}>
                  <Button type="button" size="xs" variant="ghost" onClick={() => onNewSubfolder(entry.path)}>
                    <FolderPlus className="size-3" />
                  </Button>
                </ActionTooltip>
              )}
              {canUpload && !entry.isSystem && (
                <ActionTooltip label={t("workspace.fm_ctx_rename_folder")} enableGlobalShortcut={false}>
                  <Button type="button" size="xs" variant="ghost" onClick={() => onRenameFolder(entry.path)}>
                    <Pencil className="size-3" />
                  </Button>
                </ActionTooltip>
              )}
              {canDelete && !entry.isSystem && (
                <ActionTooltip label={t("workspace.fm_ctx_delete_folder")} enableGlobalShortcut={false}>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => onDeleteFolder(entry.path)}
                    className="text-destructive hover:text-destructive"
                  >
                    <Trash2 className="size-3" />
                  </Button>
                </ActionTooltip>
              )}
            </div>
          );
        },
      },
    ],
    [canDelete, canUpload, onDeleteFolder, onNewSubfolder, onRenameFolder, t]
  );

  if (viewMode === "list") {
    return (
      <div className="h-full flex-1 min-h-0 flex flex-col">
        <DataTable
          columns={listColumns}
          data={folderEntries}
          density="compact"
          onRowClick={(entry) => onOpenFolder(entry.path)}
          renderRow={(entry, rowEl) => (
            <FolderContextMenu
              key={entry.path}
              folder={entry.path}
              canUpload={canUpload}
              canDelete={canDelete}
              onOpen={onOpenFolder}
              onNewSubfolder={onNewSubfolder}
              onUploadHere={onUploadHere}
              onRename={onRenameFolder}
              onDelete={onDeleteFolder}
            >
              {rowEl}
            </FolderContextMenu>
          )}
          emptyState={{
            icon: <Folder className="size-5 text-muted-foreground/60" />,
            title: t("workspace.fm_empty_title"),
            description: t("workspace.fm_all_folders_subtitle"),
          }}
          containerClassName="h-full flex-1 border-0 rounded-none shadow-none bg-transparent"
        />
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
      <p className="text-xs text-muted-foreground">{t("workspace.fm_all_folders_subtitle")}</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {folderEntries.map((entry) => (
          <FolderContextMenu
            key={entry.path}
            folder={entry.path}
            canUpload={canUpload}
            canDelete={canDelete}
            onOpen={onOpenFolder}
            onNewSubfolder={onNewSubfolder}
            onUploadHere={onUploadHere}
            onRename={onRenameFolder}
            onDelete={onDeleteFolder}
          >
            <div
              onClick={() => onOpenFolder(entry.path)}
              className="group rounded-lg border border-border bg-card hover:border-foreground/30 p-3.5 space-y-3 transition-colors cursor-pointer"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="size-8 rounded-md border border-border bg-muted/50 flex items-center justify-center shrink-0">
                    <Folder className="size-4 text-foreground" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-foreground truncate">
                      {entry.label}
                    </div>
                    <div className="text-[10px] font-mono text-muted-foreground truncate">
                      {entry.path}
                    </div>
                  </div>
                </div>
                <Badge variant={entry.isSystem ? "secondary" : "outline"} className="text-[9px] font-mono shrink-0">
                  {entry.isSystem ? t("workspace.fm_badge_system_folder") : t("workspace.fm_badge_custom_folder")}
                </Badge>
              </div>

              <div className="pt-2 border-groove-t flex items-center justify-between gap-2 text-[11px]">
                <span className="font-mono text-muted-foreground tabular-nums">
                  {entry.files} · {formatBytes(entry.bytes)}
                </span>
                <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                  {canUpload && (
                    <ActionTooltip label={t("workspace.fm_ctx_new_subfolder")} enableGlobalShortcut={false}>
                      <Button type="button" size="xs" variant="ghost" onClick={() => onNewSubfolder(entry.path)}>
                        <FolderPlus className="size-3" />
                      </Button>
                    </ActionTooltip>
                  )}
                  {canUpload && !entry.isSystem && (
                    <ActionTooltip label={t("workspace.fm_ctx_rename_folder")} enableGlobalShortcut={false}>
                      <Button type="button" size="xs" variant="ghost" onClick={() => onRenameFolder(entry.path)}>
                        <Pencil className="size-3" />
                      </Button>
                    </ActionTooltip>
                  )}
                  {canDelete && !entry.isSystem && (
                    <ActionTooltip label={t("workspace.fm_ctx_delete_folder")} enableGlobalShortcut={false}>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => onDeleteFolder(entry.path)}
                        className="text-destructive hover:text-destructive"
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    </ActionTooltip>
                  )}
                </div>
              </div>
            </div>
          </FolderContextMenu>
        ))}
      </div>
    </div>
  );
}
