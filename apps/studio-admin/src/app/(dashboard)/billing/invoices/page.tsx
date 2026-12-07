import * as React from "react";
import {
  Button,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  RichKpiCard,
  Skeleton,
  toast,
  type EnterpriseCommandCenterMetaChip,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  Receipt,
  Plus,
  Clock,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import {
  useBillingInvoices,
  useSettleBillingInvoice,
  useCancelBillingInvoice,
  type BillingInvoiceItem,
} from "@/hooks/useBillingInvoices";
import { CreateInvoiceModal } from "@/components/billing/CreateInvoiceModal";
import { InvoicesTable } from "@/components/billing/InvoicesTable";
import { InvoiceSettleConfirmDialog } from "@/components/billing/InvoiceSettleConfirmDialog";
import { InvoiceCancelConfirmDialog } from "@/components/billing/InvoiceCancelConfirmDialog";
import { formatIdr } from "@/lib/formatters";

export default function BillingInvoicesPage() {
  const { t } = useTranslation();

  const {
    data: invoices = [],
    isLoading,
    isFetching,
    refetch,
  } = useBillingInvoices();

  const settleMutation = useSettleBillingInvoice();
  const cancelMutation = useCancelBillingInvoice();

  const [createModalOpen, setCreateModalOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const [invoiceToSettle, setInvoiceToSettle] =
    React.useState<BillingInvoiceItem | null>(null);
  const [invoiceToCancel, setInvoiceToCancel] =
    React.useState<BillingInvoiceItem | null>(null);

  const totalInvoiced = React.useMemo(
    () =>
      invoices
        .filter((inv) => inv.status !== "CANCELLED")
        .reduce((sum, inv) => sum + (Number(inv.amount) || 0), 0),
    [invoices]
  );

  const outstandingTotal = React.useMemo(
    () =>
      invoices
        .filter((inv) => inv.status === "PENDING")
        .reduce((sum, inv) => sum + (Number(inv.amount) || 0), 0),
    [invoices]
  );

  const overdueCount = React.useMemo(() => {
    const now = new Date().getTime();
    return invoices.filter((inv) => {
      if (inv.status === "OVERDUE") return true;
      if (inv.status === "PENDING" && inv.dueDate) {
        return new Date(inv.dueDate).getTime() < now;
      }
      return false;
    }).length;
  }, [invoices]);

  const collectedTotal = React.useMemo(
    () =>
      invoices
        .filter((inv) => inv.status === "PAID")
        .reduce((sum, inv) => sum + (Number(inv.amount) || 0), 0),
    [invoices]
  );

  const filteredInvoices = React.useMemo(() => {
    const now = new Date().getTime();
    const q = searchQuery.trim().toLowerCase();
    return invoices.filter((inv) => {
      const matchesSearch =
        !q ||
        inv.invoiceNumber.toLowerCase().includes(q) ||
        Boolean(inv.organizationName?.toLowerCase().includes(q)) ||
        Boolean(inv.organizationSlug?.toLowerCase().includes(q)) ||
        Boolean(inv.description?.toLowerCase().includes(q));

      if (!matchesSearch) return false;

      if (statusFilter === "ALL") return true;
      if (statusFilter === "OVERDUE") {
        return (
          inv.status === "OVERDUE" ||
          (inv.status === "PENDING" &&
            Boolean(inv.dueDate) &&
            new Date(inv.dueDate as string).getTime() < now)
        );
      }
      return inv.status === statusFilter;
    });
  }, [invoices, searchQuery, statusFilter]);

  const metaChips = React.useMemo<EnterpriseCommandCenterMetaChip[]>(
    () => [
      { label: t("billing.total_accounts"), count: invoices.length },
      { label: t("billing.invoices_kpi_collected"), count: formatIdr(collectedTotal) },
      {
        label: t("billing.invoices_kpi_overdue"),
        count: overdueCount,
        variant: overdueCount > 0 ? "destructive" : "muted",
      },
    ],
    [t, invoices.length, collectedTotal, overdueCount]
  );

  const hasActiveFilters = searchQuery.trim() !== "" || statusFilter !== "ALL";

  const handleSettleConfirm = async () => {
    if (!invoiceToSettle) return;
    try {
      await settleMutation.mutateAsync({
        invoiceId: invoiceToSettle.id,
        paymentMethod: "MANUAL_SETTLEMENT",
        paymentChannel: "ADMIN_OVERRIDE",
      });
      toast.success(
        t("billing.settle_success", { invoiceNumber: invoiceToSettle.invoiceNumber })
      );
      setInvoiceToSettle(null);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t("common.error"));
    }
  };

  const handleCancelConfirm = async () => {
    if (!invoiceToCancel) return;
    try {
      await cancelMutation.mutateAsync({
        invoiceId: invoiceToCancel.id,
        reason: "Administrative cancellation",
      });
      toast.success(
        t("billing.cancel_success", { invoiceNumber: invoiceToCancel.invoiceNumber })
      );
      setInvoiceToCancel(null);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t("common.error"));
    }
  };

  return (
    <>
      <EnterpriseCommandCenterShell
        title={t("billing.invoices_title")}
        description={t("billing.invoices_page_desc")}
        icon={<Receipt className="h-5 w-5 text-primary" />}
        metaChips={metaChips}
        compactView={compactView}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("billing.invoices_kpi_total_invoiced")}
              value={isLoading ? <Skeleton className="h-7 w-24" /> : formatIdr(totalInvoiced)}
              description={t("billing.invoices_kpi_total_invoiced_desc")}
              icon={<Receipt className="h-3.5 w-3.5 text-primary" />}
            />
            <RichKpiCard
              title={t("billing.invoices_kpi_outstanding")}
              value={isLoading ? <Skeleton className="h-7 w-24" /> : formatIdr(outstandingTotal)}
              description={t("billing.invoices_kpi_outstanding_desc")}
              icon={<Clock className="h-3.5 w-3.5" />}
            />
            <RichKpiCard
              title={t("billing.invoices_kpi_overdue")}
              value={
                isLoading ? (
                  <Skeleton className="h-7 w-12" />
                ) : (
                  <span className={overdueCount > 0 ? "text-destructive" : "text-foreground"}>
                    {overdueCount}
                  </span>
                )
              }
              description={t("billing.invoices_kpi_overdue_desc")}
              icon={<AlertTriangle className="h-3.5 w-3.5 text-destructive" />}
            />
            <RichKpiCard
              title={t("billing.invoices_kpi_collected")}
              value={isLoading ? <Skeleton className="h-7 w-24" /> : formatIdr(collectedTotal)}
              description={t("billing.invoices_kpi_collected_desc")}
              icon={<CheckCircle2 className="h-3.5 w-3.5 text-primary" />}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("billing.search_invoices_placeholder")}
            clearSearchLabel={t("common.clear_search")}
            filters={
              <div className="flex items-center h-7 gap-0.5 bg-muted/50 p-0.5 rounded-md border border-border/80">
                {(["ALL", "PENDING", "PAID", "OVERDUE", "CANCELLED"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 h-6 rounded-sm text-xs font-medium transition-all cursor-pointer ${
                      statusFilter === st
                        ? "bg-background text-foreground shadow-xs font-semibold"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {st === "ALL" && t("billing.filter_all")}
                    {st === "PENDING" && t("billing.filter_pending")}
                    {st === "PAID" && t("billing.filter_paid")}
                    {st === "OVERDUE" && t("billing.filter_overdue")}
                    {st === "CANCELLED" && t("billing.filter_cancelled")}
                  </button>
                ))}
              </div>
            }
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
            onRefresh={() => refetch()}
            isRefreshing={isFetching}
            refreshLabel={t("common.refresh")}
            primaryAction={
              <Button
                type="button"
                size="sm"
                onClick={() => setCreateModalOpen(true)}
                className="gap-1.5 text-xs font-medium"
              >
                <Plus className="size-3.5" />
                <span>{t("billing.invoices_create_btn")}</span>
              </Button>
            }
          />
        }
      >
        <InvoicesTable
          invoices={filteredInvoices}
          isLoading={isLoading}
          onSettle={(inv) => setInvoiceToSettle(inv)}
          onCancel={(inv) => setInvoiceToCancel(inv)}
        />
      </EnterpriseCommandCenterShell>

      <CreateInvoiceModal
        open={createModalOpen}
        onOpenChange={setCreateModalOpen}
        onSuccess={() => refetch()}
      />

      <InvoiceSettleConfirmDialog
        invoice={invoiceToSettle}
        onClose={() => setInvoiceToSettle(null)}
        onConfirm={handleSettleConfirm}
        isPending={settleMutation.isPending}
      />

      <InvoiceCancelConfirmDialog
        invoice={invoiceToCancel}
        onClose={() => setInvoiceToCancel(null)}
        onConfirm={handleCancelConfirm}
        isPending={cancelMutation.isPending}
      />
    </>
  );
}
