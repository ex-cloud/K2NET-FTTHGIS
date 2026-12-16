import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  RichKpiCard,
  EnterpriseToolbar,
  DataTable,
  DataTableColumnHeader,
  Badge,
  Button,
  Card,
  MonthPicker,
  type ColumnDef,
} from "@k2net/ui";
import { BarChart3, Wallet, Users, TrendingUp, Home, Network, AlertTriangle, Package, Download } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from "recharts";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";

interface ProjectBreakdownRow {
  projectId: string;
  projectName: string;
  popCount: number;
  homepassCount: number;
  activeSubscribers: number;
  takeUpRatePercent: number;
  odpUsedPorts: number;
  odpTotalPorts: number;
  odpUtilizationPercent: number;
  mrrIdr: number;
  activeOutages: number;
  activeIotAlarms: number;
}

interface ExecutiveIspAnalytics {
  billingPeriod: string;
  activeSubscribers: number;
  isolatedSubscribers: number;
  terminatedSubscribers: number;
  mrrIdr: number;
  arpuIdr: number;
  churnRatePercent: number;
  periodInvoiceCount: number;
  periodInvoicedIdr: number;
  periodCollectedIdr: number;
  overdueExposureIdr: number;
  collectionRatioPercent: number;
  totalHomepasses: number;
  totalOdpUsedPorts: number;
  totalOdpTotalPorts: number;
  takeUpRatePercent: number;
  odpUtilizationPercent: number;
  activeOutages: number;
  activeIotAlarms: number;
  totalUpstreamCapacityMbps: number;
  establishedUpstreamPeers: number;
  totalUpstreamPeers: number;
  monthlyUpstreamCostIdr: number;
  estimatedGrossMarginIdr: number;
  warehouseValuationIdr: number;
  installedOntCount: number;
  revenueTrend: Array<{
    period: string;
    invoicedIdr: number;
    collectedIdr: number;
    collectionRatioPercent: number;
  }>;
  projectBreakdown: ProjectBreakdownRow[];
}

function formatIdr(v: number): string {
  return `IDR ${Math.round(v || 0).toLocaleString("en-US")}`;
}

function escapeCsvCell(val: unknown): string {
  const s = val == null ? "" : String(val);
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

const EMPTY_ANALYTICS: ExecutiveIspAnalytics = {
  billingPeriod: "",
  activeSubscribers: 0,
  isolatedSubscribers: 0,
  terminatedSubscribers: 0,
  mrrIdr: 0,
  arpuIdr: 0,
  churnRatePercent: 0,
  periodInvoiceCount: 0,
  periodInvoicedIdr: 0,
  periodCollectedIdr: 0,
  overdueExposureIdr: 0,
  collectionRatioPercent: 0,
  totalHomepasses: 0,
  totalOdpUsedPorts: 0,
  totalOdpTotalPorts: 0,
  takeUpRatePercent: 0,
  odpUtilizationPercent: 0,
  activeOutages: 0,
  activeIotAlarms: 0,
  totalUpstreamCapacityMbps: 0,
  establishedUpstreamPeers: 0,
  totalUpstreamPeers: 0,
  monthlyUpstreamCostIdr: 0,
  estimatedGrossMarginIdr: 0,
  warehouseValuationIdr: 0,
  installedOntCount: 0,
  revenueTrend: [],
  projectBreakdown: [],
};

type TranslateFn = ReturnType<typeof useTranslation>["t"];

function ExecutiveKpiSection({
  summary,
  t,
}: {
  summary: ExecutiveIspAnalytics;
  t: TranslateFn;
}) {
  return (
    <div className="space-y-3">
      <EnterpriseKpiGrid columns={4}>
        <RichKpiCard
          title={t("inventory.exec_kpi_mrr")}
          value={formatIdr(summary.mrrIdr)}
          description={t("inventory.exec_kpi_mrr_sub", { active: summary.activeSubscribers, isolated: summary.isolatedSubscribers })}
          icon={<Wallet className="size-4" />}
        />
        <RichKpiCard
          title={t("inventory.exec_kpi_arpu")}
          value={formatIdr(summary.arpuIdr)}
          description={t("inventory.exec_kpi_arpu_sub", { churn: Number(summary.churnRatePercent).toFixed(1) })}
          icon={<Users className="size-4" />}
        />
        <RichKpiCard
          title={t("inventory.exec_kpi_collection")}
          value={`${Number(summary.collectionRatioPercent).toFixed(1)}%`}
          description={t("inventory.exec_kpi_collection_sub", { collected: formatIdr(summary.periodCollectedIdr), invoiced: formatIdr(summary.periodInvoicedIdr) })}
          icon={<TrendingUp className="size-4" />}
        />
        <RichKpiCard
          title={t("inventory.exec_kpi_margin")}
          value={formatIdr(summary.estimatedGrossMarginIdr)}
          description={t("inventory.exec_kpi_margin_sub", { cost: formatIdr(summary.monthlyUpstreamCostIdr) })}
          icon={<BarChart3 className="size-4" />}
        />
      </EnterpriseKpiGrid>
      <EnterpriseKpiGrid columns={4}>
        <RichKpiCard
          title={t("inventory.exec_kpi_takeup")}
          value={`${Number(summary.takeUpRatePercent).toFixed(2)}%`}
          description={t("inventory.exec_kpi_takeup_sub", { active: summary.activeSubscribers, hp: summary.totalHomepasses })}
          icon={<Home className="size-4" />}
        />
        <RichKpiCard
          title={t("inventory.exec_kpi_odp")}
          value={`${Number(summary.odpUtilizationPercent).toFixed(1)}%`}
          description={t("inventory.exec_kpi_odp_sub", { used: summary.totalOdpUsedPorts, total: summary.totalOdpTotalPorts })}
          icon={<Network className="size-4" />}
        />
        <RichKpiCard
          title={t("inventory.exec_kpi_reliability")}
          value={`${summary.activeOutages} / ${summary.activeIotAlarms}`}
          description={t("inventory.exec_kpi_reliability_sub", { outages: summary.activeOutages, alarms: summary.activeIotAlarms })}
          icon={<AlertTriangle className="size-4" />}
        />
        <RichKpiCard
          title={t("inventory.exec_kpi_warehouse")}
          value={formatIdr(summary.warehouseValuationIdr)}
          description={t("inventory.exec_kpi_warehouse_sub", { onts: summary.installedOntCount })}
          icon={<Package className="size-4" />}
        />
      </EnterpriseKpiGrid>
    </div>
  );
}

function buildProjectColumns(t: TranslateFn): ColumnDef<ProjectBreakdownRow>[] {
  return [
    {
      accessorKey: "projectName",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.exec_col_project")} />,
      cell: ({ row }) => (
        <div>
          <div className="text-xs font-medium text-foreground">{row.original.projectName}</div>
          <div className="text-[11px] font-mono text-muted-foreground">{row.original.popCount} POP</div>
        </div>
      ),
    },
    {
      accessorKey: "takeUpRatePercent",
      header: t("inventory.exec_col_homepasses"),
      cell: ({ row }) => (
        <div className="text-xs font-mono">
          <div>{Number(row.original.takeUpRatePercent).toFixed(2)}%</div>
          <div className="text-[11px] text-muted-foreground">
            {row.original.activeSubscribers} / {row.original.homepassCount} HP
          </div>
        </div>
      ),
    },
    {
      accessorKey: "odpUtilizationPercent",
      header: t("inventory.exec_col_odp"),
      cell: ({ row }) => (
        <div className="text-xs font-mono">
          <div>{Number(row.original.odpUtilizationPercent).toFixed(1)}%</div>
          <div className="text-[11px] text-muted-foreground">
            {row.original.odpUsedPorts} / {row.original.odpTotalPorts} ports
          </div>
        </div>
      ),
    },
    {
      accessorKey: "mrrIdr",
      header: t("inventory.exec_col_mrr"),
      cell: ({ row }) => <span className="text-xs font-mono font-medium">{formatIdr(row.original.mrrIdr)}</span>,
    },
    {
      accessorKey: "activeOutages",
      header: t("inventory.exec_col_health"),
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5">
          <Badge variant={row.original.activeOutages > 0 ? "destructive" : "outline"} className="text-[10px] font-medium font-mono">
            {row.original.activeOutages} Outage
          </Badge>
          <Badge variant={row.original.activeIotAlarms > 0 ? "destructive" : "outline"} className="text-[10px] font-medium font-mono">
            {row.original.activeIotAlarms} IoT Alarm
          </Badge>
        </div>
      ),
    },
  ];
}

export function ExecutiveIspAnalyticsPage() {
  const { t } = useTranslation();
  const [period, setPeriod] = React.useState(() => new Date().toISOString().slice(0, 7));
  const [searchQuery, setSearchQuery] = React.useState("");
  const [compactView, setCompactView] = React.useState(false);

  const { data, isLoading, isFetching, refetch } = useQuery<ExecutiveIspAnalytics>({
    queryKey: ["executive-isp-analytics", period],
    queryFn: () => apiClient<ExecutiveIspAnalytics>(`/api/v1/analytics/executive/summary?period=${encodeURIComponent(period)}`),
    staleTime: 20 * 1000,
  });

  const summary = data ?? EMPTY_ANALYTICS;

  const rows = React.useMemo(() => {
    const raw = summary.projectBreakdown;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((r) => r.projectName.toLowerCase().includes(q));
  }, [summary.projectBreakdown, searchQuery]);

  const handleExportCsv = () => {
    if (!data) return;
    const headers = [
      "Period", "ProjectName", "POPCount", "Homepasses", "ActiveSubscribers",
      "TakeUpRatePct", "OdpUsedPorts", "OdpTotalPorts", "OdpUtilPct",
      "ActiveMrrIDR", "ActiveOutages", "ActiveIotAlarms",
    ];
    const lines = [
      headers.join(","),
      ...rows.map((r) =>
        [
          data.billingPeriod, r.projectName, r.popCount, r.homepassCount, r.activeSubscribers,
          r.takeUpRatePercent, r.odpUsedPorts, r.odpTotalPorts, r.odpUtilizationPercent,
          r.mrrIdr, r.activeOutages, r.activeIotAlarms,
        ].map(escapeCsvCell).join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `k2net-executive-isp-analytics-${data.billingPeriod}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success(t("inventory.exec_toast_exported"));
  };

  const columns = React.useMemo(() => buildProjectColumns(t), [t]);

  return (
    <EnterpriseCommandCenterShell
      icon={<BarChart3 className="size-5" />}
      title={t("inventory.exec_title")}
      description={t("inventory.exec_subtitle")}
      compactView={compactView}
      metaChips={[
        { label: t("inventory.exec_chip_active_subs"), count: summary.activeSubscribers },
        { label: t("inventory.exec_kpi_reliability"), count: summary.activeOutages + summary.activeIotAlarms, variant: "muted" },
      ]}
      kpiGrid={<ExecutiveKpiSection summary={summary} t={t} />}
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
            <div className="w-40">
              <MonthPicker value={period} onChange={setPeriod} />
            </div>
          }
          primaryAction={
            <Button size="sm" variant="outline" disabled={!data || rows.length === 0} onClick={handleExportCsv} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              <Download className="size-3.5" />
              {t("inventory.exec_btn_export")}
            </Button>
          }
        />
      }
    >
      <div className="space-y-4">
        <div className="p-4 border-b border-border/70">
          <Card className="p-4 border-border bg-card space-y-3">
            <div className="text-xs font-medium text-foreground">{t("inventory.exec_chart_title")}</div>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summary.revenueTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="period" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                  <YAxis tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                  <Tooltip contentStyle={{ backgroundColor: "var(--card)", borderColor: "var(--border)", fontSize: "12px" }} />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Bar dataKey="invoicedIdr" name={t("inventory.exec_chart_invoiced")} fill="var(--muted-foreground)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="collectedIdr" name={t("inventory.exec_chart_collected")} fill="var(--foreground)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>
        <DataTable columns={columns} data={rows} isLoading={isLoading} density="compact" containerClassName="border-0 rounded-none shadow-none bg-transparent" />
      </div>
    </EnterpriseCommandCenterShell>
  );
}
