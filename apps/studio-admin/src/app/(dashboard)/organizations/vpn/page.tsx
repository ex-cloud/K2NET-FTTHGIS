import * as React from "react";
import { ShieldCheck } from "lucide-react";
import {
  EnterpriseCommandCenterShell,
  EnterpriseToolbar,
  TablePageSkeleton,
  toast,
  type EnterpriseCommandCenterMetaChip,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { OrganizationPageWrapper } from "@/components/page-guards/organization-page-wrapper";
import { useVpnState } from "@/components/organizations/vpn/useVpnState";
import { VpnKpiCards } from "@/components/organizations/vpn/VpnKpiCards";
import { VpnTable } from "@/components/organizations/vpn/VpnTable";
import { VpnSubnetRoutesModal } from "@/components/organizations/vpn/VpnSubnetRoutesModal";

export default function OrganizationVpnPage() {
  const { t } = useTranslation();
  const [compactView, setCompactView] = React.useState(false);

  const {
    router,
    loading,
    refresh,
    searchQuery,
    setSearchQuery,
    selectedTunnelForSubnet,
    setSelectedTunnelForSubnet,
    testingTunnelId,
    tunnels,
    filteredTunnels,
    handleCopy,
    handlePingTest,
    handleDownloadConf,
  } = useVpnState();

  const metaChips = React.useMemo<EnterpriseCommandCenterMetaChip[]>(
    () => [
      { label: t("organizations.vpn_kpi_tunnels"), count: tunnels.length },
      { label: t("organizations.vpn_kpi_nodes"), count: 3 },
    ],
    [t, tunnels.length]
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
        title={t("organizations.vpn_page_title")}
        description={t("organizations.vpn_page_desc")}
        icon={<ShieldCheck className="h-5 w-5 text-primary" />}
        metaChips={metaChips}
        compactView={compactView}
        kpiGrid={<VpnKpiCards tunnels={tunnels} />}
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("organizations.vpn_search_placeholder")}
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
              toast.success(t("organizations.vpn_refresh_toast"));
            }}
            refreshLabel={t("common.refresh")}
          />
        }
      >
        <VpnTable
          filteredTunnels={filteredTunnels}
          testingTunnelId={testingTunnelId}
          onNavigateNetwork={(slug) => router.push(`/organizations/${slug}?tab=network`)}
          onPingTest={handlePingTest}
          onSelectSubnet={(tunnel) => setSelectedTunnelForSubnet(tunnel)}
          onDownloadConf={handleDownloadConf}
          onCopy={handleCopy}
        />
      </EnterpriseCommandCenterShell>

      <VpnSubnetRoutesModal
        selectedTunnel={selectedTunnelForSubnet}
        onClose={() => setSelectedTunnelForSubnet(null)}
        onDownloadConf={handleDownloadConf}
      />
    </OrganizationPageWrapper>
  );
}
