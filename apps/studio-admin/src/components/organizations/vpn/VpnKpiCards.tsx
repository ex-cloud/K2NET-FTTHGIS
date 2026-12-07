import { ShieldCheck, Activity, Radio, Network } from "lucide-react";
import { EnterpriseKpiGrid, RichKpiCard } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { VpnTunnelInfo } from "./types";

interface VpnKpiCardsProps {
  tunnels: VpnTunnelInfo[];
}

export function VpnKpiCards({ tunnels }: VpnKpiCardsProps) {
  const { t } = useTranslation();
  const count = tunnels.length;

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("organizations.vpn_kpi_tunnels")}
        value={`${count} / ${count}`}
        subValue="100% Up"
        description={t("organizations.vpn_kpi_tunnels_desc")}
        icon={<ShieldCheck className="h-3.5 w-3.5 text-primary" />}
      />

      <RichKpiCard
        title={t("organizations.vpn_kpi_latency")}
        value="12.4 ms"
        subValue="SNMP"
        description={t("organizations.vpn_kpi_latency_desc")}
        icon={<Activity className="h-3.5 w-3.5" />}
      />

      <RichKpiCard
        title={t("organizations.vpn_kpi_throughput")}
        value="28.6 Mbps"
        subValue="Poller"
        description={t("organizations.vpn_kpi_throughput_desc")}
        icon={<Radio className="h-3.5 w-3.5" />}
      />

      <RichKpiCard
        title={t("organizations.vpn_kpi_nodes")}
        value="3 Nodes"
        subValue="HA"
        description={t("organizations.vpn_kpi_nodes_desc")}
        icon={<Network className="h-3.5 w-3.5" />}
      />
    </EnterpriseKpiGrid>
  );
}
