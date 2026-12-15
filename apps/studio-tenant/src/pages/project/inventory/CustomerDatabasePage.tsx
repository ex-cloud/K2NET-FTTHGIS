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
import { AlertTriangle, Link2, MapPin, PauseCircle, Pencil, PlayCircle, Plus, Signal, Trash2, Users, Wifi } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { networkApi } from "../../../lib/api/network";
import { usePermissions } from "../../../hooks/use-permissions";
import { useTenantSubscription } from "../../../hooks/useTenantSubscription";
import { AssetDialog } from "../../../components/inventory/AssetDialogs";
import {
  InventoryDeleteDialog,
  getInventoryStatusBadgeVariant,
} from "../../../components/inventory/InventorySharedParts";
import {
  SubscriptionAssignModal,
  type IspServicePlanRecord,
} from "../../org/bss/BssModals";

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
  projectName?: string;
  lat?: number;
  lng?: number;
  subscriptionId?: string;
  activePlanId?: string;
  activePlanCode?: string;
  activePlanName?: string;
  subscriptionStatus?: string;
  pppoeUsername?: string;
  ontSerialNumber?: string;
  effectiveMonthlyPrice?: number;
}

type StatusFilter = "ALL" | "ACTIVE" | "ONLINE" | "ISOLATED" | "INACTIVE" | "OFFLINE";

function buildCustomerColumns(opts: {
  t: ReturnType<typeof useTranslation>["t"];
  formatCurrency: (val: number) => string;
  canManage: boolean;
  canManageBss: boolean;
  hasPlans: boolean;
  isLifecyclePending: boolean;
  onAssignPlan: (item: CustomerRecord) => void;
  onLifecycle: (subId: string, action: string) => void;
  onViewMap: (item: CustomerRecord) => void;
  onEdit: (item: CustomerRecord) => void;
  onDelete: (item: CustomerRecord) => void;
}): ColumnDef<CustomerRecord>[] {
  return [
    {
      accessorKey: "name",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={opts.t("inventory.customer_name")} />
      ),
      cell: ({ row }) => (
        <div className="min-w-0">
          <span className="text-xs font-semibold text-foreground block truncate">
            {row.original.name || opts.t("inventory.default_name")}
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
        <DataTableColumnHeader column={column} title={opts.t("inventory.odp_port")} />
      ),
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <span className="font-mono text-xs text-foreground block">
            {row.original.odpCode || opts.t("inventory.not_connected")}
          </span>
          {row.original.splitterPortNumber ? (
            <Badge variant="outline" className="text-[9px] font-mono">
              {opts.t("inventory.splitter_port_badge", { port: row.original.splitterPortNumber })}
            </Badge>
          ) : null}
        </div>
      ),
    },
    {
      id: "broadbandPlan",
      header: () => <span>{opts.t("billing.bss_sub_col_plan")}</span>,
      cell: ({ row }) =>
        row.original.activePlanName ? (
          <div className="font-mono text-xs">
            <div className="font-medium text-foreground">
              {row.original.activePlanName}
              {row.original.effectiveMonthlyPrice != null
                ? ` · ${opts.formatCurrency(Number(row.original.effectiveMonthlyPrice))}`
                : ""}
            </div>
            <div className="text-[10px] text-muted-foreground">
              {row.original.pppoeUsername || row.original.activePlanCode}
            </div>
          </div>
        ) : (
          <span className="text-[11px] text-muted-foreground">{opts.t("billing.bss_unassigned_plan")}</span>
        ),
    },
    {
      accessorKey: "phone",
      header: () => <span>{opts.t("inventory.inv_contact")}</span>,
      cell: ({ row }) => (
        <span className="font-mono text-xs text-muted-foreground">
          {row.original.phone || "—"}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={opts.t("common.status")} />
      ),
      cell: ({ row }) => (
        <Badge
          variant={getInventoryStatusBadgeVariant(row.original.subscriptionStatus || row.original.status)}
          className="text-[10px] font-mono uppercase gap-1"
        >
          <Signal className="size-3" />
          {row.original.subscriptionStatus || row.original.status || "ACTIVE"}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: () => <div className="text-right">{opts.t("common.actions")}</div>,
      cell: ({ row }) => {
        const subId = row.original.subscriptionId;
        const subStatus = row.original.subscriptionStatus;
        return (
          <div className="flex items-center justify-end gap-1">
            {opts.canManageBss && !subId && opts.hasPlans && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => opts.onAssignPlan(row.original)}
                className="gap-1"
              >
                <Wifi className="size-3" />
                {opts.t("billing.bss_subs_assign_btn")}
              </Button>
            )}
            {opts.canManageBss && subId && subStatus === "ACTIVE" && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={opts.isLifecyclePending}
                onClick={() => opts.onLifecycle(subId, "isolate")}
                className="gap-1"
              >
                <PauseCircle className="size-3" />
                {opts.t("billing.bss_action_isolate")}
              </Button>
            )}
            {opts.canManageBss && subId && (subStatus === "ISOLATED" || subStatus === "SUSPENDED" || subStatus === "PENDING_INSTALL") && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={opts.isLifecyclePending}
                onClick={() => opts.onLifecycle(subId, subStatus === "PENDING_INSTALL" ? "activate" : "resume")}
                className="gap-1"
              >
                <PlayCircle className="size-3" />
                {subStatus === "PENDING_INSTALL"
                  ? opts.t("billing.bss_action_activate")
                  : opts.t("billing.bss_action_resume")}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => opts.onViewMap(row.original)}
              className="gap-1"
            >
              <MapPin className="size-3" />
              {opts.t("inventory.view_on_map")}
            </Button>
            {opts.canManage && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => opts.onEdit(row.original)}
                  aria-label={opts.t("inventory.action_edit")}
                >
                  <Pencil className="size-3" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => opts.onDelete(row.original)}
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive border-border"
                  aria-label={opts.t("common.delete")}
                >
                  <Trash2 className="size-3" />
                </Button>
              </>
            )}
          </div>
        );
      },
    },
  ];
}

export function CustomerDatabasePage() {
  const { t, formatCurrency } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const { canAccessBssSuite } = useTenantSubscription();
  const canManage = canAccess("network.manage");
  const canManageBss =
    (canAccess("subscribers.billing.manage") || canAccess("billing.manage") || canManage) && canAccessBssSuite;
  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [addModalOpen, setAddModalOpen] = React.useState(false);
  const [editTarget, setEditTarget] = React.useState<CustomerRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<CustomerRecord | null>(null);
  const [assignPlanCustomer, setAssignPlanCustomer] = React.useState<CustomerRecord | null>(null);

  const { data: plansData } = useQuery<{ content?: IspServicePlanRecord[] }>({
    queryKey: ["bss-service-plans"],
    queryFn: () =>
      apiClient<{ content?: IspServicePlanRecord[] }>("/api/v1/bss/service-plans?size=200").catch(() => ({ content: [] })),
    staleTime: 60 * 1000,
  });
  const servicePlans = React.useMemo(() => plansData?.content || [], [plansData]);

  const assignSubMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiClient("/api/v1/bss/subscriptions", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      setAssignPlanCustomer(null);
      toast.success(t("billing.bss_sub_created"));
      void queryClient.invalidateQueries({ queryKey: ["project-customers", projectId] });
      void queryClient.invalidateQueries({ queryKey: ["bss-global-subscriptions"] });
      void queryClient.invalidateQueries({ queryKey: ["bss-global-subscriptions-summary"] });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const lifecycleMutation = useMutation({
    mutationFn: ({ subId, action }: { subId: string; action: string }) =>
      apiClient<{ status: string }>(`/api/v1/bss/subscriptions/${subId}/${action}`, { method: "POST" }),
    onSuccess: (res) => {
      toast.success(t("billing.bss_sub_status_updated", { status: res.status }));
      void queryClient.invalidateQueries({ queryKey: ["project-customers", projectId] });
      void queryClient.invalidateQueries({ queryKey: ["bss-global-subscriptions"] });
      void queryClient.invalidateQueries({ queryKey: ["bss-global-subscriptions-summary"] });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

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
      const effectiveStatus = (item.subscriptionStatus || item.status || "").toUpperCase();
      if (statusFilter !== "ALL" && effectiveStatus !== statusFilter) {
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

  const columns = React.useMemo(
    () =>
      buildCustomerColumns({
        t,
        formatCurrency,
        canManage,
        canManageBss,
        hasPlans: servicePlans.length > 0,
        isLifecyclePending: lifecycleMutation.isPending,
        onAssignPlan: (item) => setAssignPlanCustomer(item),
        onLifecycle: (subId, action) => lifecycleMutation.mutate({ subId, action }),
        onViewMap: handleViewMap,
        onEdit: (item) => {
          setEditTarget(item);
          setAddModalOpen(true);
        },
        onDelete: (item) => setDeleteTarget(item),
      }),
    [canManage, canManageBss, formatCurrency, handleViewMap, lifecycleMutation, servicePlans.length, t]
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
                  <SelectItem value="ISOLATED">{t("billing.bss_status_isolated")}</SelectItem>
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

      <SubscriptionAssignModal
        open={Boolean(assignPlanCustomer)}
        onOpenChange={(o) => {
          if (!o) setAssignPlanCustomer(null);
        }}
        customers={
          assignPlanCustomer
            ? [
                {
                  id: assignPlanCustomer.id,
                  code: assignPlanCustomer.code,
                  name: assignPlanCustomer.name,
                  projectId: assignPlanCustomer.projectId || projectId,
                  projectName: assignPlanCustomer.projectName,
                },
              ]
            : []
        }
        plans={servicePlans}
        fixedCustomerId={assignPlanCustomer?.id}
        editingSub={null}
        isSubmitting={assignSubMutation.isPending}
        onSubmit={(payload) => assignSubMutation.mutate(payload)}
      />
    </>
  );
}
