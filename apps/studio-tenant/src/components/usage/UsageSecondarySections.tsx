import { Link, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, ArrowUpRight, CheckCircle2, Lock, Sparkles } from "lucide-react";
import { Badge, Button, Card } from "@k2net/ui";
import { useTranslation, type TranslationKey } from "@k2net/i18n";
import {
  formatShortDate,
  getFeatureMetaKeys,
  type TenantUsageTelemetryResponse,
} from "./usage-telemetry-types";

function KeyValueRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-1.5 border-b border-border/40 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono font-medium text-foreground">{value}</span>
    </div>
  );
}

export function SubscribersTeamDetailSection({ telemetry }: { telemetry: TenantUsageTelemetryResponse }) {
  const { t, formatNumber } = useTranslation();

  return (
    <section id="section-subscribers" className="scroll-mt-16 grid grid-cols-1 lg:grid-cols-12 gap-8 py-8 border-t border-border/60">
      <div className="lg:col-span-4 space-y-4">
        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-foreground">{t("billing.usage_sec_subscribers_title")}</h3>
          <p className="text-xs text-muted-foreground leading-relaxed">{t("billing.usage_sec_subscribers_desc")}</p>
        </div>
        <div className="space-y-2">
          <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
            {t("billing.usage_more_info")}
          </div>
          <div className="flex flex-col items-start gap-1.5 text-xs">
            <Link to="/subscribers" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
              {t("billing.usage_link_subscribers")}
              <ArrowUpRight className="size-3" />
            </Link>
            <Link to="/team/members" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
              {t("billing.usage_link_team")}
              <ArrowUpRight className="size-3" />
            </Link>
          </div>
        </div>
      </div>

      <div className="lg:col-span-8 space-y-5">
        <div className="space-y-0.5">
          <KeyValueRow
            label={t("billing.usage_metric_customers")}
            value={`${formatNumber(telemetry.usedSubscribers)} / ${formatNumber(telemetry.effectiveMaxSubscribers)}`}
          />
          <KeyValueRow
            label={t("billing.usage_metric_members")}
            value={`${formatNumber(telemetry.usedMembers)} / ${formatNumber(telemetry.effectiveMaxMembers)}`}
          />
          <KeyValueRow
            label={t("billing.usage_row_unique_actors")}
            value={formatNumber(telemetry.uniqueActorsInPeriod)}
          />
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-foreground">{t("billing.usage_team_roles_title")}</div>
          {telemetry.teamRoleBreakdown.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {telemetry.teamRoleBreakdown.map((role) => (
                <Link
                  key={role.roleName}
                  to="/team/members"
                  className="rounded-md border border-border/60 bg-card px-3 py-2.5 hover:border-foreground/30 transition-colors flex items-center justify-between gap-2"
                >
                  <span className="text-xs font-medium capitalize text-foreground truncate">{role.roleName}</span>
                  <Badge variant="secondary" className="font-mono text-[11px]">{formatNumber(role.count)}</Badge>
                </Link>
              ))}
            </div>
          ) : (
            <Card className="p-4 border-border/60 bg-card text-xs text-muted-foreground">
              {t("billing.usage_team_roles_empty")}
            </Card>
          )}
        </div>
      </div>
    </section>
  );
}

export function BoostersAndFeaturesSection({ telemetry }: { telemetry: TenantUsageTelemetryResponse }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const hasHighUtilization = telemetry.metrics.some(
    (m) => m.key !== "api_events" && m.percent >= 80
  );

  return (
    <section id="section-features" className="scroll-mt-16 grid grid-cols-1 lg:grid-cols-12 gap-8 py-8 border-t border-border/60">
      <div className="lg:col-span-4 space-y-4">
        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-foreground">{t("billing.usage_sec_features_title")}</h3>
          <p className="text-xs text-muted-foreground leading-relaxed">{t("billing.usage_sec_features_desc")}</p>
        </div>
        <div className="space-y-1.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
            {t("billing.usage_more_info")}
          </div>
          <Link to="/billing/marketplace" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            {t("billing.usage_link_marketplace")}
            <ArrowUpRight className="size-3" />
          </Link>
        </div>
      </div>

      <div className="lg:col-span-8 space-y-5">
        <Card className="p-4 border-border/60 bg-card space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              {hasHighUtilization ? (
                <AlertTriangle className="size-4 text-destructive shrink-0 mt-0.5" />
              ) : (
                <Sparkles className="size-4 text-primary shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <div className="text-xs font-medium text-foreground">{t("billing.usage_boosters_title")}</div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  {hasHighUtilization ? t("billing.usage_projection_warning") : t("billing.usage_projection_healthy")}
                </p>
              </div>
            </div>
            <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-xs font-medium shrink-0">
              <Link to="/billing/marketplace">{t("billing.usage_link_marketplace")}</Link>
            </Button>
          </div>

          {telemetry.activeBoosters.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              {telemetry.activeBoosters.map((b) => (
                <div
                  key={b.packageCode}
                  className="rounded-md border border-border/60 bg-muted/20 px-3 py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-foreground truncate">{b.packageName}</div>
                    <div className="text-[10px] font-mono text-muted-foreground">{b.packageCode}</div>
                  </div>
                  <Badge variant="outline" className="text-[10px] font-mono shrink-0">
                    {b.expiresAt
                      ? t("billing.usage_boosters_expires", { date: formatShortDate(b.expiresAt) })
                      : t("billing.usage_boosters_permanent")}
                  </Badge>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground border-t border-border/40 pt-2">
              {t("billing.usage_boosters_empty")}
            </p>
          )}
        </Card>

        <div className="space-y-2.5">
          {telemetry.gatedFeatures.map((feat) => {
            const meta = getFeatureMetaKeys(feat.key);
            return (
              <Card
                key={feat.key}
                className="p-4 border-border/60 bg-card flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    {feat.included ? (
                      <CheckCircle2 className="size-3.5 text-primary shrink-0" />
                    ) : (
                      <Lock className="size-3.5 text-muted-foreground shrink-0" />
                    )}
                    <span className="text-xs font-medium text-foreground truncate">
                      {t(meta.titleKey as TranslationKey)}
                    </span>
                    <Badge variant="outline" className="text-[10px] font-mono shrink-0">
                      {feat.packageCode}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {feat.included ? t(meta.descKey as TranslationKey) : t("billing.usage_not_included_desc")}
                  </p>
                </div>

                {feat.included ? (
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge variant="secondary" className="text-[10px] font-medium">
                      {t("billing.usage_feat_active_badge")}
                    </Badge>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void navigate({ to: feat.actionRoute as "/projects" })}
                      className="h-7 px-2.5 text-xs font-medium gap-1"
                    >
                      <span>{t("billing.usage_feat_open_btn")}</span>
                      <ArrowUpRight className="size-3" />
                    </Button>
                  </div>
                ) : (
                  <Button asChild size="sm" variant="default" className="h-7 px-2.5 text-xs font-medium shrink-0">
                    <Link to={feat.upgradeRoute as "/billing/plans" | "/billing/marketplace"}>
                      {t("billing.usage_upgrade_plan_btn")}
                    </Link>
                  </Button>
                )}
              </Card>
            );
          })}
        </div>
      </div>
    </section>
  );
}
