import * as React from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  DataTable,
  DataTableColumnHeader,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  RichKpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { AlertTriangle, Link2, MapPin, Signal, Users } from "lucide-react";
import { apiClient } from "../../../lib/api-client";
import { getInventoryStatusBadgeVariant } from "../../../components/inventory/InventorySharedParts";

interface SubscriberItem {
  id: string;
  code: string;
  name?: string;
  phone?: string;
  address?: string;
  status?: string;
  healthStatus?: string;
  odpCode?: string;
  projectId?: string;
}

type StatusFilter = "ALL" | "ACTIVE" | "ONLINE" | "INACTIVE" | "OFFLINE";

export function SubscribersListPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const { data: subscriberData, isLoading, isFetching, refetch } = useQuery<
    { content: SubscriberItem[] } | SubscriberItem[]
  >({
    queryKey: ["project-subscribers", projectId],
    queryFn: async () => {
      const projParam = projectId ? `&projectId=${encodeURIComponent(projectId)}` : "";
      return apiClient<{ content: SubscriberItem[] } | SubscriberItem[]>(
        `/api/v1/network/customers?size=100${projParam}`
      );
    },
    staleTime: 30 * 1000,
  });

  const subscribers = React.useMemo<SubscriberItem[]>(() => {
    if (!subscriberData) return [];
    if (Array.isArray(subscriberData)) return subscriberData;
    return Array.isArray(subscriberData.content) ? subscriberData.content : [];
  }, [subscriberData]);

  const filteredSubscribers = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return subscribers.filter((item) => {
      if (statusFilter !== "ALL" && (item.status || "").toUpperCase() !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (item.code || "").toLowerCase().includes(q) ||
        (item.name || "").toLowerCase().includes(q) ||
        (item.odpCode || "").toLowerCase().includes(q) ||
        (item.phone || "").toLowerCase().includes(q) ||
        (item.address || "").toLowerCase().includes(q)
      );
    });
  }, [subscribers, searchQuery, statusFilter]);

  const stats = React.useMemo(() => {
    const total = subscribers.length;
    const active = subscribers.filter((s) => {
      const st = (s.status || "").toUpperCase();
      return st === "ACTIVE" || st === "ONLINE";
    }).length;
    const linked = subscribers.filter((s) => Boolean(s.odpCode)).length;
    const unlinked = subscribers.filter((s) => {
      const st = (s.status || "").toUpperCase();
      return !s.odpCode || st === "OFFLINE" || st === "INACTIVE";
    }).length;
    return { total, active, linked, unlinked };
  }, [subscribers]);

  const handleViewMap = React.useCallback(
    (item: SubscriberItem) => {
      if (!projectId) return;
      navigate({
        to: "/project/$projectId/infrastructure/topology",
        params: { projectId },
        search: { focus: item.code } as Record<string, string>,
      });
    },
    [navigate, projectId]
  );

  const columns = React.useMemo<ColumnDef<SubscriberItem>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.customer_name")} />
        ),
        cell: ({ row }) => (
          <div className="min-w-0">
            <span className="text-xs font-semibold text-foreground block truncate">
              {row.original.name || t("inventory.default_name")}
            </span>
            {row.original.phone && (
              <span className="font-mono text-[11px] text-muted-foreground block truncate">
                {row.original.phone}
              </span>
            )}
          </div>
        ),
      },
      {
        accessorKey: "code",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.customer_id")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground">{row.original.code}</span>
        ),
      },
      {
        accessorKey: "odpCode",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.odp_code")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground">
            {row.original.odpCode || t("inventory.not_connected")}
          </span>
        ),
      },
      {
        accessorKey: "address",
        header: () => <span>{t("inventory.address")}</span>,
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground max-w-[240px] truncate block">
            {row.original.address || "—"}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("common.status")} />
        ),
        cell: ({ row }) => (
          <Badge
            variant={getInventoryStatusBadgeVariant(row.original.status)}
            className="text-[10px] font-mono uppercase gap-1"
          >
            <Signal className="size-3" />
            {row.original.status || "ACTIVE"}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) => (
          <div className="flex items-center justify-end">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => handleViewMap(row.original)}
              className="gap-1"
            >
              <MapPin className="size-3" />
              {t("inventory.view_on_map")}
            </Button>
          </div>
        ),
      },
    ],
    [handleViewMap, t]
  );

  const hasActiveFilters = Boolean(searchQuery.trim()) || statusFilter !== "ALL";

  return (
    <EnterpriseCommandCenterShell
      icon={<Users className="size-5" />}
      title={t("inventory.customer_title")}
      description={t("inventory.customer_subtitle")}
      compactView={compactView}
      metaChips={[
        { label: t("inventory.inv_customer_kpi_active"), count: stats.active },
        { label: t("inventory.inv_customer_kpi_total"), count: stats.total, variant: "muted" },
      ]}
      kpiGrid={
        <EnterpriseKpiGrid columns={4}>
          <RichKpiCard
            title={t("inventory.inv_customer_kpi_total")}
            value={isLoading ? "..." : stats.total}
            description={t("inventory.inv_customer_kpi_total_sub")}
            icon={<Users className="size-3.5" />}
          />
          <RichKpiCard
            title={t("inventory.inv_customer_kpi_active")}
            value={isLoading ? "..." : stats.active}
            description={t("inventory.inv_customer_kpi_active_sub")}
            icon={<Signal className="size-3.5" />}
          />
          <RichKpiCard
            title={t("inventory.inv_customer_kpi_connected_odp")}
            value={isLoading ? "..." : stats.linked}
            description={t("inventory.inv_customer_kpi_connected_odp_sub")}
            icon={<Link2 className="size-3.5" />}
          />
          <RichKpiCard
            title={t("inventory.inv_customer_kpi_unlinked")}
            value={isLoading ? "..." : stats.unlinked}
            description={t("inventory.inv_customer_kpi_unlinked_sub")}
            icon={<AlertTriangle className="size-3.5" />}
          />
        </EnterpriseKpiGrid>
      }
      toolbar={
        <EnterpriseToolbar
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t("inventory.inv_customer_search_placeholder")}
          clearSearchLabel={t("common.clear_search")}
          hasActiveFilters={hasActiveFilters}
          onResetFilters={() => {
            setSearchQuery("");
            setStatusFilter("ALL");
          }}
          resetLabel={t("common.reset")}
          compactView={compactView}
          onToggleCompactView={() => setCompactView((prev) => !prev)}
          compactViewLabel={
            compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
          }
          onRefresh={() => void refetch()}
          isRefreshing={isFetching}
          refreshLabel={t("common.refresh")}
          filters={
            <Select
              value={statusFilter}
              onValueChange={(v) => setStatusFilter(v as StatusFilter)}
            >
              <SelectTrigger className="h-7 w-[140px] text-xs bg-card border-border/80">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-popover border-border text-foreground text-xs">
                <SelectItem value="ALL">{t("inventory.core_all_statuses")}</SelectItem>
                <SelectItem value="ACTIVE">{t("inventory.core_status_active")}</SelectItem>
                <SelectItem value="ONLINE">{t("inventory.inv_status_online")}</SelectItem>
                <SelectItem value="INACTIVE">{t("inventory.inv_status_inactive")}</SelectItem>
                <SelectItem value="OFFLINE">{t("inventory.core_status_offline")}</SelectItem>
              </SelectContent>
            </Select>
          }
        />
      }
    >
      <DataTable
        columns={columns}
        data={filteredSubscribers}
        isLoading={isLoading}
        density="compact"
        showPagination={filteredSubscribers.length > 15}
        pageSize={15}
        containerClassName="border-0 rounded-none shadow-none bg-transparent"
        emptyState={{
          icon: <Users className="size-6 text-muted-foreground/60" />,
          title: t("common.no_results"),
          description: t("inventory.customer_subtitle"),
        }}
      />
    </EnterpriseCommandCenterShell>
  );
}
