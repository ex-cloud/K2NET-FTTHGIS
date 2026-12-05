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
import type { OrganizationItem } from "../recent-operations-types";
import type { FilterPillOption } from "../use-overview-table-controls";
import { OverviewTabToolbar } from "../OverviewTabToolbar";
import { OrganizationContextMenu } from "@/components/organizations/OrganizationContextMenu";
import { enrichOrganization, type OrganizationStatus } from "@/components/organizations/types";
import { useTranslation } from "@k2net/i18n";

interface OrganizationsTabProps {
  items: OrganizationItem[];
  loading: boolean;
}

function getPlanBadgeStyle(tier: string): string {
  const t = (tier ?? "").toUpperCase();
  if (t === "ENTERPRISE")
    return "border-amber-500/40 bg-amber-500/10 text-amber-400";
  if (t === "PRO" || t === "PROFESSIONAL")
    return "border-primary/40 bg-primary/10 text-primary";
  if (t === "STARTER")
    return "border-sky-400/40 bg-sky-400/10 text-sky-400";
  if (t === "FREE")
    return "border-muted-foreground/25 bg-muted/20 text-muted-foreground";
  return "border-border bg-card/40 text-muted-foreground";
}

function getStatusDisplay(status: string, isTrial: boolean) {
  if (isTrial || (status ?? "").toUpperCase() === "TRIAL")
    return {
      dot: "bg-amber-400",
      label: "TRIAL",
      color: "text-amber-400",
      badge: "border-amber-500/30 bg-amber-500/10 text-amber-400",
    };
  const s = (status ?? "").toUpperCase();
  if (s === "ACTIVE")
    return {
      dot: "bg-primary animate-pulse shadow-[0_0_5px_hsl(var(--primary)/0.8)]",
      label: "ACTIVE",
      color: "text-primary",
      badge: "border-primary/30 bg-primary/10 text-primary",
    };
  if (s === "OVERDUE" || s === "TRIAL_EXPIRED")
    return {
      dot: "bg-rose-500",
      label: s,
      color: "text-rose-400",
      badge: "border-rose-500/30 bg-rose-500/10 text-rose-400",
    };
  if (s === "SUSPENDED")
    return {
      dot: "bg-muted-foreground",
      label: "SUSPENDED",
      color: "text-muted-foreground",
      badge: "border-border bg-muted/20 text-muted-foreground",
    };
  return {
    dot: "bg-muted-foreground",
    label: s || "UNKNOWN",
    color: "text-muted-foreground",
    badge: "border-border bg-muted/20 text-muted-foreground",
  };
}

export function OrganizationsTab({ items, loading }: OrganizationsTabProps) {
  const router = useRouter();
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState("ALL");

  const filterOptions = useMemo<FilterPillOption[]>(() => {
    const activeCount = items.filter((o) => (o.status ?? "").toUpperCase() === "ACTIVE" && !o.isTrial).length;
    const trialCount = items.filter((o) => o.isTrial || (o.status ?? "").toUpperCase() === "TRIAL").length;
    const overdueCount = items.filter((o) => {
      const s = (o.status ?? "").toUpperCase();
      return s === "OVERDUE" || s === "SUSPENDED" || s === "TRIAL_EXPIRED";
    }).length;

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
      if (activeFilter === "ACTIVE" && !(s === "ACTIVE" && !item.isTrial)) return false;
      if (activeFilter === "TRIAL" && !(item.isTrial || s === "TRIAL")) return false;
      if (activeFilter === "OVERDUE" && s !== "OVERDUE" && s !== "SUSPENDED" && s !== "TRIAL_EXPIRED") return false;
      if (!q) return true;
      return (
        (item.name ?? "").toLowerCase().includes(q) ||
        (item.slug ?? "").toLowerCase().includes(q) ||
        (item.planTier ?? "").toLowerCase().includes(q) ||
        (item.status ?? "").toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, activeFilter]);

  const resetFilters = () => {
    setSearchQuery("");
    setActiveFilter("ALL");
  };

  const columns = useMemo<ColumnDef<OrganizationItem, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("observability.col_org_isp")} />
        ),
        cell: ({ row }) => {
          const org = row.original;
          return (
            <div className="flex items-center gap-2.5">
              <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 border border-primary/20 font-bold text-primary text-xs uppercase">
                {org.name?.charAt(0) || "O"}
              </div>
              <div className="min-w-0">
                <span className="font-semibold text-foreground block truncate max-w-[240px] group-hover:text-primary transition-colors">
                  {org.name}
                </span>
                <span className="text-[10px] font-mono text-muted-foreground/70 block truncate max-w-[200px]">
                  {org.slug}
                </span>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "planTier",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("observability.col_plan_tier")} />
        ),
        cell: ({ row }) => (
          <span
            className={cn(
              "inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold border uppercase tracking-wider",
              getPlanBadgeStyle(row.original.planTier)
            )}
          >
            {row.original.planTier || "PRO"}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("observability.col_subscription_status")}
            className="justify-center"
          />
        ),
        cell: ({ row }) => {
          const statusInfo = getStatusDisplay(row.original.status, row.original.isTrial);
          return (
            <div className="text-center whitespace-nowrap">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold border",
                  statusInfo.badge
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
        searchPlaceholder={t("observability.search_orgs_placeholder")}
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
        initialSorting={[{ id: "name", desc: false }]}
        onRowClick={(org) => router.push(org.id ? `/organizations/${org.id}` : `/organizations`)}
        renderRow={(org, rowEl) => {
          const enrichedOrg = enrichOrganization({
            id: org.id,
            name: org.name,
            slug: org.slug,
            status: (org.status as OrganizationStatus) || "ACTIVE",
            subscriptionPlan: { name: org.planTier },
            trialExpiresAt: org.isTrial ? new Date(Date.now() + 7 * 86400000).toISOString() : undefined,
          });
          return (
            <OrganizationContextMenu
              organization={enrichedOrg}
              onViewDetail={(o) => router.push(o.id ? `/organizations/${o.id}` : `/organizations`)}
            >
              {rowEl}
            </OrganizationContextMenu>
          );
        }}
        emptyState={{
          icon: <FolderKanban className="size-8 text-muted-foreground/40" />,
          title: t("observability.no_orgs_found"),
          description: searchQuery
            ? t("observability.no_orgs_match_query", { query: searchQuery })
            : t("observability.no_orgs_empty_state"),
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
