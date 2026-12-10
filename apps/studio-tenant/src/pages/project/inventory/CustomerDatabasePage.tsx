import * as React from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { AlertTriangle, Link2, MapPin, Pencil, Plus, Signal, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { networkApi } from "../../../lib/api/network";
import { usePermissions } from "../../../hooks/use-permissions";
import { AssetDialog } from "../../../components/inventory/AssetDialogs";
import {
  InventoryDeleteDialog,
  getInventoryStatusBadgeVariant,
} from "../../../components/inventory/InventorySharedParts";

interface CustomerRecord {
  id: string;
  code: string;
  name?: string;
  phone?: string;
  address?: string;
  status?: string;
  healthStatus?: string;
  odpId?: string;
  odpCode?: string;
  splitterPortNumber?: number;
  projectId?: string;
  lat?: number;
  lng?: number;
}

type StatusFilter = "ALL" | "ACTIVE" | "ONLINE" | "INACTIVE" | "OFFLINE";

export function CustomerDatabasePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canManage = canAccess("network.manage");
  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [addModalOpen, setAddModalOpen] = React.useState(false);
  const [editTarget, setEditTarget] = React.useState<CustomerRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<CustomerRecord | null>(null);

  const { data: customerData, isLoading, isFetching, refetch } = useQuery<
    { content: CustomerRecord[] } | CustomerRecord[]
  >({
    queryKey: ["project-customers", projectId],
    queryFn: async () => {
      const projParam = projectId ? `&projectId=${encodeURIComponent(projectId)}` : "";
      return apiClient<{ content: CustomerRecord[] } | CustomerRecord[]>(
        `/api/v1/network/customers?size=100${projParam}`
      );
    },
    staleTime: 30 * 1000,
  });

  const customers = React.useMemo<CustomerRecord[]>(() => {
    if (!customerData) return [];
    if (Array.isArray(customerData)) return customerData;
    return Array.isArray(customerData.content) ? customerData.content : [];
  }, [customerData]);

  const filteredCustomers = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers.filter((item) => {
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
  }, [customers, searchQuery, statusFilter]);

  const stats = React.useMemo(() => {
    const total = customers.length;
    const active = customers.filter((c) => {
      const s = (c.status || "").toUpperCase();
      return s === "ACTIVE" || s === "ONLINE";
    }).length;
    const connectedOdp = customers.filter((c) => Boolean(c.odpCode)).length;
    const unlinked = customers.filter((c) => {
      const s = (c.status || "").toUpperCase();
      return !c.odpCode || s === "OFFLINE" || s === "INACTIVE";
    }).length;
    return { total, active, connectedOdp, unlinked };
  }, [customers]);

  const deleteMutation = useMutation({
    mutationFn: async (item: CustomerRecord) => {
      await networkApi.deleteAsset("CUSTOMER", item.id, "Removed from Subscriber Database", projectId);
      return item;
    },
    onSuccess: (item) => {
      toast.success(t("inventory.inv_asset_deleted", { code: item.code }));
      setDeleteTarget(null);
      queryClient.invalidateQueries({ queryKey: ["project-customers", projectId] });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const handleViewMap = React.useCallback(
    (item: CustomerRecord) => {
      if (!projectId) return;
      navigate({
        to: "/project/$projectId/infrastructure/topology",
        params: { projectId },
        search: { focus: item.code } as Record<string, string>,
      });
    },
    [navigate, projectId]
  );

  const columns = React.useMemo<ColumnDef<CustomerRecord>[]>(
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
            <span className="font-mono text-[11px] text-muted-foreground block truncate">
              {row.original.code}
            </span>
          </div>
        ),
      },
      {
        accessorKey: "odpCode",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.odp_port")} />
        ),
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <span className="font-mono text-xs text-foreground block">
              {row.original.odpCode || t("inventory.not_connected")}
            </span>
            {row.original.splitterPortNumber ? (
              <Badge variant="outline" className="text-[9px] font-mono">
                {t("inventory.splitter_port_badge", { port: row.original.splitterPortNumber })}
              </Badge>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "phone",
        header: () => <span>{t("inventory.inv_contact")}</span>,
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground">
            {row.original.phone || "—"}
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
          <div className="flex items-center justify-end gap-1">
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
            {canManage && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    setEditTarget(row.original);
                    setAddModalOpen(true);
                  }}
                  aria-label={t("inventory.action_edit")}
                >
                  <Pencil className="size-3" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => setDeleteTarget(row.original)}
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive border-border"
                  aria-label={t("common.delete")}
                >
                  <Trash2 className="size-3" />
                </Button>
              </>
            )}
          </div>
        ),
      },
    ],
    [canManage, handleViewMap, t]
  );

  const addButton = canManage ? (
    <Button size="sm" onClick={() => setAddModalOpen(true)} className="gap-1.5">
      <Plus className="size-3.5" />
      <span>{t("inventory.add_customer")}</span>
    </Button>
  ) : undefined;

  const hasActiveFilters = Boolean(searchQuery.trim()) || statusFilter !== "ALL";

  return (
    <>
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
              value={isLoading ? "..." : stats.connectedOdp}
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
            primaryAction={addButton}
          />
        }
      >
        <DataTable
          columns={columns}
          data={filteredCustomers}
          isLoading={isLoading}
          density="compact"
          showPagination={filteredCustomers.length > 15}
          pageSize={15}
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
          emptyState={{
            icon: <Users className="size-6 text-muted-foreground/60" />,
            title: t("common.no_results"),
            description: t("inventory.customer_subtitle"),
            action: addButton,
          }}
        />
      </EnterpriseCommandCenterShell>

      <AssetDialog
        type="CUSTOMER"
        open={addModalOpen}
        onOpenChange={(open) => {
          setAddModalOpen(open);
          if (!open) setEditTarget(null);
        }}
        projectId={projectId}
        editRecord={editTarget}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ["project-customers", projectId] });
          queryClient.invalidateQueries({ queryKey: ["project-odps", projectId] });
          queryClient.invalidateQueries({ queryKey: ["olt-pon-ports"] });
        }}
      />

      <InventoryDeleteDialog
        assetType="CUSTOMER"
        target={deleteTarget}
        isDeleting={deleteMutation.isPending}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget);
        }}
      />
    </>
  );
}
