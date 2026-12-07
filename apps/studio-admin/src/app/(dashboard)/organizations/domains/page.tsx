import * as React from "react";
import { Globe } from "lucide-react";
import {
  EnterpriseCommandCenterShell,
  EnterpriseToolbar,
  TablePageSkeleton,
  toast,
  type EnterpriseCommandCenterMetaChip,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { OrganizationPageWrapper } from "@/components/page-guards/organization-page-wrapper";
import { TenantDomainModal } from "@/components/organizations/TenantDomainModal";
import { useDomainsState } from "@/components/organizations/domains/useDomainsState";
import { DomainsKpiCards } from "@/components/organizations/domains/DomainsKpiCards";
import { DomainsTable } from "@/components/organizations/domains/DomainsTable";
import { DnsDiagnosticsModal } from "@/components/organizations/domains/DnsDiagnosticsModal";

export default function OrganizationDomainsPage() {
  const { t } = useTranslation();
  const [compactView, setCompactView] = React.useState(false);

  const {
    router,
    loading,
    refresh,
    searchQuery,
    setSearchQuery,
    selectedOrgForDomain,
    setSelectedOrgForDomain,
    diagnosticsOpen,
    setDiagnosticsOpen,
    diagnosingDomain,
    diagnosticsOutput,
    runningDiag,
    organizations,
    filteredOrgs,
    handleCopy,
    handleRunDiagnostics,
  } = useDomainsState();

  const customDomainsCount = React.useMemo(
    () => organizations.filter((o) => Boolean(o.customDomain)).length,
    [organizations]
  );

  const metaChips = React.useMemo<EnterpriseCommandCenterMetaChip[]>(
    () => [
      { label: t("organizations.domains_kpi_custom"), count: customDomainsCount },
      { label: t("organizations.domains_kpi_subdomains"), count: organizations.length },
    ],
    [t, customDomainsCount, organizations.length]
  );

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
        title={t("organizations.domains_page_title")}
        description={t("organizations.domains_page_desc")}
        icon={<Globe className="h-5 w-5 text-primary" />}
        metaChips={metaChips}
        compactView={compactView}
        kpiGrid={
          <DomainsKpiCards organizations={organizations} onCopy={handleCopy} />
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("organizations.domains_search_placeholder")}
            clearSearchLabel={t("common.clear_search")}
            hasActiveFilters={searchQuery.trim() !== ""}
            onResetFilters={() => setSearchQuery("")}
            resetLabel={t("common.reset")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((prev) => !prev)}
            compactViewLabel={
              compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
            }
            onRefresh={() => {
              refresh();
              toast.success(t("organizations.domains_refresh_toast"));
            }}
            refreshLabel={t("common.refresh")}
          />
        }
      >
        <DomainsTable
          filteredOrgs={filteredOrgs}
          onNavigateDetail={(slug) => router.push(`/organizations/${slug}`)}
          onRunDiagnostics={handleRunDiagnostics}
          onConfigDomain={(org) => setSelectedOrgForDomain(org)}
          onCopy={handleCopy}
        />
      </EnterpriseCommandCenterShell>

      <TenantDomainModal
        organization={selectedOrgForDomain}
        isOpen={Boolean(selectedOrgForDomain)}
        onClose={() => setSelectedOrgForDomain(null)}
        onSaveDomain={async () => {
          refresh();
        }}
      />

      <DnsDiagnosticsModal
        open={diagnosticsOpen}
        onOpenChange={setDiagnosticsOpen}
        diagnosingDomain={diagnosingDomain}
        diagnosticsOutput={diagnosticsOutput}
        runningDiag={runningDiag}
      />
    </OrganizationPageWrapper>
  );
}
