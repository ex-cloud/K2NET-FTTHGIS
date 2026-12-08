import * as React from "react";
import {
  Trash2,
  RotateCcw,
  Building2,
  FolderKanban,
  ClipboardList,
  Network,
  Clock,
  FileText,
} from "lucide-react";
import {
  Button,
  Badge,
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import { PermissionGuard } from "@/hooks/use-permissions";
import type { TrashItem } from "@/hooks/useTrashCan";
import { useTranslation } from "@k2net/i18n";

interface TrashTableProps {
  items: TrashItem[];
  loading?: boolean;
  onRestoreClick: (item: TrashItem) => void;
  onDeleteClick: (item: TrashItem) => void;
}

function getItemIcon(type: TrashItem["type"]) {
  switch (type) {
    case "ORGANIZATION":
      return <Building2 className="size-3.5 text-foreground" />;
    case "PROJECT":
      return <FolderKanban className="size-3.5 text-primary" />;
    case "TASK":
      return <ClipboardList className="size-3.5 text-amber-500" />;
    case "NETWORK_NODE":
    case "NETWORK_EDGE":
      return <Network className="size-3.5 text-foreground" />;
    case "DOCUMENT":
      return <FileText className="size-3.5 text-primary" />;
    default:
      return <Trash2 className="size-3.5 text-muted-foreground" />;
  }
}

function getTypeBadge(
  type: TrashItem["type"],
  t: ReturnType<typeof useTranslation>["t"]
) {
  switch (type) {
    case "ORGANIZATION":
      return (
        <Badge
          variant="outline"
          className="text-[10px] font-mono border-border text-foreground"
        >
          {t("common.trash_badge_org")}
        </Badge>
      );
    case "PROJECT":
      return (
        <Badge
          variant="outline"
          className="text-[10px] font-mono bg-primary/10 text-primary border-primary/20"
        >
          {t("common.trash_badge_project")}
        </Badge>
      );
    case "TASK":
      return (
        <Badge
          variant="outline"
          className="text-[10px] font-mono bg-amber-500/10 text-amber-500 border-amber-500/20"
        >
          {t("common.trash_badge_task")}
        </Badge>
      );
    case "NETWORK_NODE":
      return (
        <Badge
          variant="outline"
          className="text-[10px] font-mono border-border text-foreground"
        >
          {t("common.trash_badge_node")}
        </Badge>
      );
    case "NETWORK_EDGE":
      return (
        <Badge
          variant="outline"
          className="text-[10px] font-mono border-border text-foreground"
        >
          {t("common.trash_badge_edge")}
        </Badge>
      );
    case "DOCUMENT":
      return (
        <Badge
          variant="outline"
          className="text-[10px] font-mono bg-primary/10 text-primary border-primary/20"
        >
          {t("common.trash_badge_document")}
        </Badge>
      );
    default:
      return (
        <Badge variant="outline" className="text-[10px] font-mono">
          {t("common.trash_badge_asset")}
        </Badge>
      );
  }
}

function getRetentionBadge(
  days: number,
  t: ReturnType<typeof useTranslation>["t"]
) {
  if (days <= 5) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-medium bg-destructive/10 text-destructive border border-destructive/20 animate-pulse">
        <Clock className="size-3" />
        {t("common.trash_purge_in_days", { days })}
      </span>
    );
  }
  if (days <= 15) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
        <Clock className="size-3" />
        {t("common.trash_purge_in_days", { days })}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono text-muted-foreground border border-border/50">
      <Clock className="size-3" />
      {days}d
    </span>
  );
}

export function TrashTable({
  items,
  loading = false,
  onRestoreClick,
  onDeleteClick,
}: TrashTableProps) {
  const { t, formatDate } = useTranslation();

  const columns = React.useMemo<ColumnDef<TrashItem, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("common.trash_col_entity")}
          />
        ),
        cell: ({ row }) => {
          const item = row.original;
          const itemPath =
            typeof item.details?.path === "string" ? item.details.path : null;
          const itemCategory =
            typeof item.details?.category === "string"
              ? item.details.category
              : null;
          const itemSizeBytes =
            typeof item.details?.sizeBytes === "number"
              ? item.details.sizeBytes
              : null;
          return (
            <div className="flex items-start gap-2.5">
              <div className="p-1.5 rounded-md bg-muted/60 shrink-0 mt-0.5">
                {getItemIcon(item.type)}
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-xs text-foreground flex items-center gap-2 flex-wrap">
                  <span className="truncate">{item.name}</span>
                  {itemCategory ? (
                    <Badge
                      variant="outline"
                      className="text-[9px] py-0 px-1.5 h-4 font-mono font-normal"
                    >
                      {itemCategory}
                    </Badge>
                  ) : null}
                </div>
                {itemPath ? (
                  <div className="text-[10px] font-mono text-muted-foreground break-all mt-0.5 flex items-center gap-1">
                    <span>{itemPath}</span>
                    {itemSizeBytes !== null && (
                      <span className="text-foreground/75 font-semibold">
                        ({(itemSizeBytes / (1024 * 1024)).toFixed(1)} MB)
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="text-[11px] font-mono text-muted-foreground">
                    ID: {item.identifier || item.id.substring(0, 8)}
                  </div>
                )}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "type",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("common.trash_col_type")}
          />
        ),
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            {getTypeBadge(row.original.type, t)}
          </div>
        ),
      },
      {
        accessorKey: "originName",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("common.trash_col_origin")}
          />
        ),
        cell: ({ row }) => (
          <span className="text-xs text-foreground/85 font-medium whitespace-nowrap">
            {row.original.originName}
          </span>
        ),
      },
      {
        accessorKey: "deletedAt",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("common.trash_col_deleted_at")}
          />
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="text-xs text-muted-foreground whitespace-nowrap">
              <div>
                {item.deletedAt !== "—" ? formatDate(item.deletedAt) : "—"}
              </div>
              <div className="text-[10px] text-muted-foreground/70">
                {item.deletedBy}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "daysRemaining",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("common.trash_col_retention")}
          />
        ),
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            {getRetentionBadge(row.original.daysRemaining, t)}
          </div>
        ),
      },
      {
        id: "actions",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("common.actions")}
            className="justify-end"
          />
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="text-right whitespace-nowrap">
              <PermissionGuard
                permission="system.trash.manage"
                fallback={
                  <span className="text-[10px] text-muted-foreground italic">
                    {t("common.trash_read_only")}
                  </span>
                }
              >
                <div className="flex items-center justify-end gap-1.5">
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => onRestoreClick(item)}
                    className="h-6 px-2 text-[11px] gap-1 hover:bg-primary/10 hover:text-primary hover:border-primary/30 cursor-pointer"
                  >
                    <RotateCcw className="size-3" />
                    {t("common.trash_btn_restore")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => onDeleteClick(item)}
                    className="h-6 px-2 text-[11px] text-destructive hover:bg-destructive/10 gap-1 cursor-pointer"
                  >
                    <Trash2 className="size-3" />
                    {t("common.delete")}
                  </Button>
                </div>
              </PermissionGuard>
            </div>
          );
        },
      },
    ],
    [t, formatDate, onRestoreClick, onDeleteClick]
  );

  return (
    <DataTable
      columns={columns}
      data={items}
      isLoading={loading}
      density="compact"
      stickyHeader
      showPagination
      pageSize={10}
      containerClassName="border-0 rounded-none shadow-none bg-transparent"
      emptyState={{
        icon: (
          <div className="p-4 rounded-full bg-muted/50 text-muted-foreground">
            <Trash2 className="size-8" />
          </div>
        ),
        title: t("common.trash_empty_bin"),
        description: t("common.trash_empty_bin_desc"),
      }}
    />
  );
}
