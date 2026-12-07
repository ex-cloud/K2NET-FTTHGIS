import { Network, Server, Database, Cpu } from "lucide-react";
import { EnterpriseKpiGrid, RichKpiCard } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";

interface QuotasKpiCardsProps {
  totalUsedOlts: number;
  totalMaxOlts: number;
  totalUsedOdps: number;
  totalMaxOdps: number;
  totalStorageGb: number;
  totalMaxStorageGb: number;
}

export function QuotasKpiCards({
  totalUsedOlts,
  totalMaxOlts,
  totalUsedOdps,
  totalMaxOdps,
  totalStorageGb,
  totalMaxStorageGb,
}: QuotasKpiCardsProps) {
  const { t } = useTranslation();
  const oltPct = totalMaxOlts > 0 ? Math.round((totalUsedOlts / totalMaxOlts) * 100) : 0;
  const odpPct = totalMaxOdps > 0 ? Math.round((totalUsedOdps / totalMaxOdps) * 100) : 0;
  const storagePct =
    totalMaxStorageGb > 0 ? Math.round((totalStorageGb / totalMaxStorageGb) * 100) : 0;

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("organizations.quotas_kpi_olt")}
        value={
          <>
            {totalUsedOlts}{" "}
            <span className="text-xs font-normal text-muted-foreground">/ {totalMaxOlts}</span>
          </>
        }
        subValue={`${oltPct}%`}
        description={t("organizations.quotas_kpi_olt_desc")}
        icon={<Network className="h-3.5 w-3.5 text-primary" />}
      />

      <RichKpiCard
        title={t("organizations.quotas_kpi_odp")}
        value={
          <>
            {totalUsedOdps.toLocaleString()}{" "}
            <span className="text-xs font-normal text-muted-foreground">
              / {totalMaxOdps.toLocaleString()}
            </span>
          </>
        }
        subValue={`${odpPct}%`}
        description={t("organizations.quotas_kpi_odp_desc")}
        icon={<Server className="h-3.5 w-3.5" />}
      />

      <RichKpiCard
        title={t("organizations.quotas_kpi_storage")}
        value={
          <>
            {totalStorageGb}{" "}
            <span className="text-xs font-normal text-muted-foreground">
              / {totalMaxStorageGb} GB
            </span>
          </>
        }
        subValue={`${storagePct}%`}
        description={t("organizations.quotas_kpi_storage_desc")}
        icon={<Database className="h-3.5 w-3.5" />}
      />

      <RichKpiCard
        title={t("organizations.quotas_kpi_rate")}
        value="20,000"
        subValue="Max RPM"
        description={t("organizations.quotas_kpi_rate_desc")}
        icon={<Cpu className="h-3.5 w-3.5" />}
      />
    </EnterpriseKpiGrid>
  );
}
