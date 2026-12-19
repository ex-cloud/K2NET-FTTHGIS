import * as React from "react";
import { CreditCard, Check, Zap, Loader2, Sparkles, Shield, ExternalLink, Package } from "lucide-react";
import { PageLayout, PageHero, Card, Button, Badge } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { apiClient } from "../../../lib/api-client";
import { useTenantSubscription } from "../../../hooks/useTenantSubscription";
import { useTenantPackagesMarketplace, type TenantMarketplacePackage } from "../../../hooks/useTenantPackagesMarketplace";
import { toast } from "sonner";
import { ProratedUpgradeModal } from "../../../components/licenses/ProratedUpgradeModal";

interface SubscribeResponse {
  invoice_id?: string;
  invoice_url?: string;
  external_id?: string;
  amount?: number;
  status?: string;
}

interface BackendSubscriptionPlan {
  id: string;
  name: string;
  description?: string;
  price: number;
  maxProjects?: number;
  maxArchivedProjects?: number;
  maxOlts?: number;
  maxPops?: number;
  maxRadiusNas?: number;
  maxOdcs?: number;
  maxOdps?: number;
  maxCustomers?: number;
  maxMembers?: number;
  maxStorageGb?: number;
  apiRateLimitRpm?: number;
  hasSso?: boolean;
  hasApiAccess?: boolean;
}

interface PlanItem {
  key: string;
  name: string;
  price: string;
  period: string;
  description: string;
  features: string[];
  includedModules: string[];
  current: boolean;
  badge?: string;
}

const DEFAULT_FALLBACK_PLANS: BackendSubscriptionPlan[] = [
  {
    id: "fallback-free",
    name: "FREE",
    description: "Starter 14-day evaluation trial with 1 POP, 1 OLT, 50 ODPs, 100 subscribers, and Social Login.",
    price: 0,
    maxProjects: 1,
    maxPops: 1,
    maxOlts: 1,
    maxRadiusNas: 1,
    maxOdcs: 10,
    maxOdps: 50,
    maxCustomers: 100,
    maxMembers: 3,
    maxStorageGb: 2,
    apiRateLimitRpm: 500,
    hasSso: false,
    hasApiAccess: false,
  },
  {
    id: "fallback-starter",
    name: "STARTER",
    description: "Starter ISP tier with up to 3 POPs, 3 OLTs, 3 RADIUS NAS, 300 ODPs, 500 subscribers, and REST API access.",
    price: 990000,
    maxProjects: 2,
    maxPops: 3,
    maxOlts: 3,
    maxRadiusNas: 3,
    maxOdcs: 50,
    maxOdps: 300,
    maxCustomers: 500,
    maxMembers: 10,
    maxStorageGb: 15,
    apiRateLimitRpm: 2000,
    hasSso: false,
    hasApiAccess: true,
  },
  {
    id: "fallback-pro",
    name: "PRO",
    description: "Professional ISP tier with 15 POPs, 12 OLTs, 15 RADIUS NAS, CAD Studio Pro, QGIS Desktop Sync, ISP Billing, and SNMP OLT Poller.",
    price: 2500000,
    maxProjects: 6,
    maxPops: 15,
    maxOlts: 12,
    maxRadiusNas: 15,
    maxOdcs: 500,
    maxOdps: 2500,
    maxCustomers: 5000,
    maxMembers: 35,
    maxStorageGb: 100,
    apiRateLimitRpm: 8000,
    hasSso: false,
    hasApiAccess: true,
  },
  {
    id: "fallback-enterprise",
    name: "ENTERPRISE",
    description: "Enterprise Core tier with 100 POPs, 60 OLTs, 100 RADIUS NAS, Enterprise SAML/OIDC SSO, AI Copilot, IoT ODC Guard, ACS TR-069, and BGP SLA.",
    price: 12500000,
    maxProjects: 25,
    maxPops: 100,
    maxOlts: 60,
    maxRadiusNas: 100,
    maxOdcs: 2000,
    maxOdps: 12000,
    maxCustomers: 25000,
    maxMembers: 200,
    maxStorageGb: 500,
    apiRateLimitRpm: 30000,
    hasSso: true,
    hasApiAccess: true,
  },
];

const TIER_ORDER: Record<string, number> = {
  FREE: 1,
  STARTER: 2,
  PRO: 3,
  ENTERPRISE: 4,
};

function resolvePlanDisplayTitle(tier: string, t: (k: string) => string): string {
  if (tier === "enterprise") return t("billing.plan_enterprise_title");
  if (tier === "pro") return t("billing.plan_pro_title");
  if (tier === "starter") return t("billing.plan_starter_title");
  return t("billing.plan_trial_title");
}

function PlanHeaderIcon({ tier }: { tier: string }) {
  if (tier === "enterprise") return <Sparkles className="h-5 w-5" />;
  if (tier === "free") return <Shield className="h-5 w-5" />;
  return <Zap className="h-5 w-5" />;
}

function CurrentPlanCard({
  tier,
  status,
  planCycle,
  isBoosterActive,
  boosterDaysRemaining,
  onManageQuota,
}: {
  tier: string;
  status: string;
  planCycle: string;
  isBoosterActive: boolean;
  boosterDaysRemaining: number;
  onManageQuota: () => void;
}) {
  const { t } = useTranslation();
  const title = resolvePlanDisplayTitle(tier, t as (k: string) => string);

  return (
    <Card className="p-5 border-border/80 bg-card shadow-2xs space-y-3">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted/40 text-foreground border border-border/80">
            <PlanHeaderIcon tier={tier} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-foreground">{title}</h3>
              <Badge variant="outline" className="text-[10px] font-mono border-border/80 bg-muted/30 text-foreground">
                {status || t("common.active")}
              </Badge>
              {isBoosterActive && (
                <Badge variant="outline" className="text-[10px] font-mono border-border/80 bg-muted/40 text-foreground">
                  {t("billing.booster_badge", { days: boosterDaysRemaining || 0 })}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {t("billing.billing_cycle")}: <strong>{planCycle}</strong>
            </p>
          </div>
        </div>

        <Button
          size="sm"
          variant="outline"
          onClick={onManageQuota}
          className="h-7 px-2.5 text-xs font-medium gap-1.5 rounded-md border-border/80 text-foreground cursor-pointer"
        >
          <CreditCard className="h-3.5 w-3.5" />
          {tier === "free" ? t("billing.upgrade_plan") : t("billing.manage_quota")}
        </Button>
      </div>
    </Card>
  );
}

function PricingTierCard({
  plan,
  isPending,
  onSelect,
}: {
  plan: PlanItem;
  isPending: boolean;
  onSelect: (key: string) => void;
}) {
  const { t } = useTranslation();
  const visibleModules = plan.includedModules.slice(0, 4);
  const overflowCount = Math.max(0, plan.includedModules.length - visibleModules.length);

  return (
    <Card
      className={`p-5 flex flex-col justify-between border-border/80 bg-card transition-all ${
        plan.current
          ? "border-foreground ring-1 ring-foreground/20 shadow-xs"
          : "hover:border-foreground/40 shadow-2xs"
      }`}
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-foreground uppercase tracking-wide">{plan.name}</span>
          {plan.badge && (
            <span className="text-[9px] font-mono font-bold px-2 py-0.5 rounded-full bg-muted/40 text-foreground border border-border/80">
              {plan.badge}
            </span>
          )}
        </div>

        <div>
          <span className="text-xl font-bold font-mono text-foreground">{plan.price}</span>
          <span className="text-xs text-muted-foreground ml-1">{plan.period}</span>
        </div>

        <p className="text-xs text-muted-foreground min-h-[40px] leading-relaxed">
          {plan.description}
        </p>

        <div className="pt-3 border-t border-border/50 space-y-2">
          {plan.features.map((f, fIdx) => (
            <div key={fIdx} className="flex items-start gap-2 text-xs text-foreground">
              <Check className="h-3.5 w-3.5 text-foreground shrink-0 mt-0.5" />
              <span>{f}</span>
            </div>
          ))}
        </div>

        {plan.includedModules.length > 0 && (
          <div className="pt-3 border-t border-border/50 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-muted-foreground">
              <Package className="size-3" />
              <span>{t("billing.plan_included_modules_title", { count: plan.includedModules.length })}</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {visibleModules.map((mod) => (
                <Badge
                  key={mod}
                  variant="outline"
                  className="text-[10px] font-normal px-1.5 py-0 border-border/70 bg-muted/30 text-foreground"
                >
                  {mod}
                </Badge>
              ))}
              {overflowCount > 0 && (
                <Badge
                  variant="outline"
                  className="text-[10px] font-mono px-1.5 py-0 border-border/70 bg-muted/20 text-muted-foreground"
                >
                  {t("billing.plan_more_modules", { count: overflowCount })}
                </Badge>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="pt-4 mt-4 border-t border-border/50">
        <Button
          variant={plan.current ? "outline" : "default"}
          size="sm"
          disabled={plan.current || isPending}
          onClick={() => onSelect(plan.key)}
          className={`w-full h-7 px-2.5 text-xs font-medium gap-1.5 rounded-md ${
            plan.current
              ? "border-border/80 text-foreground"
              : "shadow-xs bg-foreground text-background hover:bg-foreground/90 cursor-pointer"
          }`}
        >
          {isPending ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t("common.processing")}
            </>
          ) : plan.current ? (
            t("billing.current_tier_btn")
          ) : (
            <>
              {t("billing.select_tier_btn")}
              <ExternalLink className="h-3 w-3" />
            </>
          )}
        </Button>
      </div>
    </Card>
  );
}

function getIncludedModulesForTier(
  catalog: TenantMarketplacePackage[],
  tierKey: string
): string[] {
  const upper = tierKey.toUpperCase();
  return catalog
    .filter((pkg) => {
      const tiers = (pkg.includedInTiers || []).map((x) => x.toUpperCase());
      return tiers.includes(upper);
    })
    .map((pkg) => pkg.name);
}

function mapPlansToItems(
  rawPlans: BackendSubscriptionPlan[],
  catalog: TenantMarketplacePackage[],
  currentTier: string,
  formatCurrency: (v: number) => string,
  formatNumber: (v: number) => string,
  t: (k: string, opts?: Record<string, unknown>) => string
): PlanItem[] {
  const sorted = [...rawPlans].sort(
    (a, b) => (TIER_ORDER[a.name.toUpperCase()] ?? 99) - (TIER_ORDER[b.name.toUpperCase()] ?? 99)
  );

  return sorted.map((p) => {
    const key = p.name.toUpperCase();
    const isCurrent = currentTier.toUpperCase() === key;
    const displayName =
      key === "FREE"
        ? t("billing.plan_trial_title")
        : key === "STARTER"
        ? t("billing.plan_starter_title")
        : key === "PRO"
        ? t("billing.plan_pro_title")
        : key === "ENTERPRISE"
        ? t("billing.plan_enterprise_title")
        : p.name;

    const features: string[] = [
      t("billing.plan_feature_projects_pops", {
        projects: formatNumber(p.maxProjects ?? 1),
        pops: formatNumber(p.maxPops ?? 1),
      }),
      t("billing.plan_feature_olts_radius", {
        olts: formatNumber(p.maxOlts ?? 1),
        radius: formatNumber(p.maxRadiusNas ?? 1),
      }),
      t("billing.plan_feature_odc_odp", {
        odps: formatNumber(p.maxOdps ?? 50),
        odcs: formatNumber(p.maxOdcs ?? 10),
      }),
      t("billing.plan_feature_subscribers_members", {
        customers: formatNumber(p.maxCustomers ?? 100),
        members: formatNumber(p.maxMembers ?? 3),
      }),
      t("billing.plan_feature_storage_api", {
        storage: formatNumber(p.maxStorageGb ?? 2),
        rpm: formatNumber(p.apiRateLimitRpm ?? 500),
      }),
      p.hasSso ? t("billing.plan_feature_enterprise_sso") : t("billing.plan_feature_social_login"),
    ];

    let badge: string | undefined;
    if (isCurrent) {
      badge = key === "FREE" ? t("billing.free_trial") : t("billing.active_tier_badge");
    } else if (key === "PRO") {
      badge = t("billing.most_popular");
    }

    return {
      key,
      name: displayName,
      price: formatCurrency(Number(p.price ?? 0)),
      period: t("billing.per_month"),
      description: p.description || "—",
      features,
      includedModules: getIncludedModulesForTier(catalog, key),
      current: isCurrent,
      badge,
    };
  });
}

export function SubscriptionPlansPage() {
  const { t, formatCurrency, formatNumber } = useTranslation();
  const navigate = useNavigate();
  const { summary, tier, planCycle, refetch } = useTenantSubscription();
  const { catalog } = useTenantPackagesMarketplace();
  const [selectedUpgradePlan, setSelectedUpgradePlan] = React.useState<string | null>(null);

  const { data: livePlans } = useQuery<BackendSubscriptionPlan[]>({
    queryKey: ["public-subscription-plans"],
    queryFn: () => apiClient<BackendSubscriptionPlan[]>("/api/v1/organizations/plans"),
    staleTime: 5 * 60 * 1000,
  });

  const subscribeMutation = useMutation({
    mutationFn: async (targetPlan: string) => {
      return apiClient<SubscribeResponse>("/api/v1/payments/subscribe", {
        method: "POST",
        body: JSON.stringify({ plan: targetPlan }),
      });
    },
    onSuccess: (data) => {
      toast.success(t("billing.invoice_issued_success"));
      if (data?.invoice_url) {
        window.open(data.invoice_url, "_blank");
      }
      setSelectedUpgradePlan(null);
      refetch();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : t("billing.subscribe_failed");
      toast.error(msg);
    },
  });

  const plans = React.useMemo(
    () =>
      mapPlansToItems(
        livePlans && livePlans.length > 0 ? livePlans : DEFAULT_FALLBACK_PLANS,
        catalog,
        tier,
        formatCurrency,
        formatNumber,
        t as (k: string, opts?: Record<string, unknown>) => string
      ),
    [livePlans, catalog, tier, formatCurrency, formatNumber, t]
  );

  const handlePrimaryQuotaAction = () => {
    if (tier === "free") {
      setSelectedUpgradePlan("STARTER");
    } else {
      navigate({ to: "/billing/quotas" });
    }
  };

  return (
    <PageLayout variant="workspace" spaceY="space-y-6">
      <PageHero
        bordered={false}
        className="pb-0"
        eyebrow={t("billing.title")}
        title={t("billing.tenant_billing_title")}
        icon={CreditCard}
        subtitle={t("billing.tenant_billing_subtitle")}
        meta={
          <div className="flex flex-wrap items-center gap-2 text-xs md:text-sm text-muted-foreground font-medium">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-foreground font-mono">{tier.toUpperCase()}</span>
              <span>{t("billing.current_plan")}</span>
            </div>
            <span className="text-muted-foreground/30 px-1">/</span>
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-foreground font-mono">{planCycle}</span>
              <span>{t("billing.billing_cycle")}</span>
            </div>
            {Boolean(summary?.isBoosterActive) && (
              <>
                <span className="text-muted-foreground/30 px-1">/</span>
                <div className="flex items-center gap-1 text-primary font-mono text-xs">
                  <Zap className="size-3" />
                  <span>{t("billing.booster_badge", { days: summary?.boosterDaysRemaining || 0 })}</span>
                </div>
              </>
            )}
          </div>
        }
        actions={
          <Button
            size="sm"
            variant="default"
            onClick={handlePrimaryQuotaAction}
            className="h-7 px-2.5 text-xs font-medium gap-1.5 shadow-xs cursor-pointer"
          >
            <CreditCard className="size-3.5" />
            <span>{tier === "free" ? t("billing.upgrade_plan") : t("billing.manage_quota")}</span>
          </Button>
        }
      />

      <div className="w-full space-y-6">
        <CurrentPlanCard
          tier={tier}
          status={summary?.status || ""}
          planCycle={planCycle}
          isBoosterActive={Boolean(summary?.isBoosterActive)}
          boosterDaysRemaining={summary?.boosterDaysRemaining || 0}
          onManageQuota={handlePrimaryQuotaAction}
        />

        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("billing.title")}
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {plans.map((p) => (
              <PricingTierCard
                key={p.key}
                plan={p}
                isPending={subscribeMutation.isPending && selectedUpgradePlan === p.key}
                onSelect={(k) => setSelectedUpgradePlan(k)}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Prorated Upgrade Interactive Calculator Modal */}
      <ProratedUpgradeModal
        open={Boolean(selectedUpgradePlan)}
        onOpenChange={(open) => {
          if (!open) setSelectedUpgradePlan(null);
        }}
        targetPlan={selectedUpgradePlan}
        onConfirmCheckout={async (plan) => {
          await subscribeMutation.mutateAsync(plan);
        }}
        isCheckingOut={subscribeMutation.isPending}
      />
    </PageLayout>
  );
}
