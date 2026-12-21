import { Link } from "@tanstack/react-router";
import {
  MapPin,
  HardDrive,
  FolderOpen,
  Cpu,
  TrendingUp,
  Download,
  Zap,
  Activity,
  Server,
  Radio,
  Box,
  Users,
  UserCheck,
  Building2,
} from "lucide-react";
import {
  PageLayout,
  PageHero,
  Card,
  Button,
  Progress,
} from "@k2net/ui";
import { useTenantSubscription } from "../../hooks/useTenantSubscription";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";

interface UsageMetricCardItem {
  id: string;
  title: string;
  consumedNum: number;
  limitNum: number;
  consumed: string;
  limit: string;
  percent: number;
  unit: string;
  subText?: string;
  icon: typeof MapPin;
  status: string;
  isCritical: boolean;
}

const USAGE_TIER_DEFAULTS: Record<string, { pops: number; olts: number; odcs: number; radiusNas: number; customers: number }> = {
  free: { pops: 1, olts: 1, odcs: 10, radiusNas: 1, customers: 100 },
  starter: { pops: 3, olts: 3, odcs: 50, radiusNas: 3, customers: 500 },
  pro: { pops: 15, olts: 12, odcs: 500, radiusNas: 15, customers: 5000 },
  enterprise: { pops: 100, olts: 60, odcs: 2000, radiusNas: 100, customers: 25000 },
};

function firstNum(fallback: number, ...vals: Array<number | null | undefined>): number {
  for (const v of vals) {
    if (typeof v === "number") return v;
  }
  return fallback;
}

function calcPercent(used: number, max: number): number {
  return max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
}

function makeMetric(
  params: {
    id: string;
    title: string;
    used: number;
    max: number;
    consumed: string;
    limit: string;
    unit: string;
    icon: typeof MapPin;
    subText?: string;
    percentOverride?: number;
  },
  normalLabel: string,
  criticalLabel: string
): UsageMetricCardItem {
  const percent = params.percentOverride ?? calcPercent(params.used, params.max);
  const isCritical = percent >= 90;
  return {
    id: params.id,
    title: params.title,
    consumedNum: params.used,
    limitNum: params.max,
    consumed: params.consumed,
    limit: params.limit,
    percent,
    unit: params.unit,
    subText: params.subText,
    icon: params.icon,
    status: isCritical ? criticalLabel : normalLabel,
    isCritical,
  };
}

export function UsagePage() {
  const { t, formatNumber } = useTranslation();
  const {
    summary,
    tier,
    planName,
    usedProjects,
    maxProjects,
    projectPercentage,
    usedOdps,
    maxOdps,
    odpPercentage,
    maxMembers,
    usedStorageGb,
    maxStorageGb,
    storagePercentage,
    trialDaysRemaining,
    isBoosterActive,
    boosterDaysRemaining,
  } = useTenantSubscription();

  const defaults = USAGE_TIER_DEFAULTS[tier] ?? USAGE_TIER_DEFAULTS.free;
  const usedPops = firstNum(0, summary?.usedPops);
  const maxPops = firstNum(defaults.pops, summary?.effectiveMaxPops, summary?.maxPops);
  const usedOlts = firstNum(0, summary?.usedOlts);
  const maxOlts = firstNum(defaults.olts, summary?.effectiveMaxOlts, summary?.maxOlts);
  const usedOdcs = firstNum(0, summary?.usedOdcs);
  const maxOdcs = firstNum(defaults.odcs, summary?.effectiveMaxOdcs, summary?.maxOdcs);
  const usedRadiusNas = firstNum(0, summary?.usedRadiusNas);
  const maxRadiusNas = firstNum(defaults.radiusNas, summary?.effectiveMaxRadiusNas, summary?.maxRadiusNas);
  const usedCustomers = firstNum(0, summary?.usedCustomers);
  const maxCustomers = firstNum(defaults.customers, summary?.effectiveMaxCustomers, summary?.maxCustomers);
  const usedMembers = firstNum(0, summary?.usedMembers);
  const apiRateMax = firstNum(5000, summary?.apiRateLimitMax);
  const apiRateUsed = firstNum(0, summary?.apiRateLimitUsed);
  const apiRequests24h = firstNum(apiRateUsed, summary?.apiRequests24h);

  const normalLbl = t("common.normal").toUpperCase();
  const criticalLbl = t("common.critical").toUpperCase();

  const usageMetrics: UsageMetricCardItem[] = [
    makeMetric({ id: "projects", title: t("license.tenant.quota_projects"), used: usedProjects, max: maxProjects, consumed: formatNumber(usedProjects), limit: `/ ${formatNumber(maxProjects)}`, unit: t("nav.projects"), icon: MapPin, percentOverride: projectPercentage }, normalLbl, criticalLbl),
    makeMetric({ id: "pops", title: t("license.tenant.quota_pops"), used: usedPops, max: maxPops, consumed: `${formatNumber(usedPops)} POP`, limit: `/ ${formatNumber(maxPops)} Max`, unit: "POP", icon: Building2 }, normalLbl, criticalLbl),
    makeMetric({ id: "olts", title: t("license.tenant.quota_olts"), used: usedOlts, max: maxOlts, consumed: `${formatNumber(usedOlts)} OLT`, limit: `/ ${formatNumber(maxOlts)} Max`, unit: "OLT", icon: Server }, normalLbl, criticalLbl),
    makeMetric({ id: "odcs", title: t("license.tenant.quota_odcs"), used: usedOdcs, max: maxOdcs, consumed: `${formatNumber(usedOdcs)} ODC`, limit: `/ ${formatNumber(maxOdcs)} Max`, unit: "ODC", icon: Box }, normalLbl, criticalLbl),
    makeMetric({ id: "odps", title: t("license.tenant.quota_odps"), used: usedOdps, max: maxOdps, consumed: `${formatNumber(usedOdps)} ODP`, limit: `/ ${formatNumber(maxOdps)} Max`, unit: "ODP", icon: Cpu, percentOverride: odpPercentage }, normalLbl, criticalLbl),
    makeMetric({ id: "radius_nas", title: t("license.tenant.quota_radius_nas"), used: usedRadiusNas, max: maxRadiusNas, consumed: `${formatNumber(usedRadiusNas)} NAS`, limit: `/ ${formatNumber(maxRadiusNas)} Max`, unit: "NAS", icon: Radio }, normalLbl, criticalLbl),
    makeMetric({ id: "subscribers", title: t("license.tenant.quota_customers"), used: usedCustomers, max: maxCustomers, consumed: formatNumber(usedCustomers), limit: `/ ${formatNumber(maxCustomers)} Max`, unit: t("projects.unit_subscribers"), icon: Users }, normalLbl, criticalLbl),
    makeMetric({ id: "members", title: t("license.tenant.quota_members"), used: usedMembers, max: maxMembers, consumed: formatNumber(usedMembers), limit: `/ ${formatNumber(maxMembers)} Max`, unit: "Seats", icon: UserCheck }, normalLbl, criticalLbl),
    makeMetric({ id: "storage", title: t("license.tenant.quota_storage"), used: Number(usedStorageGb.toFixed(1)), max: maxStorageGb, consumed: `${usedStorageGb.toFixed(1)} GB`, limit: `/ ${formatNumber(maxStorageGb)} GB`, unit: "GB", icon: HardDrive, percentOverride: storagePercentage }, normalLbl, criticalLbl),
    makeMetric({ id: "api", title: t("license.tenant.quota_api_rpm"), used: apiRateUsed, max: apiRateMax, consumed: `${formatNumber(apiRateUsed)} Req/1h`, limit: `/ ${formatNumber(apiRateMax)} RPM`, unit: "RPM", subText: t("billing.usage_api_24h_sub", { count: formatNumber(apiRequests24h) }), icon: Zap }, normalLbl, criticalLbl),
  ];

  const handleExport = () => {
    const headers = ["Metric", "Used", "Limit", "Unit", "Utilization (%)", "Status"];
    const rows = usageMetrics.map((m) => [
      `"${m.title.replace(/"/g, '""')}"`,
      m.consumedNum,
      m.limitNum,
      `"${m.unit.replace(/"/g, '""')}"`,
      m.percent,
      m.status,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `k2net-quota-usage-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(t("billing.usage_export_success"));
  };

  return (
    <PageLayout variant="dashboard" spaceY="space-y-6">
      <PageHero
        title={t("nav.usage_quota")}
        subtitle={t("billing.cycle_quota_usage", { plan: planName })}
        icon={Activity}
        actions={
          <div className="flex items-center gap-2">
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs font-medium gap-1.5 border-border/80 rounded-md cursor-pointer"
            >
              <Link to="/usage/files">
                <FolderOpen className="h-3.5 w-3.5" />
                {t("workspace.fm_btn_manage_files")}
              </Link>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleExport}
              className="h-7 px-2.5 text-xs font-medium gap-1.5 border-border/80 rounded-md cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              {t("common.export")}
            </Button>
          </div>
        }
      />

      {/* Metric Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {usageMetrics.map((m) => {
          const Icon = m.icon;
          return (
            <Card key={m.id} className="p-4 border-border/60 bg-card space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-xs font-bold text-foreground truncate">{m.title}</h4>
                    <span className="text-[10px] text-muted-foreground font-mono">
                      {m.subText || m.unit}
                    </span>
                  </div>
                </div>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full border shrink-0 ${
                    m.isCritical
                      ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                      : "bg-primary/10 text-primary border-primary/20"
                  }`}
                >
                  {m.status}
                </span>
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="font-bold text-foreground">{m.consumed}</span>
                  <span className="text-muted-foreground">{m.limit}</span>
                </div>
                <Progress value={m.percent} className="h-2" />
                <span className="text-[10px] text-muted-foreground block text-right font-mono">
                  {m.percent}%
                </span>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Historical Usage Breakdown Card */}
      <Card className="p-5 border-border/60 bg-card space-y-3 shadow-xs">
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
              {planName}
            </h3>
            <p className="text-[11px] text-muted-foreground">
              {trialDaysRemaining > 0
                ? `${trialDaysRemaining} ${t("billing.days_remaining")}`
                : t("billing.active")}{" "}
              • Status: {summary?.status || "ACTIVE"}
            </p>
          </div>
          {isBoosterActive && (
            <span className="text-xs font-mono font-bold text-amber-500">
              Booster ({boosterDaysRemaining})
            </span>
          )}
        </div>

        <div className="rounded-lg bg-muted/30 p-3 border border-border/40 text-xs text-muted-foreground leading-relaxed flex items-start gap-2">
          <TrendingUp className="h-4 w-4 text-primary shrink-0 mt-0.5" />
          <span>{t("observability.throughput_chart_desc")}</span>
        </div>
      </Card>
    </PageLayout>
  );
}
