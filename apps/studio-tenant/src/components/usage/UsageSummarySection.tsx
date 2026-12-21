import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { ActionTooltip, Button } from "@k2net/ui";
import { useTranslation, type TranslationKey } from "@k2net/i18n";
import { formatBytes } from "../storage/file-manager-types";
import {
  getFeatureMetaKeys,
  getMetricLabelKey,
  type TenantUsageTelemetryResponse,
  type UsageMetricCard,
} from "./usage-telemetry-types";

function CircularProgressRing({ percent, status }: { percent: number; status: UsageMetricCard["status"] }) {
  const radius = 9;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const offset = circumference - (clamped / 100) * circumference;

  const strokeClass =
    status === "EXCEEDED"
      ? "text-destructive"
      : status === "WARNING"
        ? "text-foreground"
        : "text-primary";

  return (
    <svg className="size-6 -rotate-90 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <circle
        cx="12"
        cy="12"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        className="text-border"
      />
      <circle
        cx="12"
        cy="12"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        strokeLinecap="round"
        className={strokeClass}
      />
    </svg>
  );
}

function formatMetricRatio(
  metric: UsageMetricCard,
  telemetry: TenantUsageTelemetryResponse,
  formatNumber: (n: number) => string
): string {
  if (metric.key === "storage") {
    return `${formatBytes(telemetry.totalStorageBytes)} / ${formatNumber(telemetry.effectiveMaxStorageGb)} GB (${metric.percent.toFixed(0)}%)`;
  }
  if (metric.key === "api_events") {
    return `${formatNumber(Math.round(metric.used))} / ${formatNumber(Math.round(metric.limit))} RPM`;
  }
  return `${formatNumber(Math.round(metric.used))} / ${formatNumber(Math.round(metric.limit))}`;
}

export function UsageSummarySection({
  telemetry,
  onJumpToSection,
}: {
  telemetry: TenantUsageTelemetryResponse;
  onJumpToSection: (sectionId: string) => void;
}) {
  const { t, formatNumber } = useTranslation();
  const lockedFeatures = telemetry.gatedFeatures.filter((f) => !f.included);

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 py-6">
      {/* Left Narrative & Quick Links */}
      <div className="lg:col-span-4 space-y-5">
        <div className="space-y-1.5">
          <h2 className="text-sm font-semibold text-foreground">{t("billing.usage_summary_title")}</h2>
          <p className="text-xs text-muted-foreground leading-relaxed">{t("billing.usage_summary_desc")}</p>
        </div>

        <div className="space-y-2 pt-1">
          <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
            {t("billing.usage_more_info")}
          </div>
          <div className="flex flex-col items-start gap-1.5 text-xs">
            <Link to="/billing/plans" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors">
              {t("billing.usage_link_plans")}
              <ArrowUpRight className="size-3" />
            </Link>
            <Link to="/billing/marketplace" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors">
              {t("billing.usage_link_marketplace")}
              <ArrowUpRight className="size-3" />
            </Link>
            <Link to="/files" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors">
              {t("billing.usage_link_file_manager")}
              <ArrowUpRight className="size-3" />
            </Link>
            <Link to="/billing/invoices" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors">
              {t("billing.usage_link_invoices")}
              <ArrowUpRight className="size-3" />
            </Link>
          </div>
        </div>
      </div>

      {/* Right Status Headline + 2-Column Donut Ring Grid */}
      <div className="lg:col-span-8 space-y-5">
        <p className="text-xs font-medium text-foreground">
          {telemetry.anyQuotaExceeded
            ? t("billing.usage_banner_exceeded", { plan: telemetry.planName })
            : t("billing.usage_banner_within_quota", { plan: telemetry.planName })}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-4">
          {telemetry.metrics.map((metric) => {
            const label = t(getMetricLabelKey(metric.key) as TranslationKey);
            const ratioText = formatMetricRatio(metric, telemetry, formatNumber);
            const tooltipText =
              metric.boosterDelta > 0
                ? t("billing.usage_metric_booster_hint", { delta: `${formatNumber(metric.boosterDelta)} ${metric.unit}` })
                : t("billing.usage_metric_included_hint", {
                    limit: `${formatNumber(Math.round(metric.limit))} ${metric.unit}`,
                    plan: telemetry.planName,
                  });

            return (
              <ActionTooltip key={metric.key} label={tooltipText} enableGlobalShortcut={false}>
                <button
                  type="button"
                  onClick={() => onJumpToSection(metric.sectionId)}
                  className="group flex items-center justify-between gap-3 py-2 border-b border-border/50 text-left hover:border-foreground/30 transition-colors cursor-pointer"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-foreground group-hover:underline">
                      <span className="truncate">{label}</span>
                      <ArrowUpRight className="size-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                    </div>
                    <div className="text-xs font-mono text-muted-foreground">{ratioText}</div>
                  </div>
                  <CircularProgressRing percent={metric.percent} status={metric.status} />
                </button>
              </ActionTooltip>
            );
          })}

          {lockedFeatures.map((feat) => {
            const meta = getFeatureMetaKeys(feat.key);
            return (
              <div
                key={feat.key}
                className="flex items-center justify-between gap-3 py-2 border-b border-border/50"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-medium text-foreground truncate">
                    {t(meta.titleKey as TranslationKey)}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {t("billing.usage_not_included_title")}
                  </div>
                </div>
                <Button asChild size="xs" variant="outline" className="shrink-0">
                  <Link to={feat.upgradeRoute as "/billing/plans" | "/billing/marketplace"}>
                    {t("billing.usage_upgrade_btn")}
                  </Link>
                </Button>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
