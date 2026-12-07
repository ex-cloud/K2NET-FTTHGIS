import { EnterpriseKpiGrid, RichKpiCard } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { Map, Radio, MessageSquare, Sparkles } from "lucide-react";
import type { AdoptionStats } from "./types";

interface FeaturesKpiCardsProps {
  stats: AdoptionStats;
  totalOrgs: number;
}

export function FeaturesKpiCards({ stats, totalOrgs }: FeaturesKpiCardsProps) {
  const { t } = useTranslation();
  const safeTotal = Math.max(totalOrgs, 1);

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("organizations.features_kpi_gis")}
        value={`${Math.round((stats.gisCore / safeTotal) * 100)}%`}
        subValue={`${stats.gisCore}/${totalOrgs}`}
        description={t("organizations.features_kpi_gis_desc")}
        icon={<Map className="h-3.5 w-3.5 text-primary" />}
      />

      <RichKpiCard
        title={t("organizations.features_kpi_olt")}
        value={`${Math.round((stats.oltPoller / safeTotal) * 100)}%`}
        subValue={`${stats.oltPoller}/${totalOrgs}`}
        description={t("organizations.features_kpi_olt_desc")}
        icon={<Radio className="h-3.5 w-3.5 text-primary" />}
      />

      <RichKpiCard
        title={t("organizations.features_kpi_wa")}
        value={`${Math.round((stats.whatsapp / safeTotal) * 100)}%`}
        subValue={`${stats.whatsapp}/${totalOrgs}`}
        description={t("organizations.features_kpi_wa_desc")}
        icon={<MessageSquare className="h-3.5 w-3.5" />}
      />

      <RichKpiCard
        title={t("organizations.features_kpi_ai")}
        value={`${Math.round((stats.aiCopilot / safeTotal) * 100)}%`}
        subValue={`${stats.aiCopilot}/${totalOrgs}`}
        description={t("organizations.features_kpi_ai_desc")}
        icon={<Sparkles className="h-3.5 w-3.5 text-primary" />}
      />
    </EnterpriseKpiGrid>
  );
}
