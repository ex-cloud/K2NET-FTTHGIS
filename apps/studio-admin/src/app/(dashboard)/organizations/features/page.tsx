import * as React from "react";
import { Sliders, Sparkles } from "lucide-react";
import {
  ActionTooltip,
  Button,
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
import { useFeaturesState } from "@/components/organizations/features/useFeaturesState";
import { FeaturesKpiCards } from "@/components/organizations/features/FeaturesKpiCards";
import { FeaturesEntitlementLegend } from "@/components/organizations/features/FeaturesEntitlementLegend";
import { FeaturesTable } from "@/components/organizations/features/FeaturesTable";

export default function OrganizationFeaturesPage() {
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
    filteredOrgs,
    totalOrgs,
    stats,
    handleToggleFlag,
    handleBulkEnableEnterpriseAI,
    handleCopy,
  } = useFeaturesState();

  const metaChips = React.useMemo<EnterpriseCommandCenterMetaChip[]>(
    () => [
      { label: t("organizations.total"), count: totalOrgs },
      { label: t("organizations.features_kpi_olt"), count: stats.oltPoller },
      { label: t("organizations.features_kpi_ai"), count: stats.aiCopilot },
    ],
    [t, totalOrgs, stats.oltPoller, stats.aiCopilot]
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
        title={t("organizations.features_page_title")}
        description={t("organizations.features_page_desc")}
        icon={<Sliders className="h-5 w-5 text-primary" />}
        metaChips={metaChips}
        compactView={compactView}
        kpiGrid={
          <div className="space-y-3">
            <FeaturesKpiCards stats={stats} totalOrgs={totalOrgs} />
            <FeaturesEntitlementLegend />
          </div>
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
              toast.success(t("organizations.features_refresh_toast"));
            }}
            refreshLabel={t("common.refresh")}
            primaryAction={
              <ActionTooltip
                label={t("organizations.features_bulk_ai_tooltip")}
                shortcut="A"
              >
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleBulkEnableEnterpriseAI}
                  className="border-border/80 bg-card hover:bg-muted text-foreground gap-1.5 shadow-2xs cursor-pointer"
                >
                  <Sparkles className="size-3.5 text-primary" />
                  <span>{t("organizations.features_bulk_ai_btn")}</span>
                </Button>
              </ActionTooltip>
            }
          />
        }
      >
        <FeaturesTable
          filteredOrgs={filteredOrgs}
          onNavigateDetail={(slug) => router.push(`/organizations/${slug}`)}
          onToggleFlag={handleToggleFlag}
          onCopy={handleCopy}
        />
      </EnterpriseCommandCenterShell>
    </OrganizationPageWrapper>
  );
}
