import * as React from "react";
import { ShieldAlert } from "lucide-react";
import {
  Badge,
  EnterpriseCommandCenterShell,
  EnterpriseToolbar,
  type EnterpriseCommandCenterMetaChip,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  useImpersonationCenter,
  type ImpersonationSessionItem,
} from "@/hooks/useImpersonationCenter";
import { usePermissions } from "@/hooks/use-permissions";
import { ImpersonationKpiCards } from "@/components/organizations/impersonation-center/ImpersonationKpiCards";
import { ImpersonationActiveTable } from "@/components/organizations/impersonation-center/ImpersonationActiveTable";
import { ImpersonationHistoryTable } from "@/components/organizations/impersonation-center/ImpersonationHistoryTable";
import { ImpersonationAuditModal } from "@/components/organizations/impersonation-center/ImpersonationAuditModal";
import { ImpersonationRevokeModal } from "@/components/organizations/impersonation-center/ImpersonationRevokeModal";

export default function ImpersonationCenterPage() {
  const { t } = useTranslation();
  const [compactView, setCompactView] = React.useState(false);

  const {
    stats,
    activeSessions,
    historySessions,
    loading,
    actionLoadingId,
    page,
    setPage,
    totalPages,
    totalElements,
    statusFilter,
    setStatusFilter,
    searchQuery,
    setSearchQuery,
    refresh,
    emergencyRevoke,
    emergencyRevokeAll,
    reopenPortal,
  } = useImpersonationCenter();

  const { isSuperAdmin, canAccess } = usePermissions();
  const canForceRevoke =
    isSuperAdmin || canAccess("system.support.impersonate.force-revoke");

  const [selectedSession, setSelectedSession] =
    React.useState<ImpersonationSessionItem | null>(null);
  const [revokeTarget, setRevokeTarget] =
    React.useState<ImpersonationSessionItem | null>(null);

  const metaChips = React.useMemo<EnterpriseCommandCenterMetaChip[]>(
    () => [
      {
        label: t("organizations.impersonation_kpi_active"),
        count: stats.activeCount,
        variant: stats.activeCount > 0 ? "destructive" : "muted",
      },
      { label: t("organizations.impersonation_kpi_today"), count: stats.todayCount },
      { label: t("organizations.impersonation_kpi_7d"), count: stats.total7dCount },
    ],
    [t, stats.activeCount, stats.todayCount, stats.total7dCount]
  );

  const hasActiveFilters = searchQuery.trim() !== "" || statusFilter !== "ALL";

  return (
    <>
      <EnterpriseCommandCenterShell
        title={t("organizations.impersonation_page_title")}
        description={t("organizations.impersonation_page_desc")}
        icon={<ShieldAlert className="h-5 w-5 text-primary" />}
        badge={
          <Badge
            variant="outline"
            className="border-amber-500/30 bg-amber-500/10 text-amber-500 text-[10px] font-mono uppercase"
          >
            {canForceRevoke
              ? t("organizations.impersonation_mode_revoke")
              : t("organizations.impersonation_mode_readonly")}
          </Badge>
        }
        metaChips={metaChips}
        compactView={compactView}
        kpiGrid={<ImpersonationKpiCards stats={stats} />}
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={(val) => {
              setSearchQuery(val);
              setPage(0);
            }}
            searchPlaceholder={t("organizations.impersonation_search_placeholder")}
            clearSearchLabel={t("common.clear_search")}
            filters={
              <div className="flex items-center h-7 gap-0.5 bg-muted/50 p-0.5 rounded-md border border-border/80">
                {(["ALL", "ACTIVE", "REVOKED", "EXPIRED"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setStatusFilter(st);
                      setPage(0);
                    }}
                    className={`px-2.5 h-6 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                      statusFilter === st
                        ? "bg-background text-foreground shadow-xs font-semibold"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {st === "ALL" ? t("common.all") : st}
                  </button>
                ))}
              </div>
            }
            hasActiveFilters={hasActiveFilters}
            onResetFilters={() => {
              setSearchQuery("");
              setStatusFilter("ALL");
              setPage(0);
            }}
            resetLabel={t("common.reset")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((prev) => !prev)}
            compactViewLabel={
              compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
            }
            onRefresh={() => refresh()}
            isRefreshing={loading}
            refreshLabel={t("common.refresh")}
          />
        }
      >
        <div className="p-4 md:p-6 space-y-6">
          <ImpersonationActiveTable
            activeSessions={activeSessions}
            canForceRevoke={canForceRevoke}
            actionLoadingId={actionLoadingId}
            onReopenPortal={reopenPortal}
            onRevokeClick={(s) => setRevokeTarget(s)}
            onRevokeAllClick={() => emergencyRevokeAll()}
          />

          <ImpersonationHistoryTable
            historySessions={historySessions}
            totalElements={totalElements}
            totalPages={totalPages}
            page={page}
            setPage={setPage}
            loading={loading}
            onSelectSession={(s) => setSelectedSession(s)}
          />
        </div>
      </EnterpriseCommandCenterShell>

      <ImpersonationAuditModal
        selectedSession={selectedSession}
        onClose={() => setSelectedSession(null)}
      />

      <ImpersonationRevokeModal
        revokeTarget={revokeTarget}
        onClose={() => setRevokeTarget(null)}
        onConfirm={async (target) => {
          setRevokeTarget(null);
          await emergencyRevoke(target.id, target.targetOrgName);
        }}
      />
    </>
  );
}
