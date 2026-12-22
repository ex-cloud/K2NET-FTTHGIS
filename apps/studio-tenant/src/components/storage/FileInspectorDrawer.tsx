import * as React from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Copy,
  Download,
  FileText,
  FolderInput,
  Maximize2,
  Pencil,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { Badge, Button } from "@k2net/ui";
import { useTranslation, type TranslationKey } from "@k2net/i18n";
import { toast } from "sonner";
import {
  formatBytes,
  getCategoryLabelKey,
  type VaultFileItemResponse,
} from "./file-manager-types";
import { fetchAuthenticatedFileBlob } from "./useTenantFileManager";

export function FileInspectorDrawer({
  file,
  canUpload,
  canDelete,
  onClose,
  onExpandPreview,
  onDownload,
  onMove,
  onEdit,
  onDelete,
}: {
  file: VaultFileItemResponse | null;
  canUpload: boolean;
  canDelete: boolean;
  onClose: () => void;
  onExpandPreview: (item: VaultFileItemResponse) => void;
  onDownload: (item: VaultFileItemResponse) => void;
  onMove: (item: VaultFileItemResponse) => void;
  onEdit: (item: VaultFileItemResponse) => void;
  onDelete: (item: VaultFileItemResponse) => void;
}) {
  const { t } = useTranslation();
  const [thumbUrl, setThumbUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setThumbUrl(null);

    if (!file || !(file.contentType || "").toLowerCase().startsWith("image/")) {
      return undefined;
    }

    fetchAuthenticatedFileBlob("/api/v1/files/preview", file.key)
      .then(({ blob }) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setThumbUrl(objectUrl);
      })
      .catch(() => {
        if (active) setThumbUrl(null);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  if (!file) {
    return (
      <aside className="hidden xl:flex w-[300px] shrink-0 border-l border-border bg-card/30 items-center justify-center p-6 text-center">
        <div className="space-y-2 max-w-[220px]">
          <FileText className="size-7 mx-auto text-muted-foreground/40" />
          <p className="text-xs text-muted-foreground leading-relaxed">
            {t("workspace.fm_inspector_empty")}
          </p>
        </div>
      </aside>
    );
  }

  const handleCopySha = () => {
    if (!file.sha256Checksum) return;
    void navigator.clipboard.writeText(file.sha256Checksum);
    toast.success(t("workspace.fm_inspector_copied_sha"));
  };

  return (
    <aside className="w-full lg:w-[310px] shrink-0 border-t lg:border-t-0 lg:border-l border-border bg-card/40 flex flex-col justify-between">
      <div className="p-4 space-y-4 overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <h3 className="text-xs font-semibold text-foreground break-words">{file.displayName}</h3>
            <p className="text-[10px] font-mono text-muted-foreground truncate">{file.folder}</p>
          </div>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={onClose}
            aria-label={t("common.close")}
            className="shrink-0"
          >
            <X className="size-3.5" />
          </Button>
        </div>

        {/* Mini Preview Box */}
        <div className="relative rounded-md border border-border bg-background h-40 flex items-center justify-center overflow-hidden p-2">
          {thumbUrl ? (
            <img
              src={thumbUrl}
              alt={file.displayName}
              className="max-h-full max-w-full object-contain rounded"
            />
          ) : (
            <div className="text-center space-y-1">
              <FileText className="size-7 mx-auto text-muted-foreground/60" />
              <div className="text-[10px] font-mono uppercase text-muted-foreground">
                {file.contentType.split("/")[1] || "file"}
              </div>
            </div>
          )}
          <Button
            type="button"
            size="xs"
            variant="secondary"
            onClick={() => onExpandPreview(file)}
            className="absolute bottom-2 right-2 gap-1 text-[10px]"
          >
            <Maximize2 className="size-3" />
            {t("workspace.fm_btn_expand_preview")}
          </Button>
        </div>

        {/* Protected Reference Notice */}
        {file.inUse && (
          <div className="rounded-md border border-primary/40 bg-primary/5 p-2.5 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-primary">
              <ShieldCheck className="size-3.5 shrink-0" />
              <span>{t("workspace.fm_inspector_protected")}</span>
            </div>
            <div className="text-[11px] font-mono text-foreground">{file.referencedBy}</div>
          </div>
        )}

        {/* Metadata Key-Value Rows */}
        <div className="space-y-1.5 text-xs">
          <div className="flex items-center justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">{t("workspace.fm_col_folder")}</span>
            <Badge variant="outline" className="text-[10px] font-medium">
              {t(getCategoryLabelKey(file.category) as TranslationKey)}
            </Badge>
          </div>
          <div className="flex items-center justify-between py-1 border-b border-border/50 gap-2">
            <span className="text-muted-foreground">{t("billing.usage_col_project")}</span>
            {file.projectId && file.projectName ? (
              <Link
                to="/project/$projectId/overview"
                params={{ projectId: file.projectId }}
                className="inline-flex items-center gap-1 font-medium text-foreground hover:text-primary hover:underline truncate"
              >
                <span className="truncate">{file.projectName}</span>
                <ArrowUpRight className="size-3 shrink-0" />
              </Link>
            ) : (
              <span className="text-muted-foreground font-mono">—</span>
            )}
          </div>
          <div className="flex items-center justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">{t("workspace.fm_preview_meta_size")}</span>
            <span className="font-mono">{formatBytes(file.sizeBytes)}</span>
          </div>
          <div className="flex items-center justify-between py-1 border-b border-border/50 gap-2">
            <span className="text-muted-foreground">{t("workspace.fm_preview_meta_type")}</span>
            <span className="font-mono text-[11px] truncate">{file.contentType}</span>
          </div>
          <div className="flex items-center justify-between py-1 border-b border-border/50 gap-2">
            <span className="text-muted-foreground">{t("workspace.fm_preview_meta_sha256")}</span>
            {file.sha256Checksum ? (
              <button
                type="button"
                onClick={handleCopySha}
                className="inline-flex items-center gap-1 font-mono text-[11px] text-foreground hover:text-primary cursor-pointer"
              >
                <span>{file.sha256Checksum.slice(0, 12)}…</span>
                <Copy className="size-3" />
              </button>
            ) : (
              <span className="font-mono text-muted-foreground">—</span>
            )}
          </div>
          <div className="flex items-center justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">{t("workspace.fm_col_updated")}</span>
            <span className="font-mono text-[11px]">
              {file.lastModified ? new Date(file.lastModified).toLocaleDateString() : "—"}
            </span>
          </div>
        </div>

        {/* Description & Tags */}
        {file.description && (
          <p className="text-xs text-muted-foreground leading-relaxed">{file.description}</p>
        )}
        {file.tags && file.tags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {file.tags.map((tg) => (
              <Badge key={tg} variant="secondary" className="text-[10px] font-mono">
                #{tg}
              </Badge>
            ))}
          </div>
        )}
      </div>

      {/* Footer Quick Actions */}
      <div className="p-3 border-t border-border bg-card/70 grid grid-cols-2 gap-1.5">
        <Button type="button" size="xs" variant="outline" onClick={() => onDownload(file)} className="gap-1">
          <Download className="size-3" />
          {t("workspace.fm_btn_download")}
        </Button>
        {canUpload && (
          <Button type="button" size="xs" variant="outline" onClick={() => onEdit(file)} className="gap-1">
            <Pencil className="size-3" />
            {t("workspace.fm_btn_edit")}
          </Button>
        )}
        {canUpload && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={file.inUse}
            onClick={() => onMove(file)}
            className="gap-1"
          >
            <FolderInput className="size-3" />
            {t("workspace.fm_btn_move")}
          </Button>
        )}
        {canDelete && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => onDelete(file)}
            className="gap-1 text-destructive hover:text-destructive"
          >
            <Trash2 className="size-3" />
            {t("common.delete")}
          </Button>
        )}
      </div>
    </aside>
  );
}
