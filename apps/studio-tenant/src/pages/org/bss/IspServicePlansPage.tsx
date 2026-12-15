import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  Card,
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
import { Coins, Gauge, Layers, Lock, Pencil, Plus, ShieldCheck, Trash2, Wifi } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { useTenantSubscription } from "../../../hooks/useTenantSubscription";
import { ConfirmDeleteOspDialog } from "../../project/inventory/PoleModals";
import { ServicePlanFormModal, type IspServicePlanRecord } from "./BssModals";

interface PlanSummary {
  totalPlans: number;
  activePlans: number;
  averageMonthlyPrice: number;
  maxDownloadMbps: number;
  hasBssSuiteFeature: boolean;
}

function buildPlanColumns(opts: {
  t: ReturnType<typeof useTranslation>["t"];
  formatCurrency: (val: number) => string;
  canManage: boolean;
  suiteUnlocked: boolean;
  onEdit: (plan: IspServicePlanRecord) => void;
  onDelete: (plan: IspServicePlanRecord) => void;
}): ColumnDef<IspServicePlanRecord>[] {
  return [
    {
      accessorKey: "code",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("billing.bss_plan_col_plan")} />,
      cell: ({ row }) => (
        <div>
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-foreground">{row.original.code}</span>
            <Badge variant="outline" className="text-[10px] font-mono">{row.original.planType}</Badge>
          </div>
          <div className="text-[11px] text-muted-foreground">{row.original.name}</div>
        </div>
      ),
    },
    {
      accessorKey: "downloadMbps",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("billing.bss_plan_col_speed")} />,
      cell: ({ row }) => (
        <div className="font-mono text-xs">
          <div className="text-foreground font-medium">
            {row.original.downloadMbps} / {row.original.uploadMbps} Mbps
          </div>
          <div className="text-[11px] text-muted-foreground">
            {row.original.radiusProfileName || `${row.original.downloadMbps}M/${row.original.uploadMbps}M`}
            {row.original.fupQuotaGb ? ` · FUP ${row.original.fupQuotaGb} GB` : ""}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "monthlyPrice",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("billing.bss_plan_col_price")} />,
      cell: ({ row }) => (
        <div className="font-mono text-xs">
          <div className="font-semibold text-foreground">{opts.formatCurrency(Number(row.original.monthlyPrice || 0))}</div>
          <div className="text-[11px] text-muted-foreground">
            {row.original.billingCycle} · {row.original.graceDays}d
          </div>
        </div>
      ),
    },
    {
      accessorKey: "activeSubscriberCount",
      header: () => <span>{opts.t("billing.bss_plan_col_subs")}</span>,
      cell: ({ row }) => (
        <span className="font-mono text-xs font-medium text-foreground">{row.original.activeSubscriberCount ?? 0}</span>
      ),
    },
    {
      accessorKey: "isActive",
      header: () => <span>{opts.t("common.status")}</span>,
      cell: ({ row }) => (
        <Badge variant={row.original.isActive ? "secondary" : "outline"} className="text-[10px] font-mono">
          {row.original.isActive ? "ACTIVE" : "INACTIVE"}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: () => <div className="text-right">{opts.t("common.actions")}</div>,
      cell: ({ row }) =>
        opts.canManage && opts.suiteUnlocked ? (
          <div className="flex items-center justify-end gap-1">
            <Button
              size="xs"
              variant="ghost"
              title={opts.t("billing.bss_plans_edit_btn")}
              aria-label={opts.t("billing.bss_plans_edit_btn")}
              onClick={() => opts.onEdit(row.original)}
            >
              <Pencil className="size-3" />
            </Button>
            <Button
              size="xs"
              variant="ghost"
              className="text-destructive"
              title={opts.t("common.delete")}
              aria-label={opts.t("common.delete")}
              onClick={() => opts.onDelete(row.original)}
            >
              <Trash2 className="size-3" />
            </Button>
          </div>
        ) : null,
    },
  ];
}

export function IspServicePlansPage() {
  const { t, formatCurrency } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const { canAccessBssSuite } = useTenantSubscription();
  const canManage = canAccess("subscribers.billing.manage") || canAccess("billing.manage");

  const [searchQuery, setSearchQuery] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingPlan, setEditingPlan] = React.useState<IspServicePlanRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<IspServicePlanRecord | null>(null);

  const { data: pageData, isLoading, isFetching, refetch } = useQuery<{ content?: IspServicePlanRecord[] }>({
    queryKey: ["bss-service-plans"],
    queryFn: () => apiClient<{ content?: IspServicePlanRecord[] }>("/api/v1/bss/service-plans?size=200"),
    staleTime: 20 * 1000,
  });

  const { data: summary } = useQuery<PlanSummary>({
    queryKey: ["bss-service-plans-summary"],
    queryFn: () => apiClient<PlanSummary>("/api/v1/bss/service-plans/summary"),
    staleTime: 20 * 1000,
  });

  const plans = React.useMemo(() => pageData?.content || [], [pageData]);
  const suiteUnlocked = Boolean(summary?.hasBssSuiteFeature || canAccessBssSuite);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["bss-service-plans"] });
    void queryClient.invalidateQueries({ queryKey: ["bss-service-plans-summary"] });
  };

  const saveMutation = useMutation({
    mutationFn: ({ payload, editId }: { payload: Record<string, unknown>; editId?: string }) =>
      editId
        ? apiClient(`/api/v1/bss/service-plans/${editId}`, { method: "PUT", body: JSON.stringify(payload) })
        : apiClient("/api/v1/bss/service-plans", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: (_, vars) => {
      setModalOpen(false);
      setEditingPlan(null);
      toast.success(vars.editId ? t("billing.bss_plan_updated") : t("billing.bss_plan_created"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient(`/api/v1/bss/service-plans/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeleteTarget(null);
      toast.success(t("billing.bss_plan_deleted"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const filtered = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return plans.filter((p) => {
      const matchQ = !q || p.code.toLowerCase().includes(q) || p.name.toLowerCase().includes(q);
      const matchType = typeFilter === "ALL" || p.planType === typeFilter;
      return matchQ && matchType;
    });
  }, [plans, searchQuery, typeFilter]);

  const columns = React.useMemo(
    () =>
      buildPlanColumns({
        t,
        formatCurrency,
        canManage,
        suiteUnlocked,
        onEdit: (plan) => {
          setEditingPlan(plan);
          setModalOpen(true);
        },
        onDelete: (plan) => setDeleteTarget(plan),
      }),
    [canManage, formatCurrency, suiteUnlocked, t]
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Wifi className="size-5" />}
        title={t("billing.bss_plans_title")}
        description={t("billing.bss_plans_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("billing.bss_plans_kpi_total"), count: summary?.totalPlans ?? plans.length },
          { label: t("common.active"), count: summary?.activePlans ?? 0, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("billing.bss_plans_kpi_total")}
              value={isLoading ? "..." : (summary?.totalPlans ?? plans.length)}
              description={t("billing.bss_plans_kpi_total_sub", { active: summary?.activePlans ?? 0 })}
              icon={<Layers className="size-3.5" />}
            />
            <RichKpiCard
              title={t("billing.bss_plans_kpi_avg_price")}
              value={isLoading ? "..." : formatCurrency(Number(summary?.averageMonthlyPrice ?? 0))}
              description={t("billing.bss_plans_kpi_avg_price_sub")}
              icon={<Coins className="size-3.5" />}
            />
            <RichKpiCard
              title={t("billing.bss_plans_kpi_max_speed")}
              value={isLoading ? "..." : `${summary?.maxDownloadMbps ?? 0} Mbps`}
              description={t("billing.bss_plans_kpi_max_speed_sub")}
              icon={<Gauge className="size-3.5" />}
            />
            <RichKpiCard
              title={t("billing.bss_plans_kpi_suite")}
              value={suiteUnlocked ? "ACTIVE" : "LOCKED"}
              description={t("billing.bss_plans_kpi_suite_sub")}
              icon={<ShieldCheck className="size-3.5" />}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("common.search")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
            onRefresh={() => void refetch()}
            isRefreshing={isFetching}
            filters={
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger className="h-7 w-[140px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL" className="text-xs">{t("common.all")}</SelectItem>
                  <SelectItem value="RESIDENTIAL" className="text-xs">RESIDENTIAL</SelectItem>
                  <SelectItem value="BUSINESS" className="text-xs">BUSINESS</SelectItem>
                  <SelectItem value="DEDICATED" className="text-xs">DEDICATED</SelectItem>
                  <SelectItem value="HOTSPOT" className="text-xs">HOTSPOT</SelectItem>
                </SelectContent>
              </Select>
            }
            primaryAction={
              canManage && suiteUnlocked ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingPlan(null);
                    setModalOpen(true);
                  }}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5"
                >
                  <Plus className="size-3.5" />
                  {t("billing.bss_plans_add_btn")}
                </Button>
              ) : undefined
            }
          />
        }
      >
        {!suiteUnlocked ? (
          <Card className="p-8 border-border/60 bg-card flex flex-col items-center text-center gap-3">
            <Lock className="size-8 text-muted-foreground" />
            <div className="space-y-1 max-w-md">
              <h3 className="text-sm font-semibold text-foreground">{t("billing.bss_suite_locked_title")}</h3>
              <p className="text-xs text-muted-foreground">{t("billing.bss_suite_locked_desc")}</p>
            </div>
            <Button
              size="sm"
              onClick={() => void navigate({ to: "/billing/marketplace" })}
              className="h-7 px-2.5 text-xs font-medium"
            >
              {t("nav.billing_marketplace")}
            </Button>
          </Card>
        ) : (
          <DataTable
            columns={columns}
            data={filtered}
            isLoading={isLoading}
            density="compact"
            showPagination={filtered.length > 15}
            pageSize={15}
            containerClassName="border-0 rounded-none shadow-none bg-transparent"
            emptyState={{
              icon: <Wifi className="size-6 text-muted-foreground" />,
              title: t("common.no_results"),
              description: t("billing.bss_plans_subtitle"),
            }}
          />
        )}
      </EnterpriseCommandCenterShell>

      <ServicePlanFormModal
        open={modalOpen}
        onOpenChange={(o) => {
          setModalOpen(o);
          if (!o) setEditingPlan(null);
        }}
        editingPlan={editingPlan}
        isSubmitting={saveMutation.isPending}
        onSubmit={(payload, editId) => saveMutation.mutate({ payload, editId })}
      />

      <ConfirmDeleteOspDialog
        open={Boolean(deleteTarget)}
        title={t("inventory.delete_confirm_title")}
        description={t("billing.bss_plan_delete_confirm_desc", { code: deleteTarget?.code || "" })}
        isDeleting={deleteMutation.isPending}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </>
  );
}
