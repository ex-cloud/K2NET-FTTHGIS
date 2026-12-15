import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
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
import { Banknote, Coins, CreditCard, Receipt, Wallet } from "lucide-react";
import { apiClient } from "../../../lib/api-client";
import { useProjects } from "../../../hooks/useProjects";

interface SubscriberPaymentRecord {
  id: string;
  projectId: string;
  projectName?: string;
  invoiceId: string;
  invoiceNumber?: string;
  billingPeriod?: string;
  customerId: string;
  customerCode?: string;
  customerName?: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  channelCode?: string;
  externalTxId?: string;
  status: string;
  paidAt: string;
  recordedBy?: string;
  referenceNote?: string;
}

interface PaymentSummary {
  totalTransactions: number;
  settledCount: number;
  totalSettledAmount: number;
  onlinePgAmount: number;
  manualAmount: number;
}

function buildPaymentColumns(
  t: ReturnType<typeof useTranslation>["t"],
  formatCurrency: (val: number) => string
): ColumnDef<SubscriberPaymentRecord>[] {
  return [
    {
      accessorKey: "invoiceNumber",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("billing.bss_ledger_col_tx")} />,
      cell: ({ row }) => (
        <div className="font-mono text-xs">
          <div className="font-semibold text-foreground">{row.original.invoiceNumber || "—"}</div>
          <div className="text-[10px] text-muted-foreground truncate max-w-[220px]">
            {row.original.externalTxId || row.original.id}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "customerName",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("billing.bss_sub_col_subscriber")} />,
      cell: ({ row }) => (
        <div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-foreground">{row.original.customerName || row.original.customerCode}</span>
            <Badge variant="outline" className="text-[10px] font-mono">{row.original.customerCode}</Badge>
          </div>
          <div className="text-[11px] text-muted-foreground">{row.original.projectName || "—"}</div>
        </div>
      ),
    },
    {
      accessorKey: "paymentMethod",
      header: () => <span>{t("billing.bss_ledger_col_method")}</span>,
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5">
          <Badge variant="outline" className="text-[10px] font-mono">{row.original.paymentMethod}</Badge>
          {row.original.channelCode && (
            <span className="font-mono text-[11px] text-muted-foreground">{row.original.channelCode}</span>
          )}
        </div>
      ),
    },
    {
      accessorKey: "amount",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("billing.bss_ledger_col_amount")} />,
      cell: ({ row }) => (
        <div className="font-mono text-xs">
          <div className="font-semibold text-foreground">{formatCurrency(Number(row.original.amount || 0))}</div>
          <div className="text-[10px] text-muted-foreground">
            {row.original.paidAt ? new Date(row.original.paidAt).toLocaleString() : "—"}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "recordedBy",
      header: () => <span>{t("billing.bss_ledger_col_actor")}</span>,
      cell: ({ row }) => (
        <div className="text-xs text-muted-foreground">
          <div className="font-mono text-[11px] text-foreground">{row.original.recordedBy || "system"}</div>
          {row.original.referenceNote && (
            <div className="text-[10px] truncate max-w-[180px]">{row.original.referenceNote}</div>
          )}
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: () => <span>{t("common.status")}</span>,
      cell: ({ row }) => (
        <Badge variant={row.original.status === "SETTLED" ? "secondary" : "outline"} className="text-[10px] font-mono">
          {row.original.status}
        </Badge>
      ),
    },
  ];
}

export function CustomerPaymentsPage() {
  const { t, formatCurrency } = useTranslation();
  const [searchQuery, setSearchQuery] = React.useState("");
  const [methodFilter, setMethodFilter] = React.useState("ALL");
  const [projectFilter, setProjectFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const { projects = [] } = useProjects();

  const { data: pageData, isLoading, isFetching, refetch } = useQuery<{ content?: SubscriberPaymentRecord[] }>({
    queryKey: ["bss-customer-payments", projectFilter],
    queryFn: () => {
      const qs = projectFilter !== "ALL" ? `&projectId=${encodeURIComponent(projectFilter)}` : "";
      return apiClient<{ content?: SubscriberPaymentRecord[] }>(`/api/v1/bss/payments?size=200${qs}`);
    },
    staleTime: 20 * 1000,
  });

  const { data: summary } = useQuery<PaymentSummary>({
    queryKey: ["bss-customer-payments-summary", projectFilter],
    queryFn: () =>
      apiClient<PaymentSummary>(
        `/api/v1/bss/payments/summary${projectFilter !== "ALL" ? `?projectId=${encodeURIComponent(projectFilter)}` : ""}`
      ),
    staleTime: 20 * 1000,
  });

  const payments = React.useMemo(() => pageData?.content || [], [pageData]);

  const filtered = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return payments.filter((p) => {
      const matchMethod = methodFilter === "ALL" || p.paymentMethod === methodFilter;
      const matchQ =
        !q ||
        (p.invoiceNumber || "").toLowerCase().includes(q) ||
        (p.externalTxId || "").toLowerCase().includes(q) ||
        (p.customerName || "").toLowerCase().includes(q) ||
        (p.customerCode || "").toLowerCase().includes(q);
      return matchMethod && matchQ;
    });
  }, [payments, searchQuery, methodFilter]);

  const columns = React.useMemo(() => buildPaymentColumns(t, formatCurrency), [t, formatCurrency]);

  return (
    <EnterpriseCommandCenterShell
      icon={<Wallet className="size-5" />}
      title={t("billing.bss_ledger_title")}
      description={t("billing.bss_ledger_subtitle")}
      compactView={compactView}
      metaChips={[{ label: t("billing.bss_ledger_kpi_tx"), count: summary?.totalTransactions ?? payments.length }]}
      kpiGrid={
        <EnterpriseKpiGrid columns={4}>
          <RichKpiCard
            title={t("billing.bss_ledger_kpi_settled")}
            value={isLoading ? "..." : formatCurrency(Number(summary?.totalSettledAmount ?? 0))}
            description={t("billing.bss_ledger_kpi_settled_sub", { count: summary?.settledCount ?? 0 })}
            icon={<Coins className="size-3.5" />}
          />
          <RichKpiCard
            title={t("billing.bss_ledger_kpi_online")}
            value={isLoading ? "..." : formatCurrency(Number(summary?.onlinePgAmount ?? 0))}
            description={t("billing.bss_ledger_kpi_online_sub")}
            icon={<CreditCard className="size-3.5" />}
          />
          <RichKpiCard
            title={t("billing.bss_ledger_kpi_manual")}
            value={isLoading ? "..." : formatCurrency(Number(summary?.manualAmount ?? 0))}
            description={t("billing.bss_ledger_kpi_manual_sub")}
            icon={<Banknote className="size-3.5" />}
          />
          <RichKpiCard
            title={t("billing.bss_ledger_kpi_tx")}
            value={isLoading ? "..." : (summary?.totalTransactions ?? payments.length)}
            description={t("billing.bss_ledger_kpi_tx_sub")}
            icon={<Receipt className="size-3.5" />}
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
              <Select value={methodFilter} onValueChange={setMethodFilter}>
                <SelectTrigger className="h-7 w-[140px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL" className="text-xs">{t("common.all")}</SelectItem>
                  <SelectItem value="CASH" className="text-xs">CASH</SelectItem>
                  <SelectItem value="BANK_TRANSFER" className="text-xs">BANK_TRANSFER</SelectItem>
                  <SelectItem value="XENDIT" className="text-xs">XENDIT</SelectItem>
                  <SelectItem value="MIDTRANS" className="text-xs">MIDTRANS</SelectItem>
                  <SelectItem value="TRIPAY" className="text-xs">TRIPAY</SelectItem>
                  <SelectItem value="DUITKU" className="text-xs">DUITKU</SelectItem>
                </SelectContent>
              </Select>
            </div>
          }
        />
      }
    >
      <DataTable
        columns={columns}
        data={filtered}
        isLoading={isLoading}
        density="compact"
        showPagination={filtered.length > 15}
        pageSize={15}
        containerClassName="border-0 rounded-none shadow-none bg-transparent"
        emptyState={{
          icon: <Wallet className="size-6 text-muted-foreground" />,
          title: t("common.no_results"),
          description: t("billing.bss_ledger_subtitle"),
        }}
      />
    </EnterpriseCommandCenterShell>
  );
}
