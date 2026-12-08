import React from "react";
import {
  Copy,
  Check,
  User,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  Database,
} from "lucide-react";
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  createColumnHelper,
  flexRender,
  type SortingState,
  type Header,
} from "@tanstack/react-table";
import {
  Badge,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { type SlowQuery } from "@/hooks/useDbPerformance";

interface QueryPerformanceTableProps {
  data: SlowQuery[];
  loading?: boolean;
  onSelectQuery: (query: SlowQuery) => void;
  onCopy: (text: string, idx: number) => void;
  copiedIdx: number | null;
}

const columnHelper = createColumnHelper<SlowQuery>();

function formatLatencyMs(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  if (ms >= 10) return `${ms.toFixed(0)}ms`;
  if (ms >= 1) return `${ms.toFixed(1)}ms`;
  return `${ms.toFixed(2)}ms`;
}

function formatCategoryLabel(category?: string): string {
  switch (category) {
    case "SPATIAL_GIS":
      return "SPATIAL GIS";
    case "MATERIALIZED_VIEW":
      return "MAT VIEW";
    case "IDENTITY_IAM":
      return "IDENTITY";
    case "BILLING_LICENSE":
      return "BILLING";
    case "SYSTEM_CATALOG":
      return "SYS CATALOG";
    default:
      return "CORE API";
  }
}

function buildColumns(
  t: (key: string) => string,
  copiedIdx: number | null,
  onCopy: (text: string, idx: number) => void,
  onSelectQuery: (query: SlowQuery) => void
) {
  return [
    columnHelper.accessor("query", {
      header: () => t("observability.query_perf_col_query"),
      cell: (info) => {
        const queryText = info.getValue();
        const rowIdx = info.row.index;
        return (
          <div className="min-w-0 flex items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCopy(queryText, rowIdx);
              }}
              className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground shrink-0 transition-colors cursor-pointer"
              title={t("observability.copy")}
            >
              {copiedIdx === rowIdx ? (
                <Check className="h-3 w-3 text-primary" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </button>
            <p
              onClick={() => onSelectQuery(info.row.original)}
              className="text-xs font-mono text-foreground hover:text-primary font-medium truncate cursor-pointer hover:underline select-all flex-1"
              title={queryText}
            >
              {queryText}
            </p>
          </div>
        );
      },
    }),
    columnHelper.accessor("totalTimePercent", {
      header: () => t("observability.query_perf_col_time_consumed"),
      cell: (info) => {
        const percent = info.getValue() ?? 0;
        const totalMs = info.row.original.totalTimeMs;
        return (
          <div className="flex flex-col gap-1 items-end w-full">
            <div className="flex items-center justify-end gap-1.5 text-xs font-mono text-foreground font-medium">
              <span className="font-semibold text-foreground">
                {percent.toFixed(1)}%
              </span>
              <span className="text-[10px] text-muted-foreground">/</span>
              <span className="text-[10px] text-muted-foreground">
                {formatLatencyMs(totalMs)}
              </span>
            </div>
            <div className="h-1.5 w-full bg-muted/40 rounded-full overflow-hidden">
              <div
                className="h-full bg-foreground/60 rounded-full transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(percent, 1))}%` }}
              />
            </div>
          </div>
        );
      },
    }),
    columnHelper.accessor("calls", {
      header: () => t("observability.query_perf_col_calls"),
      cell: (info) => (
        <span className="block text-xs font-mono text-muted-foreground text-right select-all">
          {info.getValue().toLocaleString()}
        </span>
      ),
    }),
    columnHelper.accessor("maxTimeMs", {
      header: () => t("observability.query_perf_col_max_time"),
      cell: (info) => (
        <span className="block text-xs font-mono text-muted-foreground text-right select-all">
          {formatLatencyMs(info.getValue())}
        </span>
      ),
    }),
    columnHelper.accessor("meanTimeMs", {
      header: () => t("observability.query_perf_col_mean_time"),
      cell: (info) => {
        const val = info.getValue();
        return (
          <span
            className={`block text-xs font-mono font-semibold text-right ${
              val > 200
                ? "text-destructive"
                : val > 50
                  ? "text-foreground underline decoration-dotted underline-offset-2"
                  : "text-foreground"
            }`}
          >
            {formatLatencyMs(val)}
          </span>
        );
      },
    }),
    columnHelper.accessor("minTimeMs", {
      header: () => t("observability.query_perf_col_min_time"),
      cell: (info) => (
        <span className="block text-xs font-mono text-muted-foreground text-right select-all">
          {formatLatencyMs(info.getValue())}
        </span>
      ),
    }),
    columnHelper.accessor("rows", {
      header: () => t("observability.query_perf_col_rows"),
      cell: (info) => (
        <span className="block text-xs font-mono text-muted-foreground text-right select-all">
          {info.getValue().toLocaleString()}
        </span>
      ),
    }),
    columnHelper.accessor("cacheHitRate", {
      header: () => t("observability.query_perf_col_cache_hit"),
      cell: (info) => {
        const val = info.getValue();
        return (
          <span
            className={`block text-xs font-mono text-right select-all font-medium ${
              val < 95 ? "text-destructive" : "text-primary/80"
            }`}
          >
            {val.toFixed(2)}%
          </span>
        );
      },
    }),
    columnHelper.accessor("role", {
      header: () => t("observability.query_perf_col_role"),
      cell: (info) => (
        <span className="inline-flex items-center gap-1 text-xs font-mono text-muted-foreground text-right select-all justify-end w-full">
          <span className="truncate">{info.getValue()}</span>
          <User className="h-3 w-3 text-muted-foreground/40 shrink-0" />
        </span>
      ),
    }),
    columnHelper.accessor("category", {
      header: () => t("observability.query_perf_col_category"),
      cell: (info) => (
        <div className="flex justify-end">
          <Badge
            variant="outline"
            className="text-[10px] font-mono px-1.5 py-0 h-5 border-border/80 bg-muted/40 text-muted-foreground"
          >
            {formatCategoryLabel(info.getValue())}
          </Badge>
        </div>
      ),
    }),
  ];
}

const RIGHT_ALIGNED_COLUMNS = new Set([
  "totalTimePercent",
  "calls",
  "maxTimeMs",
  "meanTimeMs",
  "minTimeMs",
  "rows",
  "cacheHitRate",
  "role",
  "category",
]);

function TableHeaderCell({ header }: { header: Header<SlowQuery, unknown> }) {
  if (header.isPlaceholder) return <div key={header.id} />;

  const canSort = header.column.getCanSort();
  const isSorted = header.column.getIsSorted();
  const isRightAligned = RIGHT_ALIGNED_COLUMNS.has(header.column.id);

  return (
    <div
      className={`min-w-0 px-4 py-2.5 flex items-center ${
        isRightAligned ? "justify-end text-right" : "justify-start text-left"
      }`}
    >
      {canSort ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex items-center gap-1 hover:text-foreground transition-colors outline-hidden select-none py-1 px-1.5 -mx-1.5 rounded hover:bg-muted/40 font-medium cursor-pointer"
            >
              <span>
                {flexRender(header.column.columnDef.header, header.getContext())}
              </span>
              <span className="flex items-center">
                {isSorted === "asc" ? (
                  <ArrowUp className="h-3 w-3 text-primary shrink-0" />
                ) : isSorted === "desc" ? (
                  <ArrowDown className="h-3 w-3 text-primary shrink-0" />
                ) : (
                  <ChevronDown className="h-3 w-3 opacity-40 shrink-0 hover:opacity-100" />
                )}
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align={isRightAligned ? "end" : "start"}
            className="bg-popover border border-border shadow-xl rounded-lg p-1 min-w-32 z-50"
          >
            <DropdownMenuItem
              onClick={() => header.column.toggleSorting(false)}
              className="flex items-center gap-2 text-xs py-1.5 px-2 rounded-sm cursor-pointer hover:bg-muted/50 text-foreground focus:bg-accent focus:text-accent-foreground"
            >
              <ArrowUp className="h-3.5 w-3.5 text-muted-foreground" />
              <span>ASC</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => header.column.toggleSorting(true)}
              className="flex items-center gap-2 text-xs py-1.5 px-2 rounded-sm cursor-pointer hover:bg-muted/50 text-foreground focus:bg-accent focus:text-accent-foreground"
            >
              <ArrowDown className="h-3.5 w-3.5 text-muted-foreground" />
              <span>DESC</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <span>
          {flexRender(header.column.columnDef.header, header.getContext())}
        </span>
      )}
    </div>
  );
}

function SkeletonRows() {
  return (
    <>
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={`skeleton-${i}`}
          className="grid grid-cols-[360px_170px_80px_85px_90px_85px_95px_100px_105px_115px] items-stretch border-b border-border/40 divide-x divide-border/30 animate-pulse bg-background/30"
        >
          <div className="min-w-0 px-4 py-4 flex items-center">
            <div className="h-3.5 bg-muted/60 rounded w-[60%]" />
          </div>
          <div className="min-w-0 px-4 py-4 flex items-center">
            <div className="h-3.5 bg-muted/60 rounded w-28" />
          </div>
          <div className="min-w-0 px-4 py-4 flex items-center justify-end">
            <div className="h-3.5 bg-muted/60 rounded w-10" />
          </div>
          <div className="min-w-0 px-4 py-4 flex items-center justify-end">
            <div className="h-3.5 bg-muted/60 rounded w-12" />
          </div>
          <div className="min-w-0 px-4 py-4 flex items-center justify-end">
            <div className="h-3.5 bg-muted/60 rounded w-12" />
          </div>
          <div className="min-w-0 px-4 py-4 flex items-center justify-end">
            <div className="h-3.5 bg-muted/60 rounded w-12" />
          </div>
          <div className="min-w-0 px-4 py-4 flex items-center justify-end">
            <div className="h-3.5 bg-muted/60 rounded w-14" />
          </div>
          <div className="min-w-0 px-4 py-4 flex items-center justify-end">
            <div className="h-3.5 bg-muted/60 rounded w-12" />
          </div>
          <div className="min-w-0 px-4 py-4 flex items-center justify-end">
            <div className="h-3.5 bg-muted/60 rounded w-14" />
          </div>
          <div className="min-w-0 px-4 py-4 flex items-center justify-end">
            <div className="h-3.5 bg-muted/60 rounded w-16" />
          </div>
        </div>
      ))}
    </>
  );
}

export function QueryPerformanceTable({
  data,
  loading = false,
  onSelectQuery,
  onCopy,
  copiedIdx,
}: QueryPerformanceTableProps) {
  const { t } = useTranslation();

  const columns = React.useMemo(
    () => buildColumns(t, copiedIdx, onCopy, onSelectQuery),
    [t, copiedIdx, onCopy, onSelectQuery]
  );

  const [sorting, setSorting] = React.useState<SortingState>([]);

  const table = useReactTable({
    data,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <div className="min-w-[1285px] flex flex-col">
      <div className="sticky top-0 z-20 bg-background/95 backdrop-blur-md grid grid-cols-[360px_170px_80px_85px_90px_85px_95px_100px_105px_115px] border-b border-border items-stretch divide-x divide-border/40 text-[11px] font-semibold text-muted-foreground/80 shadow-xs">
        {table.getFlatHeaders().map((header) => (
          <TableHeaderCell key={header.id} header={header} />
        ))}
      </div>

      <div className="divide-y divide-border/40">
        {loading && data.length === 0 ? (
          <SkeletonRows />
        ) : data.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-14 text-center px-4">
            <Database className="size-8 text-muted-foreground/40 mb-3" />
            <p className="text-sm font-medium text-foreground">
              {t("observability.query_perf_empty_queries")}
            </p>
            <p className="text-xs text-muted-foreground mt-1 max-w-md">
              {t("observability.query_perf_empty_queries_sub")}
            </p>
          </div>
        ) : (
          table.getRowModel().rows.map((row) => (
            <div
              key={row.id}
              className="grid grid-cols-[360px_170px_80px_85px_90px_85px_95px_100px_105px_115px] items-stretch hover:bg-muted/10 transition-colors border-b border-border/40 divide-x divide-border/30 group/row bg-background/20"
            >
              {row.getVisibleCells().map((cell) => {
                const isRightAligned = RIGHT_ALIGNED_COLUMNS.has(cell.column.id);
                return (
                  <div
                    key={cell.id}
                    className={`min-w-0 px-4 py-3 flex items-center ${
                      isRightAligned ? "justify-end" : "justify-start"
                    }`}
                  >
                    <div className="w-full min-w-0">
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext()
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
