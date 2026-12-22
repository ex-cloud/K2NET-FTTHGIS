import {
  Download,
  Eye,
  FileArchive,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderInput,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  ActionTooltip,
  Badge,
  Button,
  Checkbox,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import type { TranslationKey } from "@k2net/i18n";
import {
  formatBytes,
  getCategoryLabelKey,
  type VaultFileItemResponse,
} from "./file-manager-types";

type TranslateFn = (key: TranslationKey, params?: Record<string, string | number>) => string;

function FileTypeIcon({ contentType, fileName }: { contentType: string; fileName: string }) {
  const ct = (contentType || "").toLowerCase();
  const lower = (fileName || "").toLowerCase();
  if (ct.startsWith("image/")) return <FileImage className="size-4 text-muted-foreground shrink-0" />;
  if (lower.endsWith(".csv") || lower.endsWith(".xls") || lower.endsWith(".xlsx")) {
    return <FileSpreadsheet className="size-4 text-muted-foreground shrink-0" />;
  }
  if (lower.endsWith(".zip") || lower.endsWith(".kmz")) {
    return <FileArchive className="size-4 text-muted-foreground shrink-0" />;
  }
  if (lower.endsWith(".geojson") || lower.endsWith(".json") || lower.endsWith(".kml") || lower.endsWith(".gpkg")) {
    return <FileCode2 className="size-4 text-muted-foreground shrink-0" />;
  }
  return <FileText className="size-4 text-muted-foreground shrink-0" />;
}

function ReferenceStatusCell({ item, t }: { item: VaultFileItemResponse; t: TranslateFn }) {
  if (item.inUse) {
    return (
      <div className="space-y-0.5">
        <Badge variant="outline" className="text-[10px] font-medium border-primary/40 text-primary">
          {t("workspace.fm_badge_in_use")}
        </Badge>
        {item.referencedBy && (
          <div className="text-[10px] font-mono text-muted-foreground truncate max-w-[150px]">
            {item.referencedBy}
          </div>
        )}
      </div>
    );
  }
  if (item.orphan) {
    return (
      <Badge variant="outline" className="text-[10px] font-medium border-destructive/40 text-destructive">
        {t("workspace.fm_badge_orphan")}
      </Badge>
    );
  }
  return (
    <Badge variant="secondary" className="text-[10px] font-medium">
      {t("workspace.fm_badge_document")}
    </Badge>
  );
}

export function buildFileManagerColumns({
  t,
  canUpload,
  canDelete,
  allVisibleSelected,
  selectedKeys,
  inspectedKey,
  onToggleSelectAll,
  onToggleSelectKey,
  onInspect,
  onPreview,
  onDownload,
  onMove,
  onEdit,
  onDelete,
}: {
  t: TranslateFn;
  canUpload: boolean;
  canDelete: boolean;
  allVisibleSelected: boolean;
  selectedKeys: Set<string>;
  inspectedKey?: string | null;
  onToggleSelectAll: (checked: boolean) => void;
  onToggleSelectKey: (key: string, checked: boolean) => void;
  onInspect: (item: VaultFileItemResponse) => void;
  onPreview: (item: VaultFileItemResponse) => void;
  onDownload: (item: VaultFileItemResponse) => void;
  onMove: (item: VaultFileItemResponse) => void;
  onEdit: (item: VaultFileItemResponse) => void;
  onDelete: (item: VaultFileItemResponse) => void;
}): ColumnDef<VaultFileItemResponse>[] {
  const selectCol: ColumnDef<VaultFileItemResponse>[] =
    canUpload || canDelete
      ? [
          {
            id: "select",
            header: () => (
              <Checkbox
                checked={allVisibleSelected}
                onCheckedChange={(v) => onToggleSelectAll(Boolean(v))}
                aria-label={t("workspace.fm_select_all")}
              />
            ),
            cell: ({ row }) => (
              <div onClick={(e) => e.stopPropagation()}>
                <Checkbox
                  checked={selectedKeys.has(row.original.key)}
                  onCheckedChange={(v) => onToggleSelectKey(row.original.key, Boolean(v))}
                  aria-label={row.original.displayName}
                />
              </div>
            ),
          },
        ]
      : [];

  return [
    ...selectCol,
    {
      accessorKey: "displayName",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("workspace.fm_col_file")} />
      ),
      cell: ({ row }) => {
        const item = row.original;
        const isInspected = inspectedKey === item.key;
        return (
          <div className="flex items-start gap-2.5 max-w-[300px]">
            <div className="mt-0.5">
              <FileTypeIcon contentType={item.contentType} fileName={item.fileName} />
            </div>
            <div className="min-w-0 space-y-0.5">
              <button
                type="button"
                onClick={() => onInspect(item)}
                className={`text-left text-xs font-medium truncate block max-w-full cursor-pointer transition-colors ${
                  isInspected ? "text-primary underline underline-offset-2" : "text-foreground hover:text-primary"
                }`}
              >
                {item.displayName}
              </button>
              {item.description && (
                <div className="text-[11px] text-muted-foreground truncate">{item.description}</div>
              )}
              {item.tags && item.tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  {item.tags.slice(0, 3).map((tag) => (
                    <Badge key={tag} variant="secondary" className="text-[10px] font-mono px-1.5 py-0">
                      {tag}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: "folder",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("workspace.fm_col_folder")} />
      ),
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <Badge variant="outline" className="text-[10px] font-medium">
            {t(getCategoryLabelKey(row.original.category) as TranslationKey)}
          </Badge>
          <div className="text-[10px] font-mono text-muted-foreground truncate max-w-[180px]">
            {row.original.projectName || row.original.folder}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "sizeBytes",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("workspace.fm_col_size")} />
      ),
      cell: ({ row }) => (
        <div className="space-y-0.5 font-mono text-xs">
          <div>{formatBytes(row.original.sizeBytes)}</div>
          <div className="text-[10px] text-muted-foreground">
            {row.original.sha256Checksum
              ? row.original.sha256Checksum.slice(0, 10)
              : row.original.contentType.split("/")[1] || "bin"}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "inUse",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("workspace.fm_col_status")} />
      ),
      cell: ({ row }) => <ReferenceStatusCell item={row.original} t={t} />,
    },
    {
      accessorKey: "lastModified",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("workspace.fm_col_updated")} />
      ),
      cell: ({ row }) => (
        <div className="space-y-0.5 text-xs">
          <div className="font-mono">
            {row.original.lastModified ? new Date(row.original.lastModified).toLocaleDateString() : "—"}
          </div>
          {row.original.uploadedBy && (
            <div className="text-[10px] text-muted-foreground truncate max-w-[140px]">
              {row.original.uploadedBy}
            </div>
          )}
        </div>
      ),
    },
    {
      id: "actions",
      header: () => <div className="text-right text-xs">{t("workspace.fm_col_actions")}</div>,
      cell: ({ row }) => {
        const item = row.original;
        return (
          <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            <ActionTooltip label={t("workspace.fm_btn_preview")} enableGlobalShortcut={false}>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => onPreview(item)}
                aria-label={t("workspace.fm_btn_preview")}
              >
                <Eye className="size-3" />
              </Button>
            </ActionTooltip>
            <ActionTooltip label={t("workspace.fm_btn_download")} enableGlobalShortcut={false}>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => onDownload(item)}
                aria-label={t("workspace.fm_btn_download")}
              >
                <Download className="size-3" />
              </Button>
            </ActionTooltip>
            {canUpload && (
              <ActionTooltip label={t("workspace.fm_btn_move")} enableGlobalShortcut={false}>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={item.inUse}
                  onClick={() => onMove(item)}
                  aria-label={t("workspace.fm_btn_move")}
                >
                  <FolderInput className="size-3" />
                </Button>
              </ActionTooltip>
            )}
            {canUpload && (
              <ActionTooltip label={t("workspace.fm_btn_edit")} enableGlobalShortcut={false}>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => onEdit(item)}
                  aria-label={t("workspace.fm_btn_edit")}
                >
                  <Pencil className="size-3" />
                </Button>
              </ActionTooltip>
            )}
            {canDelete && (
              <ActionTooltip label={t("workspace.fm_btn_delete")} enableGlobalShortcut={false}>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => onDelete(item)}
                  aria-label={t("workspace.fm_btn_delete")}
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
  ];
}
