import { EnterpriseKpiGrid, RichKpiCard } from "@k2net/ui";
import { Users, UserCheck, Clock } from "lucide-react";
import { useTranslation } from "@k2net/i18n";

interface UserStatsProps {
  stats: {
    totalUsers: number;
    activeUsers: number;
    pendingRequests: number;
  } | null;
  loading?: boolean;
}

export function UserStats({ stats, loading = false }: UserStatsProps) {
  const { t } = useTranslation();

  return (
    <EnterpriseKpiGrid columns={3}>
      <RichKpiCard
        title={t("users.total_users")}
        icon={<Users className="size-3.5" />}
        value={loading ? "..." : (stats?.totalUsers ?? 0).toLocaleString()}
        description={t("users.total_users_desc")}
      />

      <RichKpiCard
        title={t("users.active_now")}
        icon={<UserCheck className="size-3.5" />}
        value={loading ? "..." : (stats?.activeUsers ?? 0).toLocaleString()}
        description={t("users.active_now_desc")}
      />

      <RichKpiCard
        title={t("users.open_requests")}
        icon={<Clock className="size-3.5" />}
        value={loading ? "..." : (stats?.pendingRequests ?? 0).toLocaleString()}
        description={t("users.open_requests_desc")}
      />
    </EnterpriseKpiGrid>
  );
}
