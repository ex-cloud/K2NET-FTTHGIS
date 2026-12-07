import * as React from "react";
import { Building2 } from "lucide-react";
import { EnterpriseCommandCenterShell } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { OrganizationPageWrapper } from "@/components/page-guards/organization-page-wrapper";
import { OrganizationKpiStrip } from "@/components/organizations/OrganizationKpiStrip";
import { OrganizationToolbar } from "@/components/organizations/OrganizationToolbar";
import { OrganizationBulkActionBar } from "@/components/organizations/OrganizationBulkActionBar";
import { useOrganizationMetaChips } from "@/components/organizations/OrganizationStatsHeader";
import { ActiveImpersonationBanner } from "@/components/organizations/ActiveImpersonationBanner";
import { OrganizationsDataView } from "@/components/organizations/OrganizationsDataView";
import { OrganizationsModals } from "@/components/organizations/OrganizationsModals";
import { useOrganizationsDirectory } from "@/components/organizations/useOrganizationsDirectory";

export default function AdminOrganizationsPage() {
  const { t } = useTranslation();
  const dir = useOrganizationsDirectory();
  const metaChips = useOrganizationMetaChips(dir.enrichedOrganizations);

  return (
    <OrganizationPageWrapper>
      <EnterpriseCommandCenterShell
        title={t("organizations.cmd_center_title")}
        description={t("organizations.cmd_center_desc")}
        icon={<Building2 className="h-5 w-5 text-primary" />}
        metaChips={metaChips}
        compactView={dir.compactView}
        kpiGrid={
          <OrganizationKpiStrip
            organizations={dir.enrichedOrganizations}
            compactView={false}
          />
        }
        toolbar={
          <OrganizationToolbar
            searchQuery={dir.searchQuery}
            setSearchQuery={dir.setSearchQuery}
            statusFilter={dir.activeStatusFilter}
            setStatusFilter={dir.setStatusFilter}
            planFilter={dir.planFilter}
            setPlanFilter={dir.setPlanFilter}
            viewMode={dir.viewMode}
            setViewMode={dir.setViewMode}
            compactView={dir.compactView}
            setCompactView={dir.setCompactView}
            loading={dir.isLoading}
            onRefresh={dir.refetch}
            onNewOrganization={() => dir.setWizardOpen(true)}
            onImportBackup={() => dir.setIsImportModalOpen(true)}
          />
        }
      >
        <ActiveImpersonationBanner
          activeSession={dir.activeSession}
          terminating={dir.terminating}
          onReopenPortal={dir.reopenTenantPortal}
          onStopSession={() => dir.stopActiveSession()}
        />

        <OrganizationsDataView
          isLoading={dir.isLoading}
          viewMode={dir.viewMode}
          filteredOrganizations={dir.filteredOrganizations}
          selectedIds={dir.selectedIds}
          activeSession={dir.activeSession}
          onToggleSelect={dir.handleToggleSelect}
          onToggleSelectAll={dir.handleToggleSelectAll}
          onImpersonate={(org) => dir.setActiveImpersonateOrg(org)}
          onStopImpersonation={() => dir.stopActiveSession()}
          onReopenPortal={dir.reopenTenantPortal}
          onOpenDomainModal={(org) => dir.setActiveDomainOrg(org)}
          onOpenQuotaModal={(org) => dir.setActiveQuotaOrg(org)}
          onOpenFlagsModal={(org) => dir.setActiveFlagsOrg(org)}
          onExtendTrial={dir.handleExtendTrial}
          onUpdateStatus={dir.handleUpdateStatus}
          onDelete={(org) => dir.setOrgToDelete(org)}
        />
      </EnterpriseCommandCenterShell>

      <OrganizationBulkActionBar
        selectedCount={dir.selectedIds.length}
        onClearSelection={() => dir.setSelectedIds([])}
        onBulkSuspend={dir.handleBulkSuspend}
        onBulkResume={dir.handleBulkResume}
        onBulkBroadcast={dir.handleBulkBroadcast}
        onBulkExport={dir.handleBulkExport}
        onBulkBackupJson={dir.handleBulkBackupJson}
      />

      <OrganizationsModals
        activeDomainOrg={dir.activeDomainOrg}
        setActiveDomainOrg={dir.setActiveDomainOrg}
        activeQuotaOrg={dir.activeQuotaOrg}
        setActiveQuotaOrg={dir.setActiveQuotaOrg}
        activeFlagsOrg={dir.activeFlagsOrg}
        setActiveFlagsOrg={dir.setActiveFlagsOrg}
        activeImpersonateOrg={dir.activeImpersonateOrg}
        setActiveImpersonateOrg={dir.setActiveImpersonateOrg}
        wizardOpen={dir.wizardOpen}
        setWizardOpen={dir.setWizardOpen}
        orgToDelete={dir.orgToDelete}
        setOrgToDelete={dir.setOrgToDelete}
        isImportModalOpen={dir.isImportModalOpen}
        setIsImportModalOpen={dir.setIsImportModalOpen}
        refetch={dir.refetch}
        updateOrganization={dir.updateOrganization}
        deleteOrg={dir.deleteOrg}
        accessToken={dir.session?.accessToken ?? undefined}
      />
    </OrganizationPageWrapper>
  );
}
