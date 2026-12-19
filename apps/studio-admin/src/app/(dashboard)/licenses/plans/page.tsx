import * as React from "react";
import { PageHero, Button, PageLayout } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { Sliders, RefreshCcw } from "lucide-react";
import {
  useSubscriptionPlans,
  type SubscriptionPlanMaster,
} from "@/hooks/useSubscriptionPlans";
import { usePlatformPackages } from "@/hooks/usePlatformPackages";
import { PlanKpiCards } from "@/components/licenses/PlanKpiCards";
import { PlanTiersGrid } from "@/components/licenses/PlanTiersGrid";
import { EditSubscriptionPlanModal } from "@/components/licenses/EditSubscriptionPlanModal";
import { PlanVersionsModal } from "@/components/licenses/PlanVersionsModal";

export default function LicensePlansPage() {
  const { t } = useTranslation();
  const { data: plans = [], isLoading, refetch, isFetching } = useSubscriptionPlans();
  const { data: packages = [] } = usePlatformPackages();
  const includedPackageSummaries = React.useMemo(
    () =>
      packages
        .filter((pkg) => pkg.published || pkg.lifecycleStatus === "PUBLISHED" || pkg.lifecycleStatus === "CORE_BUNDLED")
        .map((pkg) => ({
          code: pkg.packageCode,
          name: pkg.packageName,
          includedInTiers: pkg.includedInTiers,
        })),
    [packages]
  );

  const [selectedPlan, setSelectedPlan] = React.useState<SubscriptionPlanMaster | null>(null);
  const [editModalOpen, setEditModalOpen] = React.useState<boolean>(false);
  const [versionsModalOpen, setVersionsModalOpen] = React.useState<boolean>(false);

  const handleOpenEdit = (plan: SubscriptionPlanMaster) => {
    setSelectedPlan(plan);
    setEditModalOpen(true);
  };

  const handleOpenVersions = (plan: SubscriptionPlanMaster) => {
    setSelectedPlan(plan);
    setVersionsModalOpen(true);
  };

  return (
    <PageLayout variant="workspace" spaceY="space-y-6">
      {/* Page Hero Header */}
      <PageHero
        bordered={false}
        className="pb-0"
        eyebrow="CATALOG"
        title={t("nav.plan_tiers_quotas")}
          icon={Sliders}
          subtitle={t("license.plans.subtitle")}
          meta={
            <div className="flex flex-wrap items-center gap-2 text-xs md:text-sm text-muted-foreground/90 font-medium">
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-foreground font-mono">{plans.length}</span>
                <span>{t("license.plans.kpi_total_plans")}</span>
              </div>
              <span className="text-muted-foreground/30 px-1">/</span>
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-foreground font-mono">
                  {plans.filter((p) => p.hasSso).length}
                </span>
                <span>SSO Ready</span>
              </div>
            </div>
          }
          actions={
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => refetch()}
                disabled={isFetching}
                className="gap-1.5 text-xs font-medium"
              >
                <RefreshCcw className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} />
                <span>{t("common.refresh")}</span>
              </Button>
            </div>
          }
        />

      {/* Main Content Area */}
      <PlanKpiCards plans={plans} loading={isLoading} />
      <PlanTiersGrid
        plans={plans}
        packages={includedPackageSummaries}
        loading={isLoading}
        onEdit={handleOpenEdit}
        onManageVersions={handleOpenVersions}
      />

      {/* Edit Plan Modal */}
      <EditSubscriptionPlanModal
        plan={selectedPlan}
        open={editModalOpen}
        onOpenChange={setEditModalOpen}
      />

      {/* Plan Versions Modal */}
      <PlanVersionsModal
        plan={selectedPlan}
        open={versionsModalOpen}
        onOpenChange={setVersionsModalOpen}
      />
    </PageLayout>
  );
}
