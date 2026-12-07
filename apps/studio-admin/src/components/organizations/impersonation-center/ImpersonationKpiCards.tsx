import { Activity, Calendar, FileText, Clock, Building2 } from "lucide-react";
import { EnterpriseKpiGrid, RichKpiCard } from "@k2net/ui";
import type { ImpersonationStats } from "@/hooks/useImpersonationCenter";
import { formatDuration } from "./types";
import { useTranslation } from "@k2net/i18n";

interface ImpersonationKpiCardsProps {
  stats: ImpersonationStats;
}

export function ImpersonationKpiCards({ stats }: ImpersonationKpiCardsProps) {
  const { t } = useTranslation();

  return (
    <EnterpriseKpiGrid columns={4} className="lg:grid-cols-5">
      <RichKpiCard
        title={t("organizations.impersonation_kpi_active")}
        value={
          <span className={stats.activeCount > 0 ? "text-amber-500" : "text-foreground"}>
            {stats.activeCount}
          </span>
        }
        description={
          stats.activeCount > 0
            ? t("organizations.impersonation_session_active")
            : t("organizations.impersonation_no_active_session")
        }
        icon={<Activity className="h-3.5 w-3.5 text-amber-500" />}
      />

      <RichKpiCard
        title={t("organizations.impersonation_kpi_today")}
        value={stats.todayCount}
        description={t("organizations.impersonation_kpi_today_desc")}
        icon={<Calendar className="h-3.5 w-3.5" />}
      />

      <RichKpiCard
        title={t("organizations.impersonation_kpi_7d")}
        value={stats.total7dCount}
        description={t("organizations.impersonation_kpi_7d_desc")}
        icon={<FileText className="h-3.5 w-3.5" />}
      />

      <RichKpiCard
        title={t("organizations.impersonation_kpi_avg_duration")}
        value={formatDuration(stats.avgDurationSeconds)}
        description={t("organizations.impersonation_kpi_avg_duration_desc")}
        icon={<Clock className="h-3.5 w-3.5" />}
      />

      <RichKpiCard
        title={t("organizations.impersonation_kpi_unique_tenants")}
        value={<span className="text-primary">{stats.uniqueTenants7dCount}</span>}
        description={
          stats.forceRevokedCount > 0
            ? t("organizations.impersonation_kpi_revoked_count", {
                count: stats.forceRevokedCount,
              })
            : t("organizations.impersonation_kpi_no_revoked")
        }
        icon={<Building2 className="h-3.5 w-3.5 text-primary" />}
      />
    </EnterpriseKpiGrid>
  );
}
