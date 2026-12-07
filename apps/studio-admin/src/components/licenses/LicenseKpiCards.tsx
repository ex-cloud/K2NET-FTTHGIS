import * as React from "react";
import { EnterpriseKpiGrid, RichKpiCard, Skeleton } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { CheckCircle, Clock, TrendingUp, ShieldCheck } from "lucide-react";
import type { LicenseOverviewKpi, LicenseItem } from "@/hooks/useOrganizationLicenses";

export interface LicenseKpiCardsProps {
  overview?: LicenseOverviewKpi;
  licenses?: LicenseItem[];
  loading?: boolean;
}

function formatIdr(val?: number): string {
  if (typeof val !== "number" || Number.isNaN(val) || val <= 0) return "Rp 0";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(val);
}

function calculateTiers(overview?: LicenseOverviewKpi, licenses: LicenseItem[] = []) {
  const dist = overview?.tierDistribution;
  let enterprise = 0;
  let pro = 0;
  let starter = 0;

  if (dist && Object.keys(dist).length > 0) {
    enterprise = dist.ENTERPRISE ?? dist.enterprise ?? 0;
    pro = dist.PRO ?? dist.pro ?? 0;
    starter = dist.STARTER ?? dist.starter ?? 0;
  } else {
    for (const lic of licenses) {
      const plan = lic.planName?.toUpperCase();
      if (plan === "ENTERPRISE") enterprise++;
      else if (plan === "PRO") pro++;
      else if (plan === "STARTER") starter++;
    }
  }
  return { enterprise, pro, starter };
}

function computeLicenseMetrics(
  overview?: LicenseOverviewKpi,
  licenses: LicenseItem[] = []
) {
  const total = overview?.totalLicenses ?? licenses.length;
  const active =
    overview?.activeLicenses ?? licenses.filter((l) => l.status === "ACTIVE").length;
  const grace =
    overview?.gracePeriodLicenses ??
    licenses.filter((l) => l.status === "GRACE_PERIOD").length;

  const expiring =
    typeof overview?.expiringIn30Days === "number"
      ? overview.expiringIn30Days
      : licenses.filter(
          (l) =>
            l.status === "ACTIVE" &&
            typeof l.daysRemaining === "number" &&
            l.daysRemaining <= 30 &&
            l.daysRemaining >= 0
        ).length;

  const revoked =
    overview?.suspendedLicenses ??
    licenses.filter((l) => l.status === "REVOKED" || l.status === "SUSPENDED").length;

  const { enterprise, pro, starter } = calculateTiers(overview, licenses);
  const offline = licenses.filter(
    (lic) =>
      (lic.activationType?.toUpperCase() || "").includes("OFFLINE") ||
      Boolean(lic.machineFingerprint)
  ).length;
  const online = Math.max(0, total - offline);

  const atRiskCount = grace + expiring;
  const activePct = total > 0 ? Math.round((active / total) * 100) : 0;
  const highTierRatio =
    total > 0 ? Math.min(100, Math.round(((enterprise + pro) / total) * 100)) : 0;
  const validCount = Math.max(0, total - revoked);
  const compliancePct = total > 0 ? Math.round((validCount / total) * 100) : 0;
  const mrr = overview?.monthlyRecurringRevenue ?? 0;

  return {
    total,
    active,
    activePct,
    grace,
    expiring,
    atRiskCount,
    revoked,
    compliancePct,
    mrr,
    enterprise,
    pro,
    starter,
    highTierRatio,
    offline,
    online,
  };
}

export function LicenseKpiCards({
  overview,
  licenses = [],
  loading,
}: LicenseKpiCardsProps) {
  const { t } = useTranslation();
  const m = computeLicenseMetrics(overview, licenses);

  const integritySubValue =
    m.total === 0
      ? t("license.kpi.ed25519_standard")
      : m.revoked === 0
      ? t("license.kpi.ed25519_verified")
      : t("license.kpi.revoked_count", { count: m.revoked });

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("license.kpi.active_licenses")}
        value={loading ? <Skeleton className="h-7 w-12" /> : m.active}
        subValue={loading ? undefined : `${m.activePct}%`}
        description={
          m.total > 0
            ? t("license.kpi.active_ratio", { active: m.active, total: m.total })
            : t("license.kpi.no_licenses")
        }
        icon={<CheckCircle className="h-3.5 w-3.5 text-primary" />}
      />

      <RichKpiCard
        title={t("license.kpi.expiring_grace")}
        value={
          loading ? (
            <Skeleton className="h-7 w-12" />
          ) : (
            <span className={m.atRiskCount > 0 ? "text-amber-500" : "text-foreground"}>
              {m.atRiskCount}
            </span>
          )
        }
        subValue={
          loading
            ? undefined
            : m.atRiskCount > 0
            ? t("license.kpi.attention_needed")
            : t("license.kpi.healthy")
        }
        description={
          m.total > 0
            ? t("license.kpi.grace_expiring_desc", {
                grace: m.grace,
                expiring: m.expiring,
              })
            : t("license.kpi.no_licenses")
        }
        icon={<Clock className="h-3.5 w-3.5 text-amber-500" />}
      />

      <RichKpiCard
        title={t("license.kpi.platform_mrr")}
        value={loading ? <Skeleton className="h-7 w-24" /> : formatIdr(m.mrr)}
        subValue={loading ? undefined : m.total > 0 ? `${m.highTierRatio}% Ent/Pro` : "0%"}
        description={
          m.total > 0
            ? t("license.kpi.tier_breakdown_desc", {
                enterprise: m.enterprise,
                pro: m.pro,
                starter: m.starter,
              })
            : t("license.kpi.no_licenses")
        }
        icon={<TrendingUp className="h-3.5 w-3.5 text-primary" />}
      />

      <RichKpiCard
        title={t("license.kpi.security_integrity")}
        value={
          loading ? (
            <Skeleton className="h-7 w-16" />
          ) : m.total > 0 ? (
            `${m.compliancePct}%`
          ) : (
            "0"
          )
        }
        subValue={loading ? undefined : integritySubValue}
        description={
          m.total > 0
            ? t("license.kpi.airgap_online_desc", {
                airgap: m.offline,
                online: m.online,
              })
            : t("license.kpi.no_licenses")
        }
        icon={<ShieldCheck className="h-3.5 w-3.5 text-primary" />}
      />
    </EnterpriseKpiGrid>
  );
}
