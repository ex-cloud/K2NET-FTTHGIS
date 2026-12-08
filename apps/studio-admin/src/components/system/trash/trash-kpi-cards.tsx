import {
  Trash2,
  Building2,
  ClipboardList,
  FileText,
} from "lucide-react";
import { EnterpriseKpiGrid, RichKpiCard } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import type { TrashStats } from "@/hooks/useTrashCan";

interface TrashKpiCardsProps {
  stats: TrashStats;
  loading?: boolean;
}

export function TrashKpiCards({ stats, loading = false }: TrashKpiCardsProps) {
  const { t } = useTranslation();

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("common.trash_kpi_total")}
        icon={<Trash2 className="size-3.5" />}
        value={loading ? "..." : stats.total}
        description={t("common.trash_kpi_total_sub")}
      />

      <RichKpiCard
        title={t("common.trash_kpi_orgs_projects")}
        icon={<Building2 className="size-3.5" />}
        value={loading ? "..." : stats.organizations + stats.projects}
        description={t("common.trash_kpi_orgs_projects_sub", {
          orgs: stats.organizations,
          projects: stats.projects,
        })}
      />

      <RichKpiCard
        title={t("common.trash_kpi_tasks_assets")}
        icon={<ClipboardList className="size-3.5" />}
        value={loading ? "..." : stats.tasks + stats.networkAssets}
        description={t("common.trash_kpi_tasks_assets_sub", {
          tasks: stats.tasks,
          assets: stats.networkAssets,
        })}
      />

      <RichKpiCard
        title={t("common.trash_kpi_documents")}
        icon={<FileText className="size-3.5" />}
        value={loading ? "..." : stats.documents}
        description={t("common.trash_kpi_documents_sub")}
      />
    </EnterpriseKpiGrid>
  );
}
