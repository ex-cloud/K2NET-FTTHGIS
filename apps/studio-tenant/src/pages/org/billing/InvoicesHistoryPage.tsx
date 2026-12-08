import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Receipt,
} from "lucide-react";
import {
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
import { useTranslation } from "@k2net/i18n";
import { useTenantLicense } from "../../../hooks/useTenantLicense";
import { BillingInvoicesTable } from "../../../components/licenses/BillingInvoicesTable";

type InvoiceStatusFilter = "ALL" | "PAID" | "PENDING" | "OVERDUE";

export function InvoicesHistoryPage() {
  const { t, formatCurrency } = useTranslation();
  const { invoices, isInvoicesLoading, refetchInvoices, license } =
    useTenantLicense();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] =
    React.useState<InvoiceStatusFilter>("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const summary = React.useMemo(() => {
    let paidCount = 0;
    let pendingCount = 0;
    let overdueCount = 0;
    let totalAmount = 0;
    let paidAmount = 0;
    for (const inv of invoices) {
      totalAmount += inv.amount || 0;
      if (inv.status === "PAID") {
        paidCount += 1;
        paidAmount += inv.amount || 0;
      } else if (inv.status === "PENDING") {
        pendingCount += 1;
      } else if (inv.status === "OVERDUE") {
        overdueCount += 1;
      }
    }
    return { paidCount, pendingCount, overdueCount, totalAmount, paidAmount };
  }, [invoices]);

  const filteredInvoices = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (statusFilter !== "ALL" && inv.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (inv.invoiceNumber || "").toLowerCase().includes(q) ||
        (inv.description || "").toLowerCase().includes(q) ||
        (inv.paymentMethod || "").toLowerCase().includes(q)
      );
    });
  }, [invoices, searchQuery, statusFilter]);

  const hasActiveFilters = Boolean(searchQuery.trim()) || statusFilter !== "ALL";

  return (
    <EnterpriseCommandCenterShell
      icon={<Receipt className="h-5 w-5" />}
      title={t("license.tenant.invoices_title")}
      description={t("license.tenant.invoices_desc")}
      compactView={compactView}
      metaChips={[
        { label: t("billing.status_paid"), count: summary.paidCount },
        {
          label: t("billing.past_invoices"),
          count: invoices.length,
          variant: "muted",
        },
      ]}
      kpiGrid={
        <EnterpriseKpiGrid columns={4}>
          <RichKpiCard
            title={t("billing.invoices_kpi_total_invoiced")}
            icon={<Receipt className="size-3.5" />}
            value={isInvoicesLoading ? "..." : formatCurrency(summary.totalAmount)}
            subValue={`${invoices.length}`}
            description={t("billing.invoices_kpi_total_invoiced_desc")}
          />
          <RichKpiCard
            title={t("billing.invoices_kpi_collected")}
            icon={<CheckCircle2 className="size-3.5" />}
            value={isInvoicesLoading ? "..." : formatCurrency(summary.paidAmount)}
            subValue={`${summary.paidCount} ${t("billing.status_paid")}`}
            description={t("billing.invoices_kpi_total_invoiced_desc")}
          />
          <RichKpiCard
            title={t("billing.invoices_kpi_outstanding")}
            icon={<Clock className="size-3.5" />}
            value={isInvoicesLoading ? "..." : summary.pendingCount}
            description={t("billing.invoices_kpi_outstanding_desc")}
          />
          <RichKpiCard
            title={t("billing.invoices_kpi_overdue")}
            icon={<AlertTriangle className="size-3.5" />}
            value={isInvoicesLoading ? "..." : summary.overdueCount}
            description={t("billing.invoices_kpi_overdue_desc")}
          />
        </EnterpriseKpiGrid>
      }
      toolbar={
        <EnterpriseToolbar
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t("observability.search_billing_placeholder")}
          clearSearchLabel={t("common.clear_search")}
          hasActiveFilters={hasActiveFilters}
          onResetFilters={() => {
            setSearchQuery("");
            setStatusFilter("ALL");
          }}
          resetLabel={t("common.reset")}
          compactView={compactView}
          onToggleCompactView={() => setCompactView((v) => !v)}
          compactViewLabel={
            compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
          }
          onRefresh={() => void refetchInvoices()}
          isRefreshing={isInvoicesLoading}
          refreshLabel={t("common.refresh")}
          filters={
            <Select
              value={statusFilter}
              onValueChange={(v) => setStatusFilter(v as InvoiceStatusFilter)}
            >
              <SelectTrigger className="h-7 text-xs w-[145px] bg-card border-border/80">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-popover border-border text-foreground text-xs">
                <SelectItem value="ALL">{t("settings.developer.filter_all_statuses")}</SelectItem>
                <SelectItem value="PAID">{t("billing.status_paid")}</SelectItem>
                <SelectItem value="PENDING">{t("common.pending")}</SelectItem>
                <SelectItem value="OVERDUE">{t("observability.filter_overdue")}</SelectItem>
              </SelectContent>
            </Select>
          }
        />
      }
    >
      <BillingInvoicesTable
        invoices={filteredInvoices}
        isLoading={isInvoicesLoading}
        tenantSlug={license?.organizationSlug}
        flush
      />
    </EnterpriseCommandCenterShell>
  );
}
