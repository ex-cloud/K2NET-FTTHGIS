import * as React from "react";
import { FolderSync, RotateCcw, ShieldCheck, Trash2 } from "lucide-react";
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
  getCategoryLabelKey,
  type TrashItemDto,
} from "./file-manager-types";

export function VaultTrashView({
  items,
  isLoading,
  canDelete,
  isRestoring,
  onRestoreItem,
  onRestoreBatch,
  onPurgeItem,
}: {
  items: TrashItemDto[];
  isLoading: boolean;
  canDelete: boolean;
  isRestoring: boolean;
  onRestoreItem: (id: string) => void;
  onRestoreBatch: (batchId: string) => void;
  onPurgeItem: (item: TrashItemDto) => void;
}) {
  const { t } = useTranslation();

  const columns = React.useMemo<ColumnDef<TrashItemDto>[]>(
    () => [
      {
        accessorKey: "displayName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("workspace.fm_trash_col_item")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="space-y-0.5 max-w-[300px]">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-foreground truncate">
                  {item.displayName}
                </span>
                {item.itemType === "FOLDER_ITEM" && item.batchRootFolder && (
                  <Badge variant="outline" className="text-[9px] font-mono shrink-0 px-1 py-0">
                    {t("workspace.fm_trash_badge_folder_bundle")}
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-[10px] font-mono text-muted-foreground">
                <span>{formatBytes(item.sizeBytes)}</span>
                {item.sha256Checksum && (
                  <span className="inline-flex items-center gap-0.5">
                    <ShieldCheck className="size-3 text-primary" />
                    {item.sha256Checksum.slice(0, 10)}
                  </span>
                )}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "originalFolder",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("workspace.fm_trash_col_origin")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="space-y-0.5">
              <Badge variant="outline" className="text-[10px] font-medium">
                {t(getCategoryLabelKey(item.category) as TranslationKey)}
              </Badge>
              <div className="text-[10px] font-mono text-muted-foreground truncate max-w-[200px]">
                {item.originalFolder}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "deletedAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("workspace.fm_trash_col_audit")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="space-y-0.5 text-xs">
              <div className="font-mono text-[11px] text-foreground truncate max-w-[180px]">
                {item.deletedBy}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                {item.deletedAt ? new Date(item.deletedAt).toLocaleString() : "—"}
              </div>
              {item.deleteReason && (
                <div className="text-[10px] text-muted-foreground truncate max-w-[200px]">
                  {item.deleteReason}
                </div>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "daysRemaining",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("workspace.fm_trash_col_retention")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          const urgent = item.daysRemaining <= 3;
          return (
            <div className="space-y-0.5">
              <Badge
                variant="outline"
                className={`text-[10px] font-mono ${
                  urgent ? "border-destructive/40 text-destructive" : "text-foreground"
                }`}
              >
                {item.daysRemaining <= 0
                  ? t("workspace.fm_trash_expiring_today")
                  : t("workspace.fm_trash_days_left", { days: item.daysRemaining })}
              </Badge>
              <div className="text-[10px] font-mono text-muted-foreground">
                {item.retentionDays}d · {new Date(item.purgeAfterAt).toLocaleDateString()}
              </div>
            </div>
          );
        },
      },
      {
        id: "actions",
        header: () => <div className="text-right text-xs">{t("workspace.fm_col_actions")}</div>,
        cell: ({ row }) => {
          const item = row.original;
          if (!canDelete) return null;
          return (
            <div className="flex items-center justify-end gap-1">
              <ActionTooltip label={t("workspace.fm_trash_btn_restore")} enableGlobalShortcut={false}>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={isRestoring}
                  onClick={() => onRestoreItem(item.id)}
                  className="gap-1"
                >
                  <RotateCcw className="size-3" />
                  {t("workspace.fm_trash_btn_restore")}
                </Button>
              </ActionTooltip>
              {item.trashBatchId && item.batchRootFolder && (
                <ActionTooltip label={t("workspace.fm_trash_btn_restore_folder")} enableGlobalShortcut={false}>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={isRestoring}
                    onClick={() => item.trashBatchId && onRestoreBatch(item.trashBatchId)}
                  >
                    <FolderSync className="size-3" />
                  </Button>
                </ActionTooltip>
              )}
              <ActionTooltip label={t("workspace.fm_trash_btn_purge")} enableGlobalShortcut={false}>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => onPurgeItem(item)}
                  className="text-destructive hover:text-destructive"
                >
                  <Trash2 className="size-3" />
                </Button>
              </ActionTooltip>
            </div>
          );
        },
      },
    ],
    [canDelete, isRestoring, onPurgeItem, onRestoreBatch, onRestoreItem, t]
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      <DataTable
        columns={columns}
        data={items}
        isLoading={isLoading}
        density="compact"
        emptyState={{
          icon: <Trash2 className="size-5 text-muted-foreground/60" />,
          title: t("workspace.fm_trash_empty_title"),
          description: t("workspace.fm_trash_empty_desc"),
        }}
        containerClassName="h-full flex-1 border-0 rounded-none shadow-none bg-transparent"
      />
    </div>
  );
}
