import * as React from "react";
import { Network } from "lucide-react";
import {
  EnterpriseCommandCenterShell,
  EnterpriseToolbar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TablePageSkeleton,
  toast,
  type EnterpriseCommandCenterMetaChip,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { OrganizationPageWrapper } from "@/components/page-guards/organization-page-wrapper";
import { TenantQuotaModal } from "@/components/organizations/TenantQuotaModal";
import { useQuotasState } from "@/components/organizations/quotas/useQuotasState";
import { QuotasKpiCards } from "@/components/organizations/quotas/QuotasKpiCards";
import { QuotasTable } from "@/components/organizations/quotas/QuotasTable";

export default function OrganizationQuotasPage() {
  const { t } = useTranslation();
  const [compactView, setCompactView] = React.useState(false);

  const {
    router,
    loading,
    refresh,
    searchQuery,
    setSearchQuery,
    planFilter,
    setPlanFilter,
    selectedOrgForQuota,
    setSelectedOrgForQuota,
    organizations,
    filteredOrgs,
    totalMaxOlts,
    totalUsedOlts,
    totalMaxOdps,
    totalUsedOdps,
    totalMaxStorageGb,
    totalStorageGb,
    handleCopy,
    handleSaveQuotas,
  } = useQuotasState();

  const metaChips = React.useMemo<EnterpriseCommandCenterMetaChip[]>(
    () => [
      { label: t("organizations.total"), count: organizations.length },
      { label: t("organizations.quotas_kpi_olt"), count: `${totalUsedOlts}/${totalMaxOlts}` },
      { label: t("organizations.quotas_kpi_odp"), count: `${totalUsedOdps}/${totalMaxOdps}` },
    ],
    [t, organizations.length, totalUsedOlts, totalMaxOlts, totalUsedOdps, totalMaxOdps]
  );

  const hasActiveFilters = searchQuery.trim() !== "" || planFilter !== "ALL";

  if (loading) {
    return (
      <OrganizationPageWrapper>
        <TablePageSkeleton />
      </OrganizationPageWrapper>
    );
  }

  return (
    <OrganizationPageWrapper>
      <EnterpriseCommandCenterShell
        title={t("organizations.quotas_page_title")}
        description={t("organizations.quotas_page_desc")}
        icon={<Network className="h-5 w-5 text-primary" />}
        metaChips={metaChips}
        compactView={compactView}
        kpiGrid={
          <QuotasKpiCards
            totalUsedOlts={totalUsedOlts}
            totalMaxOlts={totalMaxOlts}
            totalUsedOdps={totalUsedOdps}
            totalMaxOdps={totalMaxOdps}
            totalStorageGb={totalStorageGb}
            totalMaxStorageGb={totalMaxStorageGb}
          />
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("organizations.features_search_placeholder")}
            clearSearchLabel={t("common.clear_search")}
            filters={
              <Select value={planFilter} onValueChange={setPlanFilter}>
                <SelectTrigger className="h-7 w-[140px] text-xs bg-card border-border/80 text-foreground">
                  <SelectValue placeholder={t("organizations.all_plans")} />
                </SelectTrigger>
                <SelectContent className="bg-popover border-border text-foreground text-xs">
                  <SelectItem value="ALL">{t("organizations.all_plans")}</SelectItem>
                  <SelectItem value="Free">{t("billing.free_trial")}</SelectItem>
                  <SelectItem value="Starter">{t("billing.starter")}</SelectItem>
                  <SelectItem value="Professional">{t("billing.pro")}</SelectItem>
                  <SelectItem value="Enterprise">{t("billing.enterprise")}</SelectItem>
                </SelectContent>
              </Select>
            }
            hasActiveFilters={hasActiveFilters}
            onResetFilters={() => {
              setSearchQuery("");
              setPlanFilter("ALL");
            }}
            resetLabel={t("common.reset")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((prev) => !prev)}
            compactViewLabel={
              compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
            }
            onRefresh={() => {
              refresh();
              toast.success(t("organizations.quotas_refresh_toast"));
            }}
            refreshLabel={t("common.refresh")}
          />
        }
      >
        <QuotasTable
          filteredOrgs={filteredOrgs}
          onNavigateDetail={(slug) => router.push(`/organizations/${slug}`)}
          onAdjustQuotas={(org) => setSelectedOrgForQuota(org)}
          onCopy={handleCopy}
        />
      </EnterpriseCommandCenterShell>

      <TenantQuotaModal
        organization={selectedOrgForQuota}
        isOpen={Boolean(selectedOrgForQuota)}
        onClose={() => setSelectedOrgForQuota(null)}
        onSaveQuotas={handleSaveQuotas}
      />
    </OrganizationPageWrapper>
  );
}
