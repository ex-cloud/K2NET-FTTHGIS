import * as React from "react";
import { Link } from "@tanstack/react-router";
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Folder,
  FolderOpen,
  FolderTree,
  HardDrive,
  Link2,
  Trash2,
} from "lucide-react";
import { Button, Progress } from "@k2net/ui";
import { useTranslation, type TranslationKey } from "@k2net/i18n";
import {
  formatBytes,
  type ProjectOption,
  type StorageVaultSummaryResponse,
} from "./file-manager-types";
import { FolderContextMenu } from "./FileManagerContextMenus";

export type VaultQuickView = "all" | "folders" | "recent" | "in_use" | "orphans" | "folder";

const CANONICAL_LABELS: Record<string, TranslationKey> = {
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

function groupForFolder(folder: string): "docs" | "media" | "system" {
  const lower = folder.toLowerCase();
  if (lower.startsWith("documents")) return "docs";
  if (
    lower.startsWith("cad-annotations") ||
    lower.startsWith("network/assets") ||
    lower.startsWith("tasks/attachments")
  ) {
    return "media";
  }
  return "system";
}

function getFolderDisplayName(
  folder: string,
  projectNameById: Map<string, string>,
  t: (k: TranslationKey) => string
): string {
  const mapped = CANONICAL_LABELS[folder];
  if (mapped) return t(mapped);
  const parts = folder.split("/");
  const last = parts[parts.length - 1] || folder;
  return projectNameById.get(last.toLowerCase()) || last;
}

function getFolderIndentClass(folder: string): string {
  const depth = folder.split("/").length;
  if (depth >= 4) return "pl-8";
  if (depth === 3) return "pl-5";
  return "pl-2.5";
}

export function VaultFolderSidebar({
  summary,
  folders,
  projects,
  quickView,
  activeFolder,
  canUpload,
  canDelete,
  onSelectQuickView,
  onSelectFolder,
  onNewSubfolder,
  onUploadHere,
  onRenameFolder,
  onDeleteFolder,
}: {
  summary?: StorageVaultSummaryResponse;
  folders: string[];
  projects: ProjectOption[];
  quickView: VaultQuickView;
  activeFolder: string;
  canUpload: boolean;
  canDelete: boolean;
  onSelectQuickView: (view: Exclude<VaultQuickView, "folder">) => void;
  onSelectFolder: (folder: string) => void;
  onNewSubfolder: (parentFolder: string) => void;
  onUploadHere: (folder: string) => void;
  onRenameFolder: (folder: string) => void;
  onDeleteFolder: (folder: string) => void;
}) {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = React.useState<Record<string, boolean>>({});

  const projectNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects) {
      if (p.id && p.name) map.set(p.id.toLowerCase(), p.name);
    }
    return map;
  }, [projects]);

  const countsByPrefix = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const item of summary?.folderBreakdown ?? []) {
      const f = item.folder || "";
      map.set(f, (map.get(f) ?? 0) + item.fileCount);
      // Roll up counts to parent folders
      const parts = f.split("/");
      for (let i = 1; i < parts.length; i++) {
        const parent = parts.slice(0, i).join("/");
        map.set(parent, (map.get(parent) ?? 0) + item.fileCount);
      }
    }
    return map;
  }, [summary]);

  const groupedFolders = React.useMemo(() => {
    const groups: Record<"docs" | "media" | "system", string[]> = {
      docs: [],
      media: [],
      system: [],
    };
    const seen = new Set<string>();
    const defaults = [
      "documents/legal",
      "documents/technical",
      "documents/compliance",
      "documents/billing",
      "cad-annotations",
      "network/assets",
      "tasks/attachments",
      "exports",
    ];
    for (const f of [...defaults, ...folders]) {
      if (!f || seen.has(f)) continue;
      seen.add(f);
      groups[groupForFolder(f)].push(f);
    }
    groups.docs.sort();
    groups.media.sort();
    groups.system.sort();
    return groups;
  }, [folders]);

  const toggleGroup = (key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const usedPct = summary?.usedPercentage ?? 0;

  const renderGroup = (key: "docs" | "media" | "system", titleKey: TranslationKey) => {
    const isCollapsed = Boolean(collapsed[key]);
    const list = groupedFolders[key];
    return (
      <div className="space-y-0.5">
        <button
          type="button"
          onClick={() => toggleGroup(key)}
          className="w-full flex items-center gap-1 px-2 py-1 text-[10px] font-mono uppercase tracking-wider text-muted-foreground hover:text-foreground cursor-pointer"
        >
          {isCollapsed ? <ChevronRight className="size-3" /> : <ChevronDown className="size-3" />}
          <span>{t(titleKey)}</span>
        </button>
        {!isCollapsed &&
          list.map((folder) => {
            const isActive = quickView === "folder" && activeFolder === folder;
            const count = countsByPrefix.get(folder) ?? 0;
            return (
              <FolderContextMenu
                key={folder}
                folder={folder}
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
                  onClick={() => onSelectFolder(folder)}
                  className={`w-full flex items-center justify-between gap-2 pr-2.5 py-1.5 rounded-md text-xs transition-colors cursor-pointer ${getFolderIndentClass(folder)} ${
                    isActive
                      ? "bg-accent text-foreground font-medium"
                      : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    {isActive ? (
                      <FolderOpen className="size-3.5 text-primary shrink-0" />
                    ) : (
                      <Folder className="size-3.5 shrink-0 opacity-70" />
                    )}
                    <span className="truncate">{getFolderDisplayName(folder, projectNameById, t)}</span>
                  </span>
                  {count > 0 && (
                    <span className="font-mono text-[10px] text-muted-foreground shrink-0">{count}</span>
                  )}
                </button>
              </FolderContextMenu>
            );
          })}
      </div>
    );
  };

  return (
    <aside className="w-full lg:w-[240px] shrink-0 border-b lg:border-b-0 lg:border-r border-border bg-card/40 flex flex-col justify-between">
      <div className="p-3 space-y-4 overflow-y-auto">
        {/* Quick Access */}
        <div className="space-y-0.5">
          <div className="px-2 py-1 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
            {t("workspace.fm_nav_quick_access")}
          </div>

          <button
            type="button"
            onClick={() => onSelectQuickView("all")}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-xs cursor-pointer transition-colors ${
              quickView === "all"
                ? "bg-accent text-foreground font-medium"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
            }`}
          >
            <span className="inline-flex items-center gap-2 truncate">
              <FolderOpen className="size-3.5 shrink-0" />
              <span className="truncate">{t("workspace.fm_cat_all")}</span>
            </span>
            <span className="font-mono text-[10px]">{summary?.totalFiles ?? 0}</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectQuickView("folders")}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-xs cursor-pointer transition-colors ${
              quickView === "folders"
                ? "bg-accent text-foreground font-medium"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
            }`}
          >
            <span className="inline-flex items-center gap-2 truncate">
              <FolderTree className="size-3.5 shrink-0" />
              <span className="truncate">{t("workspace.fm_nav_all_folders")}</span>
            </span>
            <span className="font-mono text-[10px]">
              {groupedFolders.docs.length + groupedFolders.media.length + groupedFolders.system.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSelectQuickView("recent")}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-xs cursor-pointer transition-colors ${
              quickView === "recent"
                ? "bg-accent text-foreground font-medium"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
            }`}
          >
            <span className="inline-flex items-center gap-2 truncate">
              <Clock className="size-3.5 shrink-0" />
              <span className="truncate">{t("workspace.fm_nav_recent")}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSelectQuickView("in_use")}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-xs cursor-pointer transition-colors ${
              quickView === "in_use"
                ? "bg-accent text-foreground font-medium"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
            }`}
          >
            <span className="inline-flex items-center gap-2 truncate">
              <Link2 className="size-3.5 shrink-0" />
              <span className="truncate">{t("workspace.fm_nav_in_use")}</span>
            </span>
            <span className="font-mono text-[10px]">{summary?.inUseFiles ?? 0}</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectQuickView("orphans")}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-xs cursor-pointer transition-colors ${
              quickView === "orphans"
                ? "bg-accent text-foreground font-medium"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
            }`}
          >
            <span className="inline-flex items-center gap-2 truncate">
              <Trash2 className="size-3.5 shrink-0" />
              <span className="truncate">{t("workspace.fm_nav_orphans")}</span>
            </span>
            <span
              className={`font-mono text-[10px] ${
                (summary?.orphanFiles ?? 0) > 0 ? "text-destructive font-semibold" : "text-muted-foreground"
              }`}
            >
              {summary?.orphanFiles ?? 0}
            </span>
          </button>
        </div>

        {renderGroup("docs", "workspace.fm_nav_documents")}
        {renderGroup("media", "workspace.fm_nav_field_media")}
        {renderGroup("system", "workspace.fm_nav_system")}
      </div>

      {/* Footer Mini Quota Bar */}
      <div className="p-3 border-t border-border bg-card/70 space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <HardDrive className="size-3" />
            <span>{t("workspace.fm_kpi_storage")}</span>
          </span>
          <span className="font-mono font-medium text-foreground">
            {formatBytes(summary?.totalBytes ?? 0)}
          </span>
        </div>
        <Progress value={Math.min(100, usedPct)} className="h-1.5" />
        <div className="flex items-center justify-between text-[10px] font-mono text-muted-foreground">
          <span>
            {t("workspace.fm_kpi_storage_sub", {
              pct: usedPct.toFixed(1),
              max: summary?.effectiveMaxStorageGb ?? 2,
            })}
          </span>
          {usedPct >= 80 && (
            <Button asChild size="xs" variant="link" className="h-auto p-0 text-[10px]">
              <Link to="/billing/marketplace">+ Booster</Link>
            </Button>
          )}
        </div>
      </div>
    </aside>
  );
}
