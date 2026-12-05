import { useMemo, useState } from "react";
import { useRouter } from "@/lib/navigation-compat";
import { cn } from "@/lib/utils";
import {
  Button,
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import { RotateCcw, FolderKanban } from "lucide-react";
import type { BillingEventItem } from "../recent-operations-types";
import type { FilterPillOption } from "../use-overview-table-controls";
import { OverviewTabToolbar } from "../OverviewTabToolbar";
import { BillingEventContextMenu } from "../OverviewContextMenu";
import { useTranslation } from "@k2net/i18n";

interface BillingEventsTabProps {
  items: BillingEventItem[];
  loading: boolean;
}

function getStatusMeta(status: string): { label: string; className: string; dot: string } {
  const s = (status ?? "").toUpperCase();
  if (s === "TRIAL")
    return {
      label: "TRIAL",
      dot: "bg-amber-400",
      className: "border-amber-500/30 bg-amber-500/10 text-amber-400",
    };
  if (s === "PAID" || s === "ACTIVE")
    return {
      label: "ACTIVE",
      dot: "bg-primary animate-pulse",
      className: "border-primary/30 bg-primary/10 text-primary",
    };
  if (s === "OVERDUE")
    return {
      label: "OVERDUE",
      dot: "bg-rose-500",
      className: "border-rose-500/30 bg-rose-500/10 text-rose-400",
    };
  return {
    label: s || "UNKNOWN",
    dot: "bg-muted-foreground",
    className: "border-border/60 bg-muted/20 text-muted-foreground",
  };
}

function getPlanBadge(plan: string) {
  const p = (plan ?? "").toUpperCase();
  if (p === "ENTERPRISE")
    return "border-purple-500/30 bg-purple-500/15 text-purple-400";
  if (p === "PRO" || p === "PROFESSIONAL")
    return "border-primary/30 bg-primary/15 text-primary";
  if (p === "STARTER")
    return "border-sky-500/30 bg-sky-500/15 text-sky-400";
  return "border-border bg-muted text-muted-foreground";
}

export function BillingEventsTab({ items, loading }: BillingEventsTabProps) {
  const router = useRouter();
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState("ALL");

  const filterOptions = useMemo<FilterPillOption[]>(() => {
    const activeCount = items.filter(
      (b) => (b.status ?? "").toUpperCase() === "ACTIVE" || (b.status ?? "").toUpperCase() === "PAID"
    ).length;
    const trialCount = items.filter((b) => (b.status ?? "").toUpperCase() === "TRIAL").length;
    const overdueCount = items.filter((b) => (b.status ?? "").toUpperCase() === "OVERDUE").length;

    return [
      { id: "ALL", label: t("observability.filter_all"), count: items.length },
      { id: "ACTIVE", label: t("observability.filter_active"), count: activeCount, badgeVariant: "success", dotColor: "bg-primary" },
      { id: "TRIAL", label: t("observability.filter_trial"), count: trialCount, badgeVariant: "warning", dotColor: "bg-amber-400" },
      { id: "OVERDUE", label: t("observability.filter_overdue"), count: overdueCount, badgeVariant: "critical", dotColor: "bg-rose-500" },
    ];
  }, [items, t]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const s = (item.status ?? "").toUpperCase();
      if (activeFilter === "ACTIVE" && s !== "ACTIVE" && s !== "PAID") return false;
      if (activeFilter === "TRIAL" && s !== "TRIAL") return false;
      if (activeFilter === "OVERDUE" && s !== "OVERDUE") return false;
      if (!q) return true;
      return (
        (item.orgName ?? "").toLowerCase().includes(q) ||
        (item.orgSlug ?? "").toLowerCase().includes(q) ||
        (item.planName ?? "").toLowerCase().includes(q) ||
        (item.amount ?? "").toLowerCase().includes(q) ||
        (item.status ?? "").toLowerCase().includes(q) ||
        (item.eventLabel ?? "").toLowerCase().includes(q) ||
        (item.timestamp ?? "").toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, activeFilter]);

  const resetFilters = () => {
    setSearchQuery("");
    setActiveFilter("ALL");
  };

  const columns = useMemo<ColumnDef<BillingEventItem, unknown>[]>(
    () => [
      {
        accessorKey: "orgName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("observability.col_org_isp")} />
        ),
        cell: ({ row }) => {
          const evt = row.original;
          return (
            <div className="flex items-center gap-2.5">
              <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted/40 border border-border font-bold text-foreground text-xs uppercase">
                {evt.orgName?.charAt(0) || "O"}
              </div>
              <div className="min-w-0">
                <span className="font-semibold text-foreground block truncate max-w-[200px] group-hover:text-primary transition-colors">
                  {evt.orgName}
                </span>
                <span className="text-[10px] font-mono text-muted-foreground/70 block truncate max-w-[180px]">
                  {evt.eventLabel || evt.orgSlug}
                </span>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "planName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("observability.col_plan_tier")} />
        ),
        cell: ({ row }) => (
          <span
            className={cn(
              "inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold border uppercase tracking-wider",
              getPlanBadge(row.original.planName)
            )}
          >
            {row.original.planName || "PRO"}
          </span>
        ),
      },
      {
        accessorKey: "amount",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("observability.col_amount")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-foreground font-semibold text-[11px] block">
            {row.original.amount}
          </span>
        ),
      },
      {
        accessorKey: "timestamp",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("observability.col_time")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-muted-foreground font-medium whitespace-nowrap">
            {row.original.timestamp || "-"}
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
          const statusMeta = getStatusMeta(row.original.status);
          return (
            <div className="text-center whitespace-nowrap">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold border",
                  statusMeta.className
                )}
              >
                <span className={cn("size-1.5 rounded-full shrink-0", statusMeta.dot)} />
                <span>{statusMeta.label}</span>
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
        searchPlaceholder={t("observability.search_billing_placeholder")}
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
        initialSorting={[{ id: "orgName", desc: false }]}
        onRowClick={() => router.push("/organizations")}
        renderRow={(evt, rowEl) => (
          <BillingEventContextMenu item={evt}>{rowEl}</BillingEventContextMenu>
        )}
        emptyState={{
          icon: <FolderKanban className="size-8 text-muted-foreground/40" />,
          title: t("observability.no_events_found"),
          description: searchQuery
            ? t("observability.no_events_match_query", { query: searchQuery })
            : t("observability.no_events_empty_state"),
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
