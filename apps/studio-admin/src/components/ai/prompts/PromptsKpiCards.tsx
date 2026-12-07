import React from "react";
import { Sparkles, Pin, Activity, Flame } from "lucide-react";
import { EnterpriseKpiGrid, RichKpiCard } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";

interface PromptsKpiCardsProps {
  totalPrompts: number;
  activeCount: number;
  pinnedCount: number;
  totalQueriesAnalyzed: number;
  trendingCount: number;
  loading?: boolean;
}

export function PromptsKpiCards({
  totalPrompts,
  activeCount,
  pinnedCount,
  totalQueriesAnalyzed,
  trendingCount,
  loading = false,
}: PromptsKpiCardsProps) {
  const { t } = useTranslation();

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("ai.prompts_kpi_total")}
        icon={<Sparkles className="size-3.5" />}
        value={loading ? "..." : totalPrompts}
        description={t("ai.prompts_kpi_total_sub", { count: activeCount })}
      />

      <RichKpiCard
        title={t("ai.prompts_kpi_pinned")}
        icon={<Pin className="size-3.5" />}
        value={loading ? "..." : pinnedCount}
        description={t("ai.prompts_kpi_pinned_sub")}
      />

      <RichKpiCard
        title={t("ai.prompts_kpi_queries")}
        icon={<Activity className="size-3.5" />}
        value={loading ? "..." : totalQueriesAnalyzed}
        description={t("ai.prompts_kpi_queries_sub")}
      />

      <RichKpiCard
        title={t("ai.prompts_kpi_trending")}
        icon={<Flame className="size-3.5" />}
        value={loading ? "..." : trendingCount}
        description={t("ai.prompts_kpi_trending_sub")}
      />
    </EnterpriseKpiGrid>
  );
}
