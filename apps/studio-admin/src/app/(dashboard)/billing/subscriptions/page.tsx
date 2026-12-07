import * as React from "react";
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
  Skeleton,
  type EnterpriseCommandCenterMetaChip,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  Layers,
  DollarSign,
  CheckCircle2,
  Clock,
  Calculator,
  ShieldAlert,
} from "lucide-react";
import {
  useAllTenantSubscriptions,
  type TenantSubscriptionItem,
} from "@/hooks/useBillingSubscriptions";
import {
  useSubscriptionPlans,
  type SubscriptionPlanMaster,
} from "@/hooks/useSubscriptionPlans";
import { ChangePlanWizardModal } from "@/components/subscriptions/ChangePlanWizardModal";
import { TenantSubscriptionsTable } from "@/components/subscriptions/TenantSubscriptionsTable";
import { TenantProratedSimulatorCard } from "@/components/subscriptions/TenantProratedSimulatorCard";
import { formatIdr } from "@/lib/formatters";

export default function TenantSubscriptionsPage() {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = React.useState<"subscriptions" | "simulator">(
    "subscriptions"
  );
  const [searchQuery, setSearchQuery] = React.useState<string>("");
  const [selectedTierFilter, setSelectedTierFilter] = React.useState<string>("ALL");
  const [selectedStatusFilter, setSelectedStatusFilter] = React.useState<string>("ALL");
  const [compactView, setCompactView] = React.useState<boolean>(false);

  const [wizardOpen, setWizardOpen] = React.useState<boolean>(false);
  const [selectedSubForWizard, setSelectedSubForWizard] =
    React.useState<TenantSubscriptionItem | null>(null);

  const {
    data: subscriptions = [],
    isLoading: isSubsLoading,
    isFetching: isSubsFetching,
    refetch: refetchSubs,
  } = useAllTenantSubscriptions();

  const { data: dbPlans = [] } = useSubscriptionPlans();

  const isPayingSub = (s: TenantSubscriptionItem) =>
    (s.status === "ACTIVE" || s.status === "GRACE_PERIOD") &&
    !s.test &&
    s.organizationSlug !== "default" &&
    Number(s.priceMonthly || 0) > 0;

  const totalCount = subscriptions.length;
  const activePayingCount = subscriptions.filter(isPayingSub).length;

  const productionMrr = subscriptions
    .filter(isPayingSub)
    .reduce((sum, s) => sum + (s.priceMonthly ? Number(s.priceMonthly) : 0), 0);

  const testCount = subscriptions.filter((s) => s.test).length;

  const expiringCount = subscriptions.filter((s) => {
    if (!s.currentPeriodEnd) return false;
    const diffDays = Math.ceil(
      (new Date(s.currentPeriodEnd).getTime() - new Date().getTime()) /
        (1000 * 60 * 60 * 24)
    );
    return diffDays >= 0 && diffDays <= 30;
  }).length;

  const filteredSubs = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return subscriptions.filter((s) => {
      const matchesSearch =
        !q ||
        Boolean(s.organizationName?.toLowerCase().includes(q)) ||
        Boolean(s.organizationSlug?.toLowerCase().includes(q));

      const matchesTier =
        selectedTierFilter === "ALL" ||
        s.planName?.toUpperCase() === selectedTierFilter.toUpperCase();

      const matchesStatus =
        selectedStatusFilter === "ALL" || s.status === selectedStatusFilter;

      return matchesSearch && matchesTier && matchesStatus;
    });
  }, [subscriptions, searchQuery, selectedTierFilter, selectedStatusFilter]);

  const metaChips = React.useMemo<EnterpriseCommandCenterMetaChip[]>(
    () => [
      { label: t("billing.active_paying_subscriptions"), count: activePayingCount },
      { label: t("billing.mrr_production"), count: formatIdr(productionMrr) },
      { label: t("billing.total_subscriptions"), count: totalCount },
    ],
    [t, activePayingCount, productionMrr, totalCount]
  );

  const hasActiveFilters =
    activeTab === "subscriptions" &&
    (searchQuery.trim() !== "" ||
      selectedTierFilter !== "ALL" ||
      selectedStatusFilter !== "ALL");

  const handleOpenWizard = (sub: TenantSubscriptionItem) => {
    setSelectedSubForWizard(sub);
    setWizardOpen(true);
  };

  return (
    <>
      <EnterpriseCommandCenterShell
        title={t("billing.subscriptions_title")}
        description={t("billing.subscriptions_desc")}
        icon={<Layers className="h-5 w-5 text-primary" />}
        metaChips={metaChips}
        compactView={compactView}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("billing.active_paying_subscriptions")}
              value={isSubsLoading ? <Skeleton className="h-7 w-12" /> : activePayingCount}
              description={t("billing.kpi_active_sub")}
              icon={<CheckCircle2 className="h-3.5 w-3.5 text-primary" />}
            />
            <RichKpiCard
              title={t("billing.mrr_production")}
              value={isSubsLoading ? <Skeleton className="h-7 w-24" /> : formatIdr(productionMrr)}
              description={t("billing.kpi_mrr_sub")}
              icon={<DollarSign className="h-3.5 w-3.5 text-primary" />}
            />
            <RichKpiCard
              title={t("billing.expiring_subscriptions")}
              value={
                isSubsLoading ? (
                  <Skeleton className="h-7 w-12" />
                ) : (
                  <span className={expiringCount > 0 ? "text-amber-500" : "text-foreground"}>
                    {expiringCount}
                  </span>
                )
              }
              description={t("billing.kpi_expiring_sub")}
              icon={<Clock className="h-3.5 w-3.5 text-amber-500" />}
            />
            <RichKpiCard
              title={t("billing.test_mode_badge")}
              value={isSubsLoading ? <Skeleton className="h-7 w-12" /> : testCount}
              description={t("billing.kpi_test_sub")}
              icon={<ShieldAlert className="h-3.5 w-3.5" />}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={activeTab === "subscriptions" ? searchQuery : undefined}
            onSearchChange={activeTab === "subscriptions" ? setSearchQuery : undefined}
            searchPlaceholder={t("billing.search_subscriptions_placeholder")}
            clearSearchLabel={t("common.clear_search")}
            filters={
              <>
                <div className="flex items-center h-7 gap-0.5 bg-muted/50 p-0.5 rounded-md border border-border/80">
                  <button
                    type="button"
                    onClick={() => setActiveTab("subscriptions")}
                    className={`inline-flex items-center gap-1.5 px-2.5 h-6 rounded-sm text-xs font-medium transition-all cursor-pointer ${
                      activeTab === "subscriptions"
                        ? "bg-background text-foreground shadow-xs font-semibold"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Layers className="size-3" />
                    <span>{t("billing.tab_active_subscriptions")}</span>
                    <span className="text-[10px] font-mono opacity-80">
                      ({filteredSubs.length})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("simulator")}
                    className={`inline-flex items-center gap-1.5 px-2.5 h-6 rounded-sm text-xs font-medium transition-all cursor-pointer ${
                      activeTab === "simulator"
                        ? "bg-background text-foreground shadow-xs font-semibold"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Calculator className="size-3" />
                    <span>{t("billing.tab_prorated_simulator")}</span>
                  </button>
                </div>

                {activeTab === "subscriptions" && (
                  <>
                    <Select
                      value={selectedTierFilter}
                      onValueChange={setSelectedTierFilter}
                    >
                      <SelectTrigger className="h-7 w-[140px] text-xs bg-card border-border/80 text-foreground">
                        <SelectValue placeholder={t("billing.filter_tier_all")} />
                      </SelectTrigger>
                      <SelectContent className="bg-popover border-border text-foreground text-xs">
                        <SelectItem value="ALL">{t("billing.filter_tier_all")}</SelectItem>
                        {dbPlans.map((p: SubscriptionPlanMaster) => (
                          <SelectItem key={p.id} value={p.name}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <Select
                      value={selectedStatusFilter}
                      onValueChange={setSelectedStatusFilter}
                    >
                      <SelectTrigger className="h-7 w-[155px] text-xs bg-card border-border/80 text-foreground">
                        <SelectValue placeholder={t("billing.filter_status_all")} />
                      </SelectTrigger>
                      <SelectContent className="bg-popover border-border text-foreground text-xs">
                        <SelectItem value="ALL">{t("billing.filter_status_all")}</SelectItem>
                        <SelectItem value="ACTIVE">ACTIVE</SelectItem>
                        <SelectItem value="GRACE_PERIOD">GRACE_PERIOD</SelectItem>
                        <SelectItem value="RESTRICTED_READ_ONLY">
                          RESTRICTED_READ_ONLY
                        </SelectItem>
                        <SelectItem value="SUSPENDED">SUSPENDED</SelectItem>
                      </SelectContent>
                    </Select>
                  </>
                )}
              </>
            }
            hasActiveFilters={hasActiveFilters}
            onResetFilters={() => {
              setSearchQuery("");
              setSelectedTierFilter("ALL");
              setSelectedStatusFilter("ALL");
            }}
            resetLabel={t("common.reset")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((prev) => !prev)}
            compactViewLabel={
              compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
            }
            onRefresh={() => refetchSubs()}
            isRefreshing={isSubsFetching}
            refreshLabel={t("common.refresh")}
          />
        }
      >
        {activeTab === "subscriptions" ? (
          <TenantSubscriptionsTable
            filteredSubs={filteredSubs}
            isSubsLoading={isSubsLoading}
            onOpenWizard={handleOpenWizard}
            formatIdr={formatIdr}
          />
        ) : (
          <div className="p-4 md:p-6">
            <TenantProratedSimulatorCard
              subscriptions={subscriptions}
              dbPlans={dbPlans}
              onOpenWizard={handleOpenWizard}
              formatIdr={formatIdr}
            />
          </div>
        )}
      </EnterpriseCommandCenterShell>

      <ChangePlanWizardModal
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        subscription={selectedSubForWizard}
        onSuccess={() => refetchSubs()}
      />
    </>
  );
}
