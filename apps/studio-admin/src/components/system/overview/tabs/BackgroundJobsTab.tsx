import { useMemo, useState } from "react";
import { useRouter } from "@/lib/navigation-compat";
import { cn } from "@/lib/utils";
import {
  Button,
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import {
  Clock,
  Database,
  RefreshCw,
  Shield,
  RotateCcw,
  FolderKanban,
} from "lucide-react";
import type { BackgroundJobItem } from "../recent-operations-types";
import type { FilterPillOption } from "../use-overview-table-controls";
import { OverviewTabToolbar } from "../OverviewTabToolbar";
import { BackgroundJobContextMenu } from "../OverviewContextMenu";
import { useTranslation } from "@k2net/i18n";

interface BackgroundJobsTabProps {
  items: BackgroundJobItem[];
  loading: boolean;
}

function getJobIcon(jobType: string) {
  const lowerType = (jobType ?? "").toLowerCase();
  if (lowerType.includes("martin") || lowerType.includes("tile") || lowerType.includes("mvt"))
    return { emoji: "🔄", Icon: RefreshCw };
  if (lowerType.includes("postgis") || lowerType.includes("spatial") || lowerType.includes("topology"))
    return { emoji: "🗄️", Icon: Database };
  if (lowerType.includes("geojson") || lowerType.includes("odp") || lowerType.includes("import"))
    return { emoji: "📦", Icon: Database };
  if (lowerType.includes("keycloak") || lowerType.includes("iam") || lowerType.includes("realm"))
    return { emoji: "🔐", Icon: Shield };
  if (lowerType.includes("backup") || lowerType.includes("snapshot") || lowerType.includes("db"))
    return { emoji: "💾", Icon: Database };
  return { emoji: "⚙️", Icon: Clock };
}

function getJobStatusBadge(status: string) {
  const s = (status ?? "").toUpperCase();
  if (s === "RUNNING" || s === "IN_PROGRESS") {
    return {
      label: "RUNNING",
      className: "border-amber-500/40 bg-amber-500/10 text-amber-400 animate-pulse",
      dot: "bg-amber-400",
    };
  }
  if (s === "COMPLETED" || s === "SUCCESS") {
    return {
      label: "COMPLETED",
      className: "border-primary/40 bg-primary/10 text-primary",
      dot: "bg-primary",
    };
  }
  if (s === "FAILED" || s === "ERROR") {
    return {
      label: "FAILED",
      className: "border-rose-500/40 bg-rose-500/10 text-rose-400",
      dot: "bg-rose-500",
    };
  }
  return {
    label: s || "IDLE",
    className: "border-border bg-muted/20 text-muted-foreground",
    dot: "bg-muted-foreground",
  };
}

export function BackgroundJobsTab({ items, loading }: BackgroundJobsTabProps) {
  const router = useRouter();
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState("ALL");

  const filterOptions = useMemo<FilterPillOption[]>(() => {
    const runningCount = items.filter((j) => (j.status ?? "").toUpperCase() === "RUNNING").length;
    const completedCount = items.filter(
      (j) => (j.status ?? "").toUpperCase() === "COMPLETED" || (j.status ?? "").toUpperCase() === "SUCCESS"
    ).length;
    const failedCount = items.filter(
      (j) => (j.status ?? "").toUpperCase() === "FAILED" || (j.status ?? "").toUpperCase() === "ERROR"
    ).length;

    return [
      { id: "ALL", label: t("observability.filter_all"), count: items.length },
      { id: "RUNNING", label: t("observability.filter_running"), count: runningCount, badgeVariant: "warning", dotColor: "bg-amber-400" },
      { id: "COMPLETED", label: t("observability.filter_completed"), count: completedCount, badgeVariant: "success", dotColor: "bg-primary" },
      { id: "FAILED", label: t("observability.filter_failed"), count: failedCount, badgeVariant: "critical", dotColor: "bg-rose-500" },
    ];
  }, [items, t]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const s = (item.status ?? "").toUpperCase();
      if (activeFilter === "RUNNING" && s !== "RUNNING" && s !== "IN_PROGRESS") return false;
      if (activeFilter === "COMPLETED" && s !== "COMPLETED" && s !== "SUCCESS") return false;
      if (activeFilter === "FAILED" && s !== "FAILED" && s !== "ERROR") return false;
      if (!q) return true;
      return (
        (item.jobType ?? "").toLowerCase().includes(q) ||
        (item.targetOrg ?? "").toLowerCase().includes(q) ||
        (item.status ?? "").toLowerCase().includes(q) ||
        (item.id ?? "").toLowerCase().includes(q) ||
        (item.duration ?? "").toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, activeFilter]);

  const resetFilters = () => {
    setSearchQuery("");
    setActiveFilter("ALL");
  };

  const columns = useMemo<ColumnDef<BackgroundJobItem, unknown>[]>(
    () => [
      {
        accessorKey: "jobType",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("observability.col_job_name")} />
        ),
        cell: ({ row }) => {
          const job = row.original;
          const { emoji } = getJobIcon(job.jobType);
          return (
            <div className="flex items-center gap-2.5">
              <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted/40 border border-border text-foreground text-xs">
                {emoji}
              </div>
              <div className="min-w-0">
                <span className="font-semibold text-foreground block truncate max-w-[260px] group-hover:text-primary transition-colors">
                  {job.jobType}
                </span>
                <span className="text-[10px] font-mono text-muted-foreground/70 block truncate max-w-[200px]">
                  ID: {job.id} {job.duration ? `• ${job.duration}` : ""}
                </span>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "targetOrg",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("observability.col_target_engine")} />
        ),
        cell: ({ row }) => (
          <span className="text-foreground/90 font-medium text-[11px] truncate block max-w-[200px]">
            {row.original.targetOrg || "Platform Core"}
          </span>
        ),
      },
      {
        accessorKey: "startedAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("observability.col_time")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-muted-foreground whitespace-nowrap">
            {row.original.startedAt || "-"}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("common.status")}
            className="justify-center"
          />
        ),
        cell: ({ row }) => {
          const statusInfo = getJobStatusBadge(row.original.status);
          return (
            <div className="text-center whitespace-nowrap">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold border",
                  statusInfo.className
                )}
              >
                <span className={cn("size-1.5 rounded-full shrink-0", statusInfo.dot)} />
                <span>{statusInfo.label}</span>
              </span>
            </div>
          );
        },
      },
    ],
    [t]
  );

  return (
    <div className="space-y-3">
      <OverviewTabToolbar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder={t("observability.search_jobs_placeholder")}
        filterOptions={filterOptions}
        activeFilter={activeFilter}
        onFilterChange={setActiveFilter}
        totalFilteredCount={filteredItems.length}
        totalCount={items.length}
        onResetFilters={resetFilters}
      />

      <DataTable
        columns={columns}
        data={filteredItems}
        isLoading={loading && items.length === 0}
        skeletonRowCount={5}
        density="compact"
        stickyHeader
        showPagination
        pageSize={10}
        initialSorting={[{ id: "jobType", desc: false }]}
        onRowClick={() => router.push("/observability/scheduler")}
        renderRow={(job, rowEl) => (
          <BackgroundJobContextMenu item={job}>{rowEl}</BackgroundJobContextMenu>
        )}
        emptyState={{
          icon: <FolderKanban className="size-8 text-muted-foreground/40" />,
          title: t("observability.no_jobs_found"),
          description: searchQuery
            ? t("observability.no_jobs_match_query", { query: searchQuery })
            : t("observability.no_jobs_empty_state"),
          action:
            searchQuery || activeFilter !== "ALL" ? (
              <Button
                variant="outline"
                size="xs"
                onClick={resetFilters}
                className="gap-1.5"
              >
                <RotateCcw className="size-3" />
                <span>{t("observability.reset_filter")}</span>
              </Button>
            ) : undefined,
        }}
      />
    </div>
  );
}
