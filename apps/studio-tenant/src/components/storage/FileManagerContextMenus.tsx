import * as React from "react";
import {
  Copy,
  Download,
  Eye,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Info,
  Lock,
  Pencil,
  Trash2,
  Upload,
} from "lucide-react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import type { VaultFileItemResponse } from "./file-manager-types";

const PROTECTED_SYSTEM_FOLDERS = new Set([
  "documents",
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
]);

export function isProtectedSystemFolder(folder: string): boolean {
  const norm = (folder || "").trim().replace(/^\/+|\/+$/g, "").toLowerCase();
  return PROTECTED_SYSTEM_FOLDERS.has(norm);
}

export function FolderContextMenu({
  folder,
  canUpload,
  canDelete,
  onOpen,
  onNewSubfolder,
  onUploadHere,
  onRename,
  onDelete,
  children,
}: {
  folder: string;
  canUpload: boolean;
  canDelete: boolean;
  onOpen: (folder: string) => void;
  onNewSubfolder: (parentFolder: string) => void;
  onUploadHere: (folder: string) => void;
  onRename: (folder: string) => void;
  onDelete: (folder: string) => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const isProtected = isProtectedSystemFolder(folder);

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-56 bg-popover/95 backdrop-blur-xl border-border/80 shadow-lg text-xs z-[9999] py-1.5 rounded-xl">
        <ContextMenuItem onClick={() => onOpen(folder)} className="gap-2 text-xs cursor-pointer">
          <FolderOpen className="size-3.5 text-muted-foreground" />
          <span>{t("workspace.fm_ctx_open_folder")}</span>
          <ContextMenuShortcut>↵</ContextMenuShortcut>
        </ContextMenuItem>

        {canUpload && (
          <ContextMenuItem onClick={() => onNewSubfolder(folder)} className="gap-2 text-xs cursor-pointer">
            <FolderPlus className="size-3.5 text-muted-foreground" />
            <span>{t("workspace.fm_ctx_new_subfolder")}</span>
          </ContextMenuItem>
        )}

        {canUpload && (
          <ContextMenuItem onClick={() => onUploadHere(folder)} className="gap-2 text-xs cursor-pointer">
            <Upload className="size-3.5 text-muted-foreground" />
            <span>{t("workspace.fm_ctx_upload_here")}</span>
          </ContextMenuItem>
        )}

        {(canUpload || canDelete) && <ContextMenuSeparator className="bg-border/50 my-1" />}

        {canUpload && (
          <ContextMenuItem
            disabled={isProtected}
            onClick={() => !isProtected && onRename(folder)}
            className="gap-2 text-xs cursor-pointer"
          >
            {isProtected ? <Lock className="size-3.5 text-muted-foreground" /> : <Pencil className="size-3.5 text-muted-foreground" />}
            <span>
              {t("workspace.fm_ctx_rename_folder")}
              {isProtected ? ` (${t("workspace.fm_ctx_system_protected")})` : ""}
            </span>
            {!isProtected && <ContextMenuShortcut>F2</ContextMenuShortcut>}
          </ContextMenuItem>
        )}

        {canDelete && (
          <ContextMenuItem
            disabled={isProtected}
            onClick={() => !isProtected && onDelete(folder)}
            className={`gap-2 text-xs cursor-pointer ${isProtected ? "" : "text-destructive focus:text-destructive"}`}
          >
            {isProtected ? <Lock className="size-3.5 text-muted-foreground" /> : <Trash2 className="size-3.5" />}
            <span>
              {t("workspace.fm_ctx_delete_folder")}
              {isProtected ? ` (${t("workspace.fm_ctx_system_protected")})` : ""}
            </span>
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}

export function FileContextMenu({
  item,
  canUpload,
  canDelete,
  onInspect,
  onPreview,
  onDownload,
  onEdit,
  onMove,
  onDelete,
  children,
}: {
  item: VaultFileItemResponse;
  canUpload: boolean;
  canDelete: boolean;
  onInspect: (item: VaultFileItemResponse) => void;
  onPreview: (item: VaultFileItemResponse) => void;
  onDownload: (item: VaultFileItemResponse) => void;
  onEdit: (item: VaultFileItemResponse) => void;
  onMove: (item: VaultFileItemResponse) => void;
  onDelete: (item: VaultFileItemResponse) => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();

  const handleCopySha = () => {
    if (!item.sha256Checksum) return;
    void navigator.clipboard.writeText(item.sha256Checksum);
    toast.success(t("workspace.fm_inspector_copied_sha"));
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-56 bg-popover/95 backdrop-blur-xl border-border/80 shadow-lg text-xs z-[9999] py-1.5 rounded-xl">
        <ContextMenuItem onClick={() => onInspect(item)} className="gap-2 text-xs cursor-pointer">
          <Info className="size-3.5 text-muted-foreground" />
          <span>{t("workspace.fm_ctx_inspect")}</span>
          <ContextMenuShortcut>↵</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem onClick={() => onPreview(item)} className="gap-2 text-xs cursor-pointer">
          <Eye className="size-3.5 text-muted-foreground" />
          <span>{t("workspace.fm_btn_preview")}</span>
        </ContextMenuItem>
        <ContextMenuItem onClick={() => onDownload(item)} className="gap-2 text-xs cursor-pointer">
          <Download className="size-3.5 text-muted-foreground" />
          <span>{t("workspace.fm_btn_download")}</span>
        </ContextMenuItem>

        {(canUpload || Boolean(item.sha256Checksum)) && <ContextMenuSeparator className="bg-border/50 my-1" />}

        {canUpload && (
          <ContextMenuItem onClick={() => onEdit(item)} className="gap-2 text-xs cursor-pointer">
            <Pencil className="size-3.5 text-muted-foreground" />
            <span>{t("workspace.fm_btn_edit")}</span>
          </ContextMenuItem>
        )}
        {canUpload && (
          <ContextMenuItem
            disabled={item.inUse}
            onClick={() => !item.inUse && onMove(item)}
            className="gap-2 text-xs cursor-pointer"
          >
            <FolderInput className="size-3.5 text-muted-foreground" />
            <span>{t("workspace.fm_btn_move")}</span>
          </ContextMenuItem>
        )}
        {item.sha256Checksum && (
          <ContextMenuItem onClick={handleCopySha} className="gap-2 text-xs cursor-pointer">
            <Copy className="size-3.5 text-muted-foreground" />
            <span>{t("workspace.fm_ctx_copy_sha")}</span>
          </ContextMenuItem>
        )}

        {canDelete && (
          <>
            <ContextMenuSeparator className="bg-border/50 my-1" />
            <ContextMenuItem
              onClick={() => onDelete(item)}
              className="gap-2 text-xs cursor-pointer text-destructive focus:text-destructive"
            >
              <Trash2 className="size-3.5" />
              <span>{t("workspace.fm_btn_delete")}</span>
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
