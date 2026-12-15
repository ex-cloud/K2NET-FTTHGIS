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
import {
  Ban,
  CheckCircle2,
  Coins,
  ExternalLink,
  Link2,
  Lock,
  MessageSquare,
  Percent,
  Plus,
  Receipt,
  RefreshCw,
  ShieldAlert,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { useProjects } from "../../../hooks/useProjects";
import { useTenantSubscription } from "../../../hooks/useTenantSubscription";
import type { SubscriberSubscriptionRecord } from "./BssModals";
import {
  ManualInvoiceModal,
  RecordManualPaymentModal,
  VoidInvoiceDialog,
  type SubscriberInvoiceRecord,
} from "./CustomerBillingModals";

interface InvoiceSummary {
  totalInvoices: number;
  paidCount: number;
  unpaidCount: number;
  overdueCount: number;
  partialCount: number;
  totalInvoiced: number;
  totalCollected: number;
  totalOutstanding: number;
  collectionRatePercent: number;
  hasBssSuiteFeature: boolean;
}

function buildInvoiceColumns(opts: {
  t: ReturnType<typeof useTranslation>["t"];
  formatCurrency: (val: number) => string;
  canManage: boolean;
  isBusy: boolean;
  onPay: (inv: SubscriberInvoiceRecord) => void;
  onCopyMagicLink: (inv: SubscriberInvoiceRecord) => void;
  onSendWa: (inv: SubscriberInvoiceRecord) => void;
  onCreatePgLink: (inv: SubscriberInvoiceRecord) => void;
  onRequestVoid: (inv: SubscriberInvoiceRecord) => void;
}): ColumnDef<SubscriberInvoiceRecord>[] {
  return [
    {
      accessorKey: "invoiceNumber",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("billing.bss_inv_col_invoice")} />,
      cell: ({ row }) => (
        <div className="font-mono text-xs">
          <div className="font-semibold text-foreground">{row.original.invoiceNumber}</div>
          <div className="text-[11px] text-muted-foreground">
            {row.original.billingPeriod} · {row.original.projectName || "—"}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "customerName",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("billing.bss_inv_col_subscriber")} />,
      cell: ({ row }) => (
        <div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-foreground">{row.original.customerName || row.original.customerCode}</span>
            <Badge variant="outline" className="text-[10px] font-mono">{row.original.customerCode}</Badge>
          </div>
          <div className="text-[11px] text-muted-foreground font-mono">
            {row.original.planNameSnapshot}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "totalAmount",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("billing.bss_inv_col_amounts")} />,
      cell: ({ row }) => (
        <div className="font-mono text-xs">
          <div className="font-semibold text-foreground">{opts.formatCurrency(Number(row.original.totalAmount || 0))}</div>
          <div className="text-[10px] text-muted-foreground">
            VAT {row.original.taxRatePercent}% ({opts.formatCurrency(Number(row.original.taxAmount || 0))})
            {Number(row.original.paidAmount || 0) > 0 && row.original.status !== "PAID"
              ? ` · Paid ${opts.formatCurrency(Number(row.original.paidAmount))}`
              : ""}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "dueDate",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("billing.bss_inv_col_dates")} />,
      cell: ({ row }) => (
        <div className="font-mono text-[11px]">
          <div className="text-foreground">{row.original.dueDate}</div>
          <div className="text-muted-foreground">{row.original.issueDate}</div>
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: () => <span>{opts.t("common.status")}</span>,
      cell: ({ row }) => {
        const st = row.original.status;
        const variant = st === "OVERDUE" || st === "VOID" ? "destructive" : st === "PAID" ? "secondary" : "outline";
        return <Badge variant={variant} className="text-[10px] font-mono">{st}</Badge>;
      },
    },
    {
      id: "actions",
      header: () => <div className="text-right">{opts.t("common.actions")}</div>,
      cell: ({ row }) => {
        const inv = row.original;
        const isOpen = inv.status !== "PAID" && inv.status !== "VOID";
        return (
          <div className="flex items-center justify-end gap-1">
            {opts.canManage && isOpen && (
              <Button
                size="xs"
                variant="outline"
                disabled={opts.isBusy}
                onClick={() => opts.onPay(inv)}
                className="h-6 px-2 text-[11px] gap-1"
              >
                <Wallet className="size-3" />
                {opts.t("billing.bss_inv_action_pay")}
              </Button>
            )}
            <Button
              size="xs"
              variant="ghost"
              title={opts.t("billing.bss_inv_action_copy_link")}
              aria-label={opts.t("billing.bss_inv_action_copy_link")}
              onClick={() => opts.onCopyMagicLink(inv)}
            >
              <Link2 className="size-3" />
            </Button>
            {opts.canManage && isOpen && (
              <>
                <Button
                  size="xs"
                  variant="ghost"
                  title={opts.t("billing.bss_inv_action_wa")}
                  aria-label={opts.t("billing.bss_inv_action_wa")}
                  disabled={opts.isBusy}
                  onClick={() => opts.onSendWa(inv)}
                >
                  <MessageSquare className="size-3" />
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  title={opts.t("billing.bss_inv_action_pg_link")}
                  aria-label={opts.t("billing.bss_inv_action_pg_link")}
                  disabled={opts.isBusy}
                  onClick={() => opts.onCreatePgLink(inv)}
                >
                  <ExternalLink className="size-3" />
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  className="h-6 px-2 text-[11px] gap-1 text-destructive border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
                  title={opts.t("billing.bss_inv_action_void")}
                  aria-label={opts.t("billing.bss_inv_action_void")}
                  disabled={opts.isBusy}
                  onClick={() => opts.onRequestVoid(inv)}
                >
                  <Ban className="size-3" />
                  {opts.t("billing.bss_inv_action_void")}
                </Button>
              </>
            )}
          </div>
        );
      },
    },
  ];
}

function CustomerInvoicesKpiGrid({
  t,
  formatCurrency,
  isLoading,
  summary,
}: {
  t: ReturnType<typeof useTranslation>["t"];
  formatCurrency: (v: number) => string;
  isLoading: boolean;
  summary: InvoiceSummary | undefined;
}) {
  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("billing.bss_inv_kpi_invoiced")}
        value={isLoading ? "..." : formatCurrency(Number(summary?.totalInvoiced ?? 0))}
        description={t("billing.bss_inv_kpi_invoiced_sub", { count: summary?.totalInvoices ?? 0 })}
        icon={<Receipt className="size-3.5" />}
      />
      <RichKpiCard
        title={t("billing.bss_inv_kpi_collected")}
        value={isLoading ? "..." : formatCurrency(Number(summary?.totalCollected ?? 0))}
        description={t("billing.bss_inv_kpi_collected_sub", {
          paid: summary?.paidCount ?? 0,
          rate: summary?.collectionRatePercent ?? 0,
        })}
        icon={<CheckCircle2 className="size-3.5" />}
      />
      <RichKpiCard
        title={t("billing.bss_inv_kpi_outstanding")}
        value={isLoading ? "..." : formatCurrency(Number(summary?.totalOutstanding ?? 0))}
        description={t("billing.bss_inv_kpi_outstanding_sub", {
          unpaid: summary?.unpaidCount ?? 0,
          overdue: summary?.overdueCount ?? 0,
        })}
        icon={<Coins className="size-3.5" />}
      />
      <RichKpiCard
        title={t("billing.bss_inv_kpi_rate")}
        value={isLoading ? "..." : `${summary?.collectionRatePercent ?? 0}%`}
        description={t("billing.bss_inv_kpi_rate_sub")}
        icon={<Percent className="size-3.5" />}
      />
    </EnterpriseKpiGrid>
  );
}

export function CustomerInvoicesPage() {
  const { t, formatCurrency } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const { canAccessBssSuite } = useTenantSubscription();
  const canManage = canAccess("subscribers.billing.manage") || canAccess("billing.manage");

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [projectFilter, setProjectFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [manualModalOpen, setManualModalOpen] = React.useState(false);
  const [payTarget, setPayTarget] = React.useState<SubscriberInvoiceRecord | null>(null);
  const [voidTarget, setVoidTarget] = React.useState<SubscriberInvoiceRecord | null>(null);

  const { projects = [] } = useProjects();

  const { data: invPage, isLoading, isFetching, refetch } = useQuery<{ content?: SubscriberInvoiceRecord[] }>({
    queryKey: ["bss-customer-invoices", projectFilter],
    queryFn: () => {
      const qs = projectFilter !== "ALL" ? `&projectId=${encodeURIComponent(projectFilter)}` : "";
      return apiClient<{ content?: SubscriberInvoiceRecord[] }>(`/api/v1/bss/invoices?size=200${qs}`);
    },
    staleTime: 20 * 1000,
  });

  const { data: summary } = useQuery<InvoiceSummary>({
    queryKey: ["bss-customer-invoices-summary", projectFilter],
    queryFn: () =>
      apiClient<InvoiceSummary>(
        `/api/v1/bss/invoices/summary${projectFilter !== "ALL" ? `?projectId=${encodeURIComponent(projectFilter)}` : ""}`
      ),
    staleTime: 20 * 1000,
  });

  const { data: subsPage } = useQuery<{ content?: SubscriberSubscriptionRecord[] }>({
    queryKey: ["bss-global-subscriptions", "ALL"],
    queryFn: () => apiClient<{ content?: SubscriberSubscriptionRecord[] }>("/api/v1/bss/subscriptions?size=200"),
    staleTime: 30 * 1000,
  });

  const invoices = React.useMemo(() => invPage?.content || [], [invPage]);
  const subscriptions = React.useMemo(() => subsPage?.content || [], [subsPage]);
  const suiteUnlocked = Boolean(summary?.hasBssSuiteFeature || canAccessBssSuite);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["bss-customer-invoices"] });
    void queryClient.invalidateQueries({ queryKey: ["bss-customer-invoices-summary"] });
    void queryClient.invalidateQueries({ queryKey: ["bss-customer-payments"] });
    void queryClient.invalidateQueries({ queryKey: ["bss-customer-payments-summary"] });
    void queryClient.invalidateQueries({ queryKey: ["bss-global-subscriptions"] });
    void queryClient.invalidateQueries({ queryKey: ["bss-global-subscriptions-summary"] });
  };

  const generateCycleMutation = useMutation({
    mutationFn: () =>
      apiClient<{ billingPeriod: string; generatedCount: number; skippedExistingCount: number }>(
        "/api/v1/bss/invoices/generate-cycle",
        { method: "POST", body: JSON.stringify({}) }
      ),
    onSuccess: (res) => {
      toast.success(
        t("billing.bss_inv_cycle_success", {
          created: res.generatedCount,
          period: res.billingPeriod,
          skipped: res.skippedExistingCount,
        })
      );
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const overdueMutation = useMutation({
    mutationFn: () =>
      apiClient<{ checkedCount: number; markedOverdueCount: number; autoIsolatedCount: number }>(
        "/api/v1/bss/invoices/enforce-overdue",
        { method: "POST" }
      ),
    onSuccess: (res) => {
      toast.success(
        t("billing.bss_inv_overdue_success", {
          checked: res.checkedCount,
          overdue: res.markedOverdueCount,
          isolated: res.autoIsolatedCount,
        })
      );
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const manualInvoiceMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiClient("/api/v1/bss/invoices", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      setManualModalOpen(false);
      toast.success(t("billing.bss_inv_created"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const recordPaymentMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Record<string, unknown> }) =>
      apiClient(`/api/v1/bss/invoices/${id}/pay`, { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      setPayTarget(null);
      toast.success(t("billing.bss_inv_paid_success"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const voidMutation = useMutation({
    mutationFn: (id: string) => apiClient(`/api/v1/bss/invoices/${id}/void`, { method: "POST", body: JSON.stringify({}) }),
    onSuccess: () => {
      setVoidTarget(null);
      toast.success(t("billing.bss_inv_void_success"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const waMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient<{ dispatched: boolean; reminderCount: number }>(`/api/v1/bss/invoices/${id}/send-whatsapp`, { method: "POST" }),
    onSuccess: (res) => {
      if (res.dispatched) {
        toast.success(t("billing.bss_inv_wa_sent", { count: res.reminderCount }));
      } else {
        toast.info(t("billing.bss_inv_wa_queued_fallback"));
      }
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const pgLinkMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient<SubscriberInvoiceRecord>(`/api/v1/bss/invoices/${id}/checkout-link`, { method: "POST" }),
    onSuccess: (res) => {
      toast.success(t("billing.bss_inv_pg_created"));
      if (res.gatewayCheckoutUrl) {
        window.open(res.gatewayCheckoutUrl, "_blank", "noopener,noreferrer");
      }
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const handleCopyMagicLink = React.useCallback(
    (inv: SubscriberInvoiceRecord) => {
      const url = `${window.location.origin}/pay/${inv.publicPayToken}`;
      void navigator.clipboard.writeText(url);
      toast.success(t("billing.bss_inv_link_copied"));
    },
    [t]
  );

  const filtered = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invoices.filter((inv) => {
      const matchSt = statusFilter === "ALL" || inv.status === statusFilter;
      const matchQ =
        !q ||
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.billingPeriod.toLowerCase().includes(q) ||
        (inv.customerName || "").toLowerCase().includes(q) ||
        (inv.customerCode || "").toLowerCase().includes(q) ||
        inv.planNameSnapshot.toLowerCase().includes(q);
      return matchSt && matchQ;
    });
  }, [invoices, searchQuery, statusFilter]);

  const isBusy =
    generateCycleMutation.isPending ||
    overdueMutation.isPending ||
    recordPaymentMutation.isPending ||
    voidMutation.isPending ||
    waMutation.isPending ||
    pgLinkMutation.isPending;

  const columns = React.useMemo(
    () =>
      buildInvoiceColumns({
        t,
        formatCurrency,
        canManage: canManage && suiteUnlocked,
        isBusy,
        onPay: (inv) => setPayTarget(inv),
        onCopyMagicLink: handleCopyMagicLink,
        onSendWa: (inv) => waMutation.mutate(inv.id),
        onCreatePgLink: (inv) => pgLinkMutation.mutate(inv.id),
        onRequestVoid: (inv) => setVoidTarget(inv),
      }),
    [canManage, formatCurrency, handleCopyMagicLink, isBusy, pgLinkMutation, suiteUnlocked, t, waMutation]
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Receipt className="size-5" />}
        title={t("billing.bss_inv_title")}
        description={t("billing.bss_inv_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("billing.bss_inv_kpi_invoiced"), count: summary?.totalInvoices ?? 0 },
          { label: t("billing.bss_inv_kpi_outstanding"), count: (summary?.unpaidCount ?? 0) + (summary?.overdueCount ?? 0), variant: "muted" },
        ]}
        kpiGrid={<CustomerInvoicesKpiGrid t={t} formatCurrency={formatCurrency} isLoading={isLoading} summary={summary} />}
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
                  <SelectTrigger className="h-7 w-[150px] text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL" className="text-xs">{t("billing.bss_all_projects")}</SelectItem>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id} className="text-xs">{p.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="h-7 w-[130px] text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL" className="text-xs">{t("common.all")}</SelectItem>
                    <SelectItem value="UNPAID" className="text-xs">UNPAID</SelectItem>
                    <SelectItem value="PARTIAL" className="text-xs">PARTIAL</SelectItem>
                    <SelectItem value="PAID" className="text-xs">PAID</SelectItem>
                    <SelectItem value="OVERDUE" className="text-xs">OVERDUE</SelectItem>
                    <SelectItem value="VOID" className="text-xs">VOID</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            }
            primaryAction={
              canManage && suiteUnlocked ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => overdueMutation.mutate()}
                    className="h-7 px-2.5 text-xs font-medium gap-1.5"
                  >
                    <ShieldAlert className="size-3.5" />
                    {t("billing.bss_inv_enforce_overdue")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => setManualModalOpen(true)}
                    className="h-7 px-2.5 text-xs font-medium gap-1.5"
                  >
                    <Plus className="size-3.5" />
                    {t("billing.bss_inv_create_manual")}
                  </Button>
                  <Button
                    size="sm"
                    disabled={isBusy}
                    onClick={() => generateCycleMutation.mutate()}
                    className="h-7 px-2.5 text-xs font-medium gap-1.5"
                  >
                    <RefreshCw className="size-3.5" />
                    {t("billing.bss_inv_generate_cycle")}
                  </Button>
                </div>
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
            <Button size="sm" onClick={() => void navigate({ to: "/billing/marketplace" })} className="h-7 px-2.5 text-xs font-medium">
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
              icon: <Receipt className="size-6 text-muted-foreground" />,
              title: t("common.no_results"),
              description: t("billing.bss_inv_subtitle"),
            }}
          />
        )}
      </EnterpriseCommandCenterShell>

      <ManualInvoiceModal
        open={manualModalOpen}
        onOpenChange={setManualModalOpen}
        subscriptions={subscriptions}
        isSubmitting={manualInvoiceMutation.isPending}
        onSubmit={(payload) => manualInvoiceMutation.mutate(payload)}
      />

      <RecordManualPaymentModal
        invoice={payTarget}
        onClose={() => setPayTarget(null)}
        isSubmitting={recordPaymentMutation.isPending}
        onSubmit={(id, payload) => recordPaymentMutation.mutate({ id, payload })}
      />

      <VoidInvoiceDialog
        invoice={voidTarget}
        onClose={() => setVoidTarget(null)}
        isSubmitting={voidMutation.isPending}
        onConfirm={(id) => voidMutation.mutate(id)}
      />
    </>
  );
}
