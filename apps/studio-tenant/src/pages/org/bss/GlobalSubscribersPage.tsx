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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
import { AlertTriangle, Coins, Loader2, Lock, PauseCircle, Pencil, PlayCircle, Plus, RefreshCw, ShieldAlert, Users, XCircle } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { useProjects } from "../../../hooks/useProjects";
import { useTenantSubscription } from "../../../hooks/useTenantSubscription";
import {
  SubscriptionAssignModal,
  type CustomerOption,
  type IspServicePlanRecord,
  type SubscriberSubscriptionRecord,
} from "./BssModals";

interface SubscriptionSummary {
  totalSubscriptions: number;
  activeCount: number;
  pendingInstallCount: number;
  isolatedCount: number;
  suspendedCount: number;
  terminatedCount: number;
  activeMrr: number;
  arpu: number;
  usedCustomersOrg: number;
  effectiveMaxCustomers: number;
  hasBssSuiteFeature: boolean;
}

interface ProjectOption {
  id: string;
  name: string;
  code?: string;
}

function buildSubscriptionColumns(opts: {
  t: ReturnType<typeof useTranslation>["t"];
  formatCurrency: (val: number) => string;
  canManage: boolean;
  isTransitioning: boolean;
  activeCustomerIds: Set<string>;
  onEdit: (sub: SubscriberSubscriptionRecord) => void;
  onTransition: (id: string, action: string) => void;
  onRequestTerminate: (sub: SubscriberSubscriptionRecord) => void;
  onReAssign: (sub: SubscriberSubscriptionRecord) => void;
}): ColumnDef<SubscriberSubscriptionRecord>[] {
  return [
    {
      accessorKey: "customerCode",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("billing.bss_sub_col_subscriber")} />,
      cell: ({ row }) => (
        <div>
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-foreground">{row.original.customerName || row.original.customerCode}</span>
            <Badge variant="outline" className="text-[10px] font-mono">{row.original.customerCode}</Badge>
          </div>
          <div className="text-[11px] text-muted-foreground">
            {row.original.projectName || "—"}{row.original.customerPhone ? ` · ${row.original.customerPhone}` : ""}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "planName",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("billing.bss_sub_col_plan")} />,
      cell: ({ row }) => (
        <div className="font-mono text-xs">
          <div className="font-medium text-foreground">
            {row.original.planName} ({row.original.downloadMbps}/{row.original.uploadMbps}M)
          </div>
          <div className="text-[11px] text-muted-foreground">
            {opts.formatCurrency(Number(row.original.effectiveMonthlyPrice || 0))} · {row.original.billingCycle}
          </div>
        </div>
      ),
    },
    {
      id: "network",
      header: () => <span>{opts.t("billing.bss_sub_col_network")}</span>,
      cell: ({ row }) => (
        <div className="font-mono text-[11px] text-muted-foreground">
          <div>{row.original.pppoeUsername || "—"}</div>
          <div>
            {row.original.odpCode || "—"}
            {row.original.splitterPortNumber ? ` #${row.original.splitterPortNumber}` : ""}
            {row.original.ontSerialNumber ? ` · ${row.original.ontSerialNumber}` : ""}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "contractNumber",
      header: () => <span>{opts.t("billing.bss_sub_col_billing")}</span>,
      cell: ({ row }) => (
        <div className="font-mono text-[11px]">
          <div className="text-foreground">{row.original.contractNumber}</div>
          <div className="text-muted-foreground">{row.original.nextBillingDate || "—"}</div>
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: () => <span>{opts.t("common.status")}</span>,
      cell: ({ row }) => {
        const st = row.original.status;
        const variant = st === "ISOLATED" || st === "TERMINATED" ? "destructive" : st === "ACTIVE" ? "secondary" : "outline";
        return <Badge variant={variant} className="text-[10px] font-mono">{st}</Badge>;
      },
    },
    {
      id: "actions",
      header: () => <div className="text-right">{opts.t("common.actions")}</div>,
      cell: ({ row }) => {
        if (!opts.canManage) return null;
        const st = row.original.status;
        if (st === "TERMINATED") {
          if (opts.activeCustomerIds.has(row.original.customerId)) return null;
          return (
            <div className="flex items-center justify-end">
              <Button
                size="xs"
                variant="outline"
                onClick={() => opts.onReAssign(row.original)}
                className="h-6 px-2 text-[11px] gap-1"
              >
                <RefreshCw className="size-3" />
                {opts.t("billing.bss_action_reassign")}
              </Button>
            </div>
          );
        }
        return (
          <div className="flex items-center justify-end gap-1">
            {st === "ACTIVE" && (
              <Button
                size="xs"
                variant="outline"
                disabled={opts.isTransitioning}
                onClick={() => opts.onTransition(row.original.id, "isolate")}
                className="h-6 px-2 text-[11px] gap-1"
              >
                <PauseCircle className="size-3" />
                {opts.t("billing.bss_action_isolate")}
              </Button>
            )}
            {(st === "ISOLATED" || st === "SUSPENDED" || st === "PENDING_INSTALL") && (
              <Button
                size="xs"
                variant="outline"
                disabled={opts.isTransitioning}
                onClick={() => opts.onTransition(row.original.id, st === "PENDING_INSTALL" ? "activate" : "resume")}
                className="h-6 px-2 text-[11px] gap-1"
              >
                <PlayCircle className="size-3" />
                {st === "PENDING_INSTALL" ? opts.t("billing.bss_action_activate") : opts.t("billing.bss_action_resume")}
              </Button>
            )}
            <Button
              size="xs"
              variant="ghost"
              title={opts.t("billing.bss_subs_edit_btn")}
              aria-label={opts.t("billing.bss_subs_edit_btn")}
              onClick={() => opts.onEdit(row.original)}
            >
              <Pencil className="size-3" />
            </Button>
            <Button
              size="xs"
              variant="ghost"
              className="text-destructive"
              title={opts.t("billing.bss_action_terminate")}
              aria-label={opts.t("billing.bss_action_terminate")}
              disabled={opts.isTransitioning}
              onClick={() => opts.onRequestTerminate(row.original)}
            >
              <XCircle className="size-3" />
            </Button>
          </div>
        );
      },
    },
  ];
}

function GlobalSubscribersKpiGrid({
  t,
  formatCurrency,
  isLoading,
  summary,
  fallbackTotal,
}: {
  t: ReturnType<typeof useTranslation>["t"];
  formatCurrency: (val: number) => string;
  isLoading: boolean;
  summary: SubscriptionSummary | undefined;
  fallbackTotal: number;
}) {
  const activeCount = summary?.activeCount ?? 0;
  const totalSubs = summary?.totalSubscriptions ?? fallbackTotal;
  const pendingCount = summary?.pendingInstallCount ?? 0;
  const mrr = Number(summary?.activeMrr ?? 0);
  const arpu = Number(summary?.arpu ?? 0);
  const isolated = summary?.isolatedCount ?? 0;
  const suspended = summary?.suspendedCount ?? 0;
  const usedOrg = summary?.usedCustomersOrg ?? 0;
  const maxOrg = summary?.effectiveMaxCustomers ?? 0;

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("billing.bss_subs_kpi_total")}
        value={isLoading ? "..." : activeCount}
        description={t("billing.bss_subs_kpi_total_sub", { total: totalSubs, pending: pendingCount })}
        icon={<Users className="size-3.5" />}
      />
      <RichKpiCard
        title={t("billing.bss_subs_kpi_mrr")}
        value={isLoading ? "..." : formatCurrency(mrr)}
        description={t("billing.bss_subs_kpi_mrr_sub", { arpu: formatCurrency(arpu) })}
        icon={<Coins className="size-3.5" />}
      />
      <RichKpiCard
        title={t("billing.bss_subs_kpi_isolated")}
        value={isLoading ? "..." : isolated + suspended}
        description={t("billing.bss_subs_kpi_isolated_sub", { isolated, suspended })}
        icon={<ShieldAlert className="size-3.5" />}
      />
      <RichKpiCard
        title={t("billing.bss_subs_kpi_quota")}
        value={isLoading ? "..." : `${usedOrg} / ${maxOrg}`}
        description={t("billing.bss_subs_kpi_quota_sub", { used: usedOrg, max: maxOrg })}
        icon={<Users className="size-3.5" />}
      />
    </EnterpriseKpiGrid>
  );
}

export function GlobalSubscribersPage() {
  const { t, formatCurrency } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const { canAccessBssSuite } = useTenantSubscription();
  const canManage = canAccess("subscribers.billing.manage") || canAccess("billing.manage") || canAccess("network.manage");

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [projectFilter, setProjectFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingSub, setEditingSub] = React.useState<SubscriberSubscriptionRecord | null>(null);
  const [reAssignCustomerId, setReAssignCustomerId] = React.useState<string | undefined>(undefined);
  const [terminateTarget, setTerminateTarget] = React.useState<SubscriberSubscriptionRecord | null>(null);

  const { data: subsPage, isLoading, isFetching, refetch } = useQuery<{ content?: SubscriberSubscriptionRecord[] }>({
    queryKey: ["bss-global-subscriptions", projectFilter],
    queryFn: () => {
      const qs = projectFilter !== "ALL" ? `&projectId=${encodeURIComponent(projectFilter)}` : "";
      return apiClient<{ content?: SubscriberSubscriptionRecord[] }>(`/api/v1/bss/subscriptions?size=200${qs}`);
    },
    staleTime: 20 * 1000,
  });

  const { data: summary } = useQuery<SubscriptionSummary>({
    queryKey: ["bss-global-subscriptions-summary", projectFilter],
    queryFn: () =>
      apiClient<SubscriptionSummary>(
        `/api/v1/bss/subscriptions/summary${projectFilter !== "ALL" ? `?projectId=${encodeURIComponent(projectFilter)}` : ""}`
      ),
    staleTime: 20 * 1000,
  });

  const { projects: orgProjects = [] } = useProjects();

  const { data: customersData } = useQuery<{ content?: CustomerOption[] }>({
    queryKey: ["bss-customers-lookup"],
    queryFn: () => apiClient<{ content?: CustomerOption[] }>("/api/v1/network/customers?size=200"),
    staleTime: 30 * 1000,
  });

  const { data: plansData } = useQuery<{ content?: IspServicePlanRecord[] }>({
    queryKey: ["bss-service-plans"],
    queryFn: () => apiClient<{ content?: IspServicePlanRecord[] }>("/api/v1/bss/service-plans?size=200"),
    staleTime: 30 * 1000,
  });

  const subscriptions = React.useMemo(() => subsPage?.content || [], [subsPage]);
  const activeCustomerIds = React.useMemo(
    () => new Set(subscriptions.filter((s) => s.status !== "TERMINATED").map((s) => s.customerId)),
    [subscriptions]
  );
  const projects = React.useMemo<ProjectOption[]>(
    () => orgProjects.map((p) => ({ id: p.id, name: p.name, code: p.code })),
    [orgProjects]
  );
  const customers = React.useMemo(() => customersData?.content || [], [customersData]);
  const plans = React.useMemo(() => plansData?.content || [], [plansData]);
  const suiteUnlocked = Boolean(summary?.hasBssSuiteFeature || canAccessBssSuite);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["bss-global-subscriptions"] });
    void queryClient.invalidateQueries({ queryKey: ["bss-global-subscriptions-summary"] });
    void queryClient.invalidateQueries({ queryKey: ["bss-customers-lookup"] });
    void queryClient.invalidateQueries({ queryKey: ["project-customers"] });
  };

  const saveMutation = useMutation({
    mutationFn: ({ payload, editId }: { payload: Record<string, unknown>; editId?: string }) =>
      editId
        ? apiClient(`/api/v1/bss/subscriptions/${editId}`, { method: "PUT", body: JSON.stringify(payload) })
        : apiClient("/api/v1/bss/subscriptions", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: (_, vars) => {
      setModalOpen(false);
      setEditingSub(null);
      setReAssignCustomerId(undefined);
      toast.success(vars.editId ? t("billing.bss_sub_updated") : t("billing.bss_sub_created"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const transitionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) =>
      apiClient<SubscriberSubscriptionRecord>(`/api/v1/bss/subscriptions/${id}/${action}`, { method: "POST" }),
    onSuccess: (res) => {
      setTerminateTarget(null);
      toast.success(t("billing.bss_sub_status_updated", { status: res.status }));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const filtered = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return subscriptions.filter((s) => {
      const matchSt = statusFilter === "ALL" || s.status === statusFilter;
      const matchQ =
        !q ||
        s.contractNumber.toLowerCase().includes(q) ||
        (s.customerCode || "").toLowerCase().includes(q) ||
        (s.customerName || "").toLowerCase().includes(q) ||
        (s.pppoeUsername || "").toLowerCase().includes(q) ||
        (s.planName || "").toLowerCase().includes(q);
      return matchSt && matchQ;
    });
  }, [subscriptions, searchQuery, statusFilter]);

  const columns = React.useMemo(
    () =>
      buildSubscriptionColumns({
        t,
        formatCurrency,
        canManage: canManage && suiteUnlocked,
        isTransitioning: transitionMutation.isPending,
        activeCustomerIds,
        onEdit: (sub) => {
          setReAssignCustomerId(undefined);
          setEditingSub(sub);
          setModalOpen(true);
        },
        onTransition: (id, action) => transitionMutation.mutate({ id, action }),
        onRequestTerminate: (sub) => setTerminateTarget(sub),
        onReAssign: (sub) => {
          setEditingSub(null);
          setReAssignCustomerId(sub.customerId);
          setModalOpen(true);
        },
      }),
    [activeCustomerIds, canManage, formatCurrency, suiteUnlocked, t, transitionMutation]
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Users className="size-5" />}
        title={t("billing.bss_subs_title")}
        description={t("billing.bss_subs_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("billing.bss_subs_kpi_total"), count: summary?.activeCount ?? 0 },
          { label: t("billing.bss_subs_kpi_isolated"), count: summary?.isolatedCount ?? 0, variant: "muted" },
        ]}
        kpiGrid={
          <GlobalSubscribersKpiGrid
            t={t}
            formatCurrency={formatCurrency}
            isLoading={isLoading}
            summary={summary}
            fallbackTotal={subscriptions.length}
          />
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
              <div className="flex items-center gap-2">
                <Select value={projectFilter} onValueChange={setProjectFilter}>
                  <SelectTrigger className="h-7 w-[160px] text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL" className="text-xs">{t("billing.bss_all_projects")}</SelectItem>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id} className="text-xs">
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="h-7 w-[140px] text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL" className="text-xs">{t("common.all")}</SelectItem>
                    <SelectItem value="ACTIVE" className="text-xs">ACTIVE</SelectItem>
                    <SelectItem value="PENDING_INSTALL" className="text-xs">PENDING_INSTALL</SelectItem>
                    <SelectItem value="ISOLATED" className="text-xs">ISOLATED</SelectItem>
                    <SelectItem value="SUSPENDED" className="text-xs">SUSPENDED</SelectItem>
                    <SelectItem value="TERMINATED" className="text-xs">TERMINATED</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            }
            primaryAction={
              canManage && suiteUnlocked ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingSub(null);
                    setReAssignCustomerId(undefined);
                    setModalOpen(true);
                  }}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5"
                >
                  <Plus className="size-3.5" />
                  {t("billing.bss_subs_assign_btn")}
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
              icon: <Users className="size-6 text-muted-foreground" />,
              title: t("common.no_results"),
              description: t("billing.bss_subs_subtitle"),
            }}
          />
        )}
      </EnterpriseCommandCenterShell>

      <SubscriptionAssignModal
        open={modalOpen}
        onOpenChange={(o) => {
          setModalOpen(o);
          if (!o) {
            setEditingSub(null);
            setReAssignCustomerId(undefined);
          }
        }}
        customers={customers}
        plans={plans}
        fixedCustomerId={reAssignCustomerId}
        editingSub={editingSub}
        isSubmitting={saveMutation.isPending}
        onSubmit={(payload, editId) => saveMutation.mutate({ payload, editId })}
      />

      <Dialog open={Boolean(terminateTarget)} onOpenChange={(o) => !o && setTerminateTarget(null)}>
        <DialogContent className="sm:max-w-md border-border bg-card">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <AlertTriangle className="size-4 text-destructive" />
              {t("billing.bss_terminate_confirm_title")}
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              {t("billing.bss_terminate_confirm_desc", {
                contract: terminateTarget?.contractNumber || "",
                customer: terminateTarget?.customerName || terminateTarget?.customerCode || "",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setTerminateTarget(null)}
              disabled={transitionMutation.isPending}
              className="h-7 px-2.5 text-xs font-medium"
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={transitionMutation.isPending}
              onClick={() => {
                if (terminateTarget) {
                  transitionMutation.mutate({ id: terminateTarget.id, action: "terminate" });
                }
              }}
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              {transitionMutation.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {t("billing.bss_action_terminate")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
