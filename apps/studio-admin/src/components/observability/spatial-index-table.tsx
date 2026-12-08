import React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Badge, DataTable, DataTableColumnHeader } from "@k2net/ui";
import { Check, Copy, Database } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { type SpatialIndex } from "@/hooks/useDbPerformance";

interface SpatialIndexTableProps {
  spatialIndexes: SpatialIndex[];
  loading?: boolean;
}

function CopyDefinitionButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground shrink-0 transition-colors cursor-pointer"
      title={label}
      aria-label={label}
    >
      {copied ? <Check className="size-3 text-primary" /> : <Copy className="size-3" />}
    </button>
  );
}

export function SpatialIndexTable({ spatialIndexes, loading = false }: SpatialIndexTableProps) {
  const { t } = useTranslation();

  const columns = React.useMemo<ColumnDef<SpatialIndex>[]>(
    () => [
      {
        accessorKey: "indexName",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("observability.spatial_index_col_table_index")}
          />
        ),
        cell: ({ row }) => (
          <div className="flex flex-col min-w-0 max-w-[280px]">
            <span
              className="font-mono text-xs font-semibold text-foreground truncate"
              title={row.original.indexName}
            >
              {row.original.indexName}
            </span>
            <span className="font-mono text-[11px] text-muted-foreground truncate">
              {row.original.tableName}
            </span>
          </div>
        ),
      },
      {
        accessorKey: "method",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("observability.spatial_index_col_method")}
          />
        ),
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className="text-[10px] font-mono px-1.5 py-0 h-5 border-border/80 bg-muted/40 text-foreground"
          >
            {row.original.method}
          </Badge>
        ),
      },
      {
        accessorKey: "indexDef",
        header: t("observability.spatial_index_col_definition"),
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5 min-w-0 max-w-[460px]">
            <CopyDefinitionButton
              value={row.original.indexDef}
              label={t("observability.spatial_index_copy_def")}
            />
            <span
              className="font-mono text-[11px] text-muted-foreground truncate"
              title={row.original.indexDef}
            >
              {row.original.indexDef}
            </span>
          </div>
        ),
      },
      {
        accessorKey: "scans",
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader
              column={column}
              title={t("observability.spatial_index_col_scans")}
            />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right font-mono text-xs text-foreground">
            {Number(row.original.scans ?? 0).toLocaleString()}
          </div>
        ),
      },
      {
        accessorKey: "tuplesRead",
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader
              column={column}
              title={t("observability.spatial_index_col_tuples")}
            />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right font-mono text-xs text-muted-foreground">
            {Number(row.original.tuplesRead ?? 0).toLocaleString()}
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("observability.spatial_index_col_status")}
          />
        ),
        cell: ({ row }) =>
          row.original.status === "ACTIVE" ? (
            <Badge className="text-[10px] px-1.5 py-0 h-5 bg-primary/10 text-primary border-primary/20">
              {row.original.status}
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className="text-[10px] px-1.5 py-0 h-5 border-border/80 bg-muted/30 text-muted-foreground"
            >
              {row.original.status}
            </Badge>
          ),
      },
      {
        accessorKey: "sizeBytes",
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader
              column={column}
              title={t("observability.spatial_index_col_size")}
            />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right font-mono text-xs text-muted-foreground">
            {row.original.size}
          </div>
        ),
      },
    ],
    [t]
  );

  return (
    <DataTable
      columns={columns}
      data={spatialIndexes}
      isLoading={loading && spatialIndexes.length === 0}
      density="compact"
      showPagination={spatialIndexes.length > 20}
      pageSize={20}
      containerClassName="border-0 rounded-none shadow-none bg-transparent"
      emptyState={{
        icon: <Database className="size-8 text-muted-foreground/50" />,
        title: t("observability.spatial_index_empty"),
        description: t("observability.spatial_index_empty_sub"),
      }}
    />
  );
}
