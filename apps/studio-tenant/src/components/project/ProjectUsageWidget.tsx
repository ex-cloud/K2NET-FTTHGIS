import * as React from "react";
import { Link } from "@tanstack/react-router";
import { Button, Card, cn } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { type Project } from "../../hooks/useProjects";
import { useTenantSubscription } from "../../hooks/useTenantSubscription";
import { usePermissions } from "../../hooks/use-permissions";

interface ProjectUsageWidgetProps {
  projects: Project[];
}

function CircularMeter({ percent }: { percent: number }) {
  const radius = 6;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (Math.min(100, Math.max(0, percent)) / 100) * circumference;

  return (
    <div className="relative flex items-center justify-center shrink-0 w-4 h-4">
      <svg className="w-4 h-4 -rotate-90" viewBox="0 0 16 16">
        {/* Background track circle with sunken dark groove feel */}
        <circle
          cx="8"
          cy="8"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          className="text-black/40 dark:text-black/70"
        />
        {/* Active progress arc */}
        <circle
          cx="8"
          cy="8"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          className={cn(
            "transition-all duration-500",
            percent >= 95
              ? "text-rose-500"
              : percent >= 80
              ? "text-amber-500"
              : percent > 0
              ? "text-primary"
              : "text-transparent"
          )}
        />
      </svg>
    </div>
  );
}

interface TierDefaults {
  pops: number;
  olts: number;
  odcs: number;
  radiusNas: number;
  customers: number;
  cableKm: number;
}

const TIER_QUOTA_DEFAULTS: Record<string, TierDefaults> = {
  free: { pops: 1, olts: 1, odcs: 10, radiusNas: 1, customers: 100, cableKm: 10 },
  starter: { pops: 3, olts: 3, odcs: 50, radiusNas: 3, customers: 500, cableKm: 50 },
  pro: { pops: 15, olts: 12, odcs: 500, radiusNas: 15, customers: 5000, cableKm: 300 },
  enterprise: { pops: 100, olts: 60, odcs: 2000, radiusNas: 100, customers: 25000, cableKm: 1500 },
};

function firstNumber(fallback: number, ...vals: Array<number | null | undefined>): number {
  for (const v of vals) {
    if (typeof v === "number") return v;
  }
  return fallback;
}

function sumField(projects: Project[], getter: (p: Project) => number | undefined): number {
  let total = 0;
  for (const p of projects) {
    total += getter(p) ?? 0;
  }
  return total;
}

function pctOf(used: number, max: number): number {
  return max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
}

function resolvePlanTitleKey(tier: string): string {
  const map: Record<string, string> = {
    enterprise: "billing.plan_enterprise_title",
    pro: "billing.plan_pro_title",
    starter: "billing.plan_starter_title",
  };
  return map[tier] ?? "billing.plan_trial_title";
}

function resolveUpgradeCtaKey(tier: string): string {
  const map: Record<string, string> = {
    free: "billing.upgrade_plan",
    starter: "billing.upgrade_to_pro",
    pro: "billing.upgrade_to_enterprise",
  };
  return map[tier] ?? "billing.manage_quota";
}

export function ProjectUsageWidget({ projects }: ProjectUsageWidgetProps) {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const canViewBilling = canAccess(["billing.view", "billing.manage", "billing.packages.subscribe"]);
  const {
    tier,
    planName,
    summary,
    maxProjects,
    maxArchivedProjects,
    maxOdps,
    maxMembers,
    usedStorageGb,
    maxStorageGb,
    storagePercentage,
    isBoosterActive,
    boosterDaysRemaining,
  } = useTenantSubscription();

  const defaults = TIER_QUOTA_DEFAULTS[tier] ?? TIER_QUOTA_DEFAULTS.free;

  const activeProjectsCount = projects.filter((p) => p.status !== "ARCHIVED").length;
  const archivedProjectsCount = projects.filter((p) => p.status === "ARCHIVED").length;

  const totalSubscribers = Math.max(sumField(projects, (p) => p.totalSubscribers), firstNumber(0, summary?.usedCustomers));
  const totalCableKm = Math.max(sumField(projects, (p) => p.cableLengthKm), firstNumber(0, summary?.usedCableKm));
  const totalOdc = Math.max(sumField(projects, (p) => p.odcCount), firstNumber(0, summary?.usedOdcs));
  const totalOdp = Math.max(sumField(projects, (p) => p.odpCount), firstNumber(0, summary?.usedOdps));
  const totalPops = Math.max(sumField(projects, (p) => p.popCount), firstNumber(0, summary?.usedPops));
  const totalOlts = Math.max(sumField(projects, (p) => p.oltCount), firstNumber(0, summary?.usedOlts));

  const maxPops = firstNumber(defaults.pops, summary?.effectiveMaxPops, summary?.maxPops);
  const maxOlts = firstNumber(defaults.olts, summary?.effectiveMaxOlts, summary?.maxOlts);
  const maxOdcs = firstNumber(defaults.odcs, summary?.effectiveMaxOdcs, summary?.maxOdcs);
  const maxRadiusNas = firstNumber(defaults.radiusNas, summary?.effectiveMaxRadiusNas, summary?.maxRadiusNas);
  const usedRadiusNas = firstNumber(0, summary?.usedRadiusNas);
  const usedMembers = firstNumber(0, summary?.usedMembers);
  const subscriberQuota = firstNumber(defaults.customers, summary?.effectiveMaxCustomers, summary?.maxCustomers);
  const cableQuotaKm = defaults.cableKm;

  const usageItems = [
    {
      label: t("gis.active_ftth_projects"),
      value: `${activeProjectsCount} / ${maxProjects.toLocaleString()}`,
      percent: pctOf(activeProjectsCount, maxProjects),
    },
    {
      label: t("projects.archived_projects_usage"),
      value: `${archivedProjectsCount} / ${maxArchivedProjects.toLocaleString()}`,
      percent: pctOf(archivedProjectsCount, maxArchivedProjects),
    },
    {
      label: t("license.tenant.quota_pops"),
      value: `${totalPops.toLocaleString()} / ${maxPops.toLocaleString()}`,
      percent: pctOf(totalPops, maxPops),
    },
    {
      label: t("license.tenant.quota_olts"),
      value: `${totalOlts.toLocaleString()} / ${maxOlts.toLocaleString()}`,
      percent: pctOf(totalOlts, maxOlts),
    },
    {
      label: t("gis.odc_odp_devices"),
      value: `${totalOdc.toLocaleString()}/${maxOdcs.toLocaleString()} · ${totalOdp.toLocaleString()}/${maxOdps.toLocaleString()}`,
      percent: Math.max(pctOf(totalOdc, maxOdcs), pctOf(totalOdp, maxOdps)),
    },
    {
      label: t("license.tenant.quota_radius_nas"),
      value: `${usedRadiusNas.toLocaleString()} / ${maxRadiusNas.toLocaleString()}`,
      percent: pctOf(usedRadiusNas, maxRadiusNas),
    },
    {
      label: t("gis.total_customers"),
      value: `${totalSubscribers.toLocaleString()} / ${subscriberQuota.toLocaleString()}`,
      percent: pctOf(totalSubscribers, subscriberQuota),
    },
    {
      label: t("gis.fiber_cable_span"),
      value: `${totalCableKm.toFixed(1)} / ${cableQuotaKm.toLocaleString()} Km`,
      percent: pctOf(totalCableKm, cableQuotaKm),
    },
    {
      label: t("license.tenant.quota_members"),
      value: `${usedMembers.toLocaleString()} / ${maxMembers.toLocaleString()}`,
      percent: pctOf(usedMembers, maxMembers),
    },
    {
      label: t("gis.s3_storage"),
      value: `${usedStorageGb.toFixed(1)} / ${maxStorageGb.toLocaleString()} GB`,
      percent: storagePercentage,
    },
  ];

  const planDisplayTitle = t(resolvePlanTitleKey(tier) as "billing.plan_enterprise_title");
  const upgradeCtaText = t(resolveUpgradeCtaKey(tier) as "billing.manage_quota");

  return (
    <Card
      glowingEffect
      className="group relative flex flex-col justify-between p-5 border-border/60 bg-card transition-all duration-200"
    >
      <div className="space-y-3.5">
        {/* Header with border-groove-b */}
        <div className="flex items-start justify-between gap-3 pb-3.5 border-groove-b">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-foreground">{planDisplayTitle}</h3>
              {isBoosterActive && (
                <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                  {t("billing.booster_badge", { days: boosterDaysRemaining })}
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {t("billing.cycle_quota_usage", { plan: planName })}
            </p>
          </div>
          {canViewBilling && (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-7 px-3 text-xs font-medium rounded-lg border-border/80 hover:bg-muted/50"
            >
              <Link to="/billing">{upgradeCtaText}</Link>
            </Button>
          )}
        </div>

        {/* Usage list with border-groove-t dividers */}
        <div className="space-y-1">
          {usageItems.map((item, idx) => (
            <div
              key={idx}
              className={cn(
                "py-2 flex items-center justify-between text-xs",
                idx > 0 && "border-groove-t"
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CircularMeter percent={item.percent} />
                <span className="font-medium text-foreground/90 truncate text-[11px]">
                  {item.label}
                </span>
              </div>
              <span className="font-mono font-bold text-foreground shrink-0 ml-2 text-[11px]">
                {item.value}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}
