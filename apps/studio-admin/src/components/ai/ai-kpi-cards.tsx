import React from "react";
import { Cpu, BookOpen, BrainCircuit, Sparkles } from "lucide-react";
import { EnterpriseKpiGrid, RichKpiCard } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { type AiKnowledgeStats } from "@/lib/actions/gateways";
import { formatBytes } from "./types";

interface AiKpiCardsProps {
  stats: AiKnowledgeStats | null;
  loading: boolean;
  onOpenExplorer: () => void;
}

export function AiKpiCards({ stats, loading, onOpenExplorer }: AiKpiCardsProps) {
  const { t } = useTranslation();
  const docCount = stats?.total_documents || 0;
  const chunkCount = stats?.total_chunks || 0;

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("ai.kpi_service_engine")}
        icon={<Cpu className="size-3.5" />}
        value="Port 5012"
        subValue={t("ai.kpi_gateway_online")}
        description={t("ai.kpi_service_engine_sub")}
      />

      <RichKpiCard
        title={t("ai.kpi_indexed_docs")}
        icon={<BookOpen className="size-3.5" />}
        value={loading ? "..." : docCount}
        subValue={docCount > 0 ? "100%" : "0%"}
        description={t("ai.kpi_indexed_docs_sub", {
          size: formatBytes(stats?.total_size_bytes || 0),
        })}
      />

      <RichKpiCard
        title={t("ai.kpi_vector_chunks")}
        icon={<BrainCircuit className="size-3.5" />}
        value={loading ? "..." : chunkCount}
        subValue={t("ai.kpi_vector_explore_hint")}
        description={t("ai.kpi_vector_chunks_sub")}
        onClick={onOpenExplorer}
      />

      <RichKpiCard
        title={t("ai.kpi_active_llm")}
        icon={<Sparkles className="size-3.5" />}
        value={stats?.llm_provider || "GEMINI"}
        subValue={t("ai.kpi_redis_cache_badge")}
        description={stats?.chat_model || "gemini-2.5-flash"}
      />
    </EnterpriseKpiGrid>
  );
}
