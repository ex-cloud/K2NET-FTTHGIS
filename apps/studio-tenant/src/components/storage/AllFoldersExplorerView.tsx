import * as React from "react";
import { Folder, FolderPlus, Pencil, Trash2 } from "lucide-react";
import { ActionTooltip, Badge, Button } from "@k2net/ui";
import { useTranslation, type TranslationKey } from "@k2net/i18n";
import {
  formatBytes,
  type ProjectOption,
  type StorageVaultSummaryResponse,
} from "./file-manager-types";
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

export function AllFoldersExplorerView({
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

  const allFolders = React.useMemo(() => {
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
    if (!q) return merged;
    return merged.filter((f) => {
      const mapped = FOLDER_LABELS[f] ? t(FOLDER_LABELS[f]).toLowerCase() : "";
      const seg = f.split("/").pop() || "";
      const pName = (projectNameById.get(seg.toLowerCase()) || "").toLowerCase();
      return f.toLowerCase().includes(q) || mapped.includes(q) || pName.includes(q);
    });
  }, [folders, projectNameById, searchQuery, t]);

  const labelFor = (folder: string): string => {
    const mapped = FOLDER_LABELS[folder];
    if (mapped) return t(mapped);
    const seg = folder.split("/").pop() || folder;
    return projectNameById.get(seg.toLowerCase()) || seg;
  };

  return (
    <div className="p-4 space-y-3">
      <p className="text-xs text-muted-foreground">{t("workspace.fm_all_folders_subtitle")}</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {allFolders.map((folder) => {
          const isSystem = isProtectedSystemFolder(folder);
          const stat = statsByFolder.get(folder) ?? { files: 0, bytes: 0 };
          return (
            <FolderContextMenu
              key={folder}
              folder={folder}
              canUpload={canUpload}
              canDelete={canDelete}
              onOpen={onOpenFolder}
              onNewSubfolder={onNewSubfolder}
              onUploadHere={onUploadHere}
              onRename={onRenameFolder}
              onDelete={onDeleteFolder}
            >
              <div
                onClick={() => onOpenFolder(folder)}
                className="group rounded-lg border border-border bg-card hover:border-foreground/30 p-3.5 space-y-3 transition-colors cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="size-8 rounded-md border border-border bg-muted/50 flex items-center justify-center shrink-0">
                      <Folder className="size-4 text-foreground" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-foreground truncate">
                        {labelFor(folder)}
                      </div>
                      <div className="text-[10px] font-mono text-muted-foreground truncate">
                        {folder}
                      </div>
                    </div>
                  </div>
                  <Badge variant={isSystem ? "secondary" : "outline"} className="text-[9px] font-mono shrink-0">
                    {isSystem ? t("workspace.fm_badge_system_folder") : t("workspace.fm_badge_custom_folder")}
                  </Badge>
                </div>

                <div className="pt-2 border-t border-border/60 flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-muted-foreground">
                    {stat.files} files · {formatBytes(stat.bytes)}
                  </span>
                  <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                    {canUpload && (
                      <ActionTooltip label={t("workspace.fm_ctx_new_subfolder")} enableGlobalShortcut={false}>
                        <Button type="button" size="xs" variant="ghost" onClick={() => onNewSubfolder(folder)}>
                          <FolderPlus className="size-3" />
                        </Button>
                      </ActionTooltip>
                    )}
                    {canUpload && !isSystem && (
                      <ActionTooltip label={t("workspace.fm_ctx_rename_folder")} enableGlobalShortcut={false}>
                        <Button type="button" size="xs" variant="ghost" onClick={() => onRenameFolder(folder)}>
                          <Pencil className="size-3" />
                        </Button>
                      </ActionTooltip>
                    )}
                    {canDelete && !isSystem && (
                      <ActionTooltip label={t("workspace.fm_ctx_delete_folder")} enableGlobalShortcut={false}>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => onDeleteFolder(folder)}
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
          );
        })}
      </div>
    </div>
  );
}
