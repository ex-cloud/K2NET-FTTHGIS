import * as React from "react";
import {
  Server,
  Network,
  HardDrive,
  Activity,
  AlertTriangle,
  Layers,
  Users,
  Building2,
  Box,
  Radio,
  UserCheck,
  type LucideIcon,
} from "lucide-react";
import { Card } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { TenantLicenseDetails } from "../../hooks/useTenantLicense";
import { useTenantSubscription, type SubscriptionSummary } from "../../hooks/useTenantSubscription";

interface QuotaUtilizationMetersProps {
  license: TenantLicenseDetails | null | undefined;
}

interface QuotaMetricItem {
  id: string;
  title: string;
  icon: LucideIcon;
  used: number;
  max: number;
  unit: string;
  percent: number;
}

function calcProjectItem(
  license: TenantLicenseDetails | null | undefined,
  summary: SubscriptionSummary | null | undefined,
  title: string
): QuotaMetricItem {
  const max =
    summary?.effectiveMaxProjects ??
    summary?.maxProjects ??
    license?.overrideMaxProjects ??
    license?.entitlements?.maxProjects ??
    1;
  const used = summary?.usedProjects ?? 0;
  return {
    id: "projects",
    title,
    icon: Layers,
    used,
    max,
    unit: "Proj",
    percent: Math.min(100, Math.round((used / Math.max(1, max)) * 100)),
  };
}

function calcOltItem(
  license: TenantLicenseDetails | null | undefined,
  summary: SubscriptionSummary | null | undefined,
  title: string
): QuotaMetricItem {
  const max =
    summary?.effectiveMaxOlts ??
    summary?.maxOlts ??
    license?.overrideMaxOlts ??
    license?.entitlements?.maxOlts ??
    1;
  const used = summary?.usedOlts ?? 0;
  return {
    id: "olts",
    title,
    icon: Server,
    used,
    max,
    unit: "OLT",
    percent: Math.min(100, Math.round((used / Math.max(1, max)) * 100)),
  };
}

function calcOdpItem(
  license: TenantLicenseDetails | null | undefined,
  summary: SubscriptionSummary | null | undefined,
  title: string
): QuotaMetricItem {
  const max =
    summary?.effectiveMaxOdps ??
    summary?.maxOdps ??
    license?.overrideMaxOdps ??
    license?.entitlements?.maxOdps ??
    50;
  const used = summary?.usedOdps ?? 0;
  return {
    id: "odps",
    title,
    icon: Network,
    used,
    max,
    unit: "ODP",
    percent: Math.min(100, Math.round((used / Math.max(1, max)) * 100)),
  };
}

function calcStorageItem(
  license: TenantLicenseDetails | null | undefined,
  summary: SubscriptionSummary | null | undefined,
  title: string
): QuotaMetricItem {
  const max =
    summary?.maxStorageGb ??
    license?.overrideMaxStorageGb ??
    license?.entitlements?.maxStorageGb ??
    2;
  const used = summary?.usedStorageGb ?? 0;
  return {
    id: "storage",
    title,
    icon: HardDrive,
    used: used > 0 && used < 0.1 ? Number(used.toFixed(3)) : Number(used.toFixed(1)),
    max,
    unit: "GB",
    percent: Math.min(100, Math.round((used / Math.max(1, max)) * 100)),
  };
}

function calcApiItem(
  summary: SubscriptionSummary | null | undefined,
  title: string
): QuotaMetricItem {
  const max = summary?.apiRateLimitMax ?? 500;
  const used = summary?.apiRateLimitUsed ?? 0;
  return {
    id: "api",
    title,
    icon: Activity,
    used,
    max,
    unit: "RPM",
    percent: Math.min(100, Math.round((used / Math.max(1, max)) * 100)),
  };
}

function firstNum(fallback: number, ...vals: Array<number | null | undefined>): number {
  for (const v of vals) {
    if (typeof v === "number") return v;
  }
  return fallback;
}

function calcSimpleItem(
  id: string,
  title: string,
  icon: LucideIcon,
  used: number,
  max: number,
  unit: string
): QuotaMetricItem {
  return {
    id,
    title,
    icon,
    used,
    max,
    unit,
    percent: Math.min(100, Math.round((used / Math.max(1, max)) * 100)),
  };
}

function resolveQuotaMetrics(
  license: TenantLicenseDetails | null | undefined,
  summary: SubscriptionSummary | null | undefined,
  quotaSummary: { usedCustomers?: number; maxCustomers?: number; effectiveMaxCustomers?: number } | undefined,
  t: (key: string) => string
): QuotaMetricItem[] {
  const maxPops = firstNum(1, summary?.effectiveMaxPops, summary?.maxPops);
  const maxOdcs = firstNum(10, summary?.effectiveMaxOdcs, summary?.maxOdcs, license?.overrideMaxOdcs, license?.entitlements?.maxOdcs);
  const maxRadiusNas = firstNum(1, summary?.effectiveMaxRadiusNas, summary?.maxRadiusNas);
  const maxMembers = firstNum(3, summary?.effectiveMaxMembers, summary?.maxMembers);
  const customersMax = firstNum(100, quotaSummary?.effectiveMaxCustomers, quotaSummary?.maxCustomers, summary?.effectiveMaxCustomers, summary?.maxCustomers);
  const customersUsed = Math.max(firstNum(0, quotaSummary?.usedCustomers), firstNum(0, summary?.usedCustomers));

  return [
    calcProjectItem(license, summary, t("license.tenant.quota_projects")),
    calcSimpleItem("pops", t("license.tenant.quota_pops"), Building2, firstNum(0, summary?.usedPops), maxPops, "POP"),
    calcOltItem(license, summary, t("license.tenant.quota_olts")),
    calcSimpleItem("odcs", t("license.tenant.quota_odcs"), Box, firstNum(0, summary?.usedOdcs), maxOdcs, "ODC"),
    calcOdpItem(license, summary, t("license.tenant.quota_odps")),
    calcSimpleItem("radius_nas", t("license.tenant.quota_radius_nas"), Radio, firstNum(0, summary?.usedRadiusNas), maxRadiusNas, "NAS"),
    calcSimpleItem("customers", t("license.tenant.quota_customers"), Users, customersUsed, customersMax, "Subs"),
    calcSimpleItem("members", t("license.tenant.quota_members"), UserCheck, firstNum(0, summary?.usedMembers), maxMembers, "Seats"),
    calcStorageItem(license, summary, t("license.tenant.quota_storage")),
    calcApiItem(summary, t("license.tenant.quota_api_rpm")),
  ];
}

function QuotaMetricCard({ item }: { item: QuotaMetricItem }) {
  const Icon = item.icon;
  const isNearLimit = item.percent >= 90;

  return (
    <div className="p-3.5 rounded-lg border border-border/70 bg-muted/20 space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-muted/60 text-foreground border border-border/60">
            <Icon className="h-3.5 w-3.5" />
          </div>
          <span className="text-xs font-medium text-foreground">
            {item.title}
          </span>
        </div>
        {isNearLimit && (
          <AlertTriangle className="h-3.5 w-3.5 text-foreground/80 shrink-0" />
        )}
      </div>

      <div className="flex items-baseline justify-between text-xs">
        <span className="font-mono text-foreground font-semibold text-sm">
          {item.used.toLocaleString()}{" "}
          <span className="text-xs font-normal text-muted-foreground">
            / {item.max.toLocaleString()} {item.unit}
          </span>
        </span>
        <span className="font-mono text-[11px] text-muted-foreground">
          {item.percent}%
        </span>
      </div>

      <div className="w-full bg-muted/60 rounded-full h-1.5 overflow-hidden border border-border/40">
        <div
          className="bg-foreground h-1.5 rounded-full transition-all duration-300"
          style={{ width: `${item.percent}%` }}
        />
      </div>
    </div>
  );
}

export function QuotaUtilizationMeters({ license }: QuotaUtilizationMetersProps) {
  const { t } = useTranslation();
  const { summary, quotaSummary } = useTenantSubscription();

  const entitlements = license?.entitlements;
  const quotaItems = React.useMemo(
    () => resolveQuotaMetrics(license, summary, quotaSummary, t as (k: string) => string),
    [license, quotaSummary, summary, t]
  );

  return (
    <Card className="p-5 border-border/80 bg-card shadow-2xs space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-foreground tracking-tight">
            {t("license.tenant.quota_utilization_title")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("license.tenant.quota_utilization_desc")}
          </p>
        </div>
        {entitlements?.calculationSource && (
          <span className="text-[10px] font-mono text-muted-foreground uppercase bg-muted/40 px-2 py-0.5 rounded border border-border/60">
            {entitlements.calculationSource}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {quotaItems.map((item) => (
          <QuotaMetricCard key={item.id} item={item} />
        ))}
      </div>
    </Card>
  );
}
