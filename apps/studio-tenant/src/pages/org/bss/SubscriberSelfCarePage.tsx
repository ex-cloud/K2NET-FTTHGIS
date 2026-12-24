import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  DataTable,
  DataTableServerPagination,
  EnterpriseCommandCenterShell,
  EnterpriseToolbar,
} from "@k2net/ui";
import { Bot, KeyRound, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { extractTenantSlug } from "../../../lib/keycloak-config";
import { usePermissions } from "../../../hooks/use-permissions";
import { useProjects } from "../../../hooks/useProjects";
import { IssueMagicLinkModal, WaBotSimulatorModal } from "./SelfCareModals";
import {
  BotLogDetailModal,
  PurgeInactiveSessionsModal,
  RevokeSessionConfirmModal,
  SelfCareSettingsModal,
} from "./SelfCareSettingsModals";
import {
  buildSelfCareLogColumns,
  buildSelfCareSessionColumns,
  computeSelfCareActiveFilters,
  downloadCsvBlob,
  extractPageRows,
  SelfCareEntitlementBanner,
  SelfCareHeaderActions,
  SelfCareKpiRow,
  SelfCareToolbarActions,
  SelfCareToolbarFilters,
} from "./SelfCareTableParts";
import type {
  PageEnvelope,
  PortalSessionItem,
  SelfCareConfigItem,
  SelfCareCustomerOption,
  SelfCareSummaryItem,
  WaBotLogItem,
} from "./self-care-types";

function resolvePortalPath(summarySlug?: string, configSlug?: string): string {
  const fromApi = summarySlug || configSlug;
  if (fromApi) return `/portal/${fromApi}`;
  const slug = extractTenantSlug();
  return slug && slug !== "__invalid_reserved__" ? `/portal/${slug}` : "";
}

function buildQueryParams(entries: Record<string, string>): string {
  const qs = new URLSearchParams();
  Object.entries(entries).forEach(([k, v]) => {
    if (v && v !== "ALL") qs.set(k, v);
  });
  return qs.toString();
}

function buildSelfCareMetaChips(t: ReturnType<typeof useTranslation>["t"], summary?: SelfCareSummaryItem) {
  return [
    { label: t("billing.sc_kpi_active_sessions"), count: summary?.activeSessionsCount ?? 0 },
    { label: t("billing.sc_kpi_bot_24h"), count: summary?.botInteractions24h ?? 0 },
    { label: t("billing.sc_kpi_open_tickets"), count: summary?.openSubscriberTickets ?? 0, variant: "muted" as const },
  ];
}

function getSafeErrorMessage(err: unknown, fallback: string): string {
  return (err as Error)?.message || fallback;
}

export function SubscriberSelfCarePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const { projects } = useProjects();
  const canManage = canAccess("selfcare.manage");

  const [activeTab, setActiveTab] = React.useState<"sessions" | "logs">("sessions");
  const [compactView, setCompactView] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [projectFilter, setProjectFilter] = React.useState("ALL");
  const [dateRange, setDateRange] = React.useState("ALL");
  const [sessionStatusFilter, setSessionStatusFilter] = React.useState("ALL");
  const [logStatusFilter, setLogStatusFilter] = React.useState("ALL");
  const [logCommandFilter, setLogCommandFilter] = React.useState("ALL");
  const [logChannelFilter, setLogChannelFilter] = React.useState("ALL");
  const [sessionsPage, setSessionsPage] = React.useState(0);
  const [logsPage, setLogsPage] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(25);

  const [magicModalOpen, setMagicModalOpen] = React.useState(false);
  const [simModalOpen, setSimModalOpen] = React.useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = React.useState(false);
  const [purgeModalOpen, setPurgeModalOpen] = React.useState(false);
  const [exportingCsv, setExportingCsv] = React.useState(false);
  const [revokeTarget, setRevokeTarget] = React.useState<PortalSessionItem | null>(null);
  const [inspectLog, setInspectLog] = React.useState<WaBotLogItem | null>(null);

  React.useEffect(() => { setSessionsPage(0); }, [projectFilter, dateRange, sessionStatusFilter, search, pageSize]);
  React.useEffect(() => { setLogsPage(0); }, [projectFilter, dateRange, logStatusFilter, logCommandFilter, logChannelFilter, search, pageSize]);

  const summaryQuery = useQuery({
    queryKey: ["self-care-summary"],
    queryFn: () => apiClient<SelfCareSummaryItem>("/api/v1/bss/self-care/summary"),
  });
  const configQuery = useQuery({
    queryKey: ["self-care-config"],
    queryFn: () => apiClient<SelfCareConfigItem>("/api/v1/bss/self-care/config"),
  });
  const customersQuery = useQuery({
    queryKey: ["self-care-customers"],
    queryFn: () => apiClient<SelfCareCustomerOption[]>("/api/v1/bss/self-care/customers"),
  });
  const sessionsQuery = useQuery({
    queryKey: ["self-care-sessions", sessionsPage, pageSize, projectFilter, sessionStatusFilter, dateRange, search],
    queryFn: () => apiClient<PageEnvelope<PortalSessionItem>>(
      `/api/v1/bss/self-care/sessions?${buildQueryParams({
        page: String(sessionsPage), size: String(pageSize), projectId: projectFilter,
        status: sessionStatusFilter, dateRange, search: search.trim(),
      })}`
    ),
  });
  const logsQuery = useQuery({
    queryKey: ["self-care-bot-logs", logsPage, pageSize, projectFilter, logStatusFilter, logCommandFilter, logChannelFilter, dateRange, search],
    queryFn: () => apiClient<PageEnvelope<WaBotLogItem>>(
      `/api/v1/bss/self-care/bot-logs?${buildQueryParams({
        page: String(logsPage), size: String(pageSize), projectId: projectFilter,
        status: logStatusFilter, command: logCommandFilter, channel: logChannelFilter,
        dateRange, search: search.trim(),
      })}`
    ),
  });

  const invalidateSessions = () => {
    void queryClient.invalidateQueries({ queryKey: ["self-care-sessions"] });
    void queryClient.invalidateQueries({ queryKey: ["self-care-summary"] });
  };

  const revokeMutation = useMutation({
    mutationFn: (sessionId: string) => apiClient(`/api/v1/bss/self-care/sessions/${sessionId}`, { method: "DELETE" }),
    onSuccess: () => {
      setRevokeTarget(null);
      invalidateSessions();
      toast.success(t("billing.sc_revoked_toast"));
    },
    onError: (err: unknown) => toast.error(getSafeErrorMessage(err, t("common.error_occurred"))),
  });

  const purgeMutation = useMutation({
    mutationFn: () => apiClient<{ purgedCount: number }>("/api/v1/bss/self-care/sessions/purge-inactive", { method: "POST" }),
    onSuccess: (res) => {
      setPurgeModalOpen(false);
      invalidateSessions();
      toast.success(t("billing.sc_purge_inactive_success", { count: res.purgedCount ?? 0 }));
    },
    onError: (err: unknown) => toast.error(getSafeErrorMessage(err, t("common.error_occurred"))),
  });

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      const qs = buildQueryParams({
        projectId: projectFilter, status: logStatusFilter, command: logCommandFilter,
        channel: logChannelFilter, dateRange, search: search.trim(),
      });
      const csvText = await apiClient<string>(`/api/v1/bss/self-care/bot-logs/export?${qs}`);
      downloadCsvBlob(csvText, "wa-bot-logs");
      toast.success(t("billing.sc_export_csv_success"));
    } catch (err: unknown) {
      toast.error(getSafeErrorMessage(err, t("common.error_occurred")));
    } finally {
      setExportingCsv(false);
    }
  };

  const hasFeature = Boolean(summaryQuery.data?.hasSelfCareFeature);
  const showLockedBanner = !summaryQuery.isLoading && Boolean(summaryQuery.data) && !hasFeature;
  const portalPath = resolvePortalPath(summaryQuery.data?.organizationSlug, configQuery.data?.organizationSlug);

  const sessionColumns = React.useMemo(
    () => buildSelfCareSessionColumns(t, canManage, setRevokeTarget),
    [t, canManage]
  );
  const logColumns = React.useMemo(
    () => buildSelfCareLogColumns(t, setInspectLog, (pid) => {
      void navigate({ to: "/project/$projectId/issues/tickets", params: { projectId: pid } });
    }),
    [t, navigate]
  );

  const hasActiveFilters = computeSelfCareActiveFilters({
    search, projectFilter, dateRange, activeTab,
    sessionStatusFilter, logStatusFilter, logCommandFilter, logChannelFilter,
  });

  const handleResetFilters = () => {
    setSearch("");
    setProjectFilter("ALL");
    setDateRange("ALL");
    setSessionStatusFilter("ALL");
    setLogStatusFilter("ALL");
    setLogCommandFilter("ALL");
    setLogChannelFilter("ALL");
  };

  const handleRefresh = () => {
    void summaryQuery.refetch();
    void configQuery.refetch();
    void sessionsQuery.refetch();
    void logsQuery.refetch();
  };

  const isRefreshing = [summaryQuery.isFetching, sessionsQuery.isFetching, logsQuery.isFetching].some(Boolean);
  const safeCustomers = Array.isArray(customersQuery.data) ? customersQuery.data : [];

  return (
    <EnterpriseCommandCenterShell
      title={t("billing.sc_page_title")}
      description={t("billing.sc_page_subtitle")}
      icon={<MessageSquare className="size-4 text-primary" />}
      compactView={compactView}
      metaChips={buildSelfCareMetaChips(t, summaryQuery.data)}
      actions={
        <SelfCareHeaderActions
          t={t}
          portalPath={portalPath}
          canManage={canManage}
          hasFeature={hasFeature}
          onOpenSim={() => setSimModalOpen(true)}
          onOpenSettings={() => setSettingsModalOpen(true)}
          onOpenMagic={() => setMagicModalOpen(true)}
        />
      }
      kpiGrid={
        <div className="space-y-3">
          {showLockedBanner && (
            <SelfCareEntitlementBanner t={t} onOpenMarketplace={() => void navigate({ to: "/billing/marketplace" })} />
          )}
          <SelfCareKpiRow summary={summaryQuery.data} t={t} />
        </div>
      }
      toolbar={
        <EnterpriseToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder={t("billing.sc_search_ph")}
          searchWidthClassName="w-full sm:w-[210px]"
          clearSearchLabel={t("common.clear_search")}
          hasActiveFilters={hasActiveFilters}
          onResetFilters={handleResetFilters}
          resetLabel={t("common.reset")}
          compactView={compactView}
          onToggleCompactView={() => setCompactView((v) => !v)}
          compactViewLabel={compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")}
          onRefresh={handleRefresh}
          isRefreshing={isRefreshing}
          refreshLabel={t("common.refresh")}
          filters={
            <SelfCareToolbarFilters
              t={t} activeTab={activeTab} onChangeTab={setActiveTab}
              projects={projects} projectFilter={projectFilter} onChangeProject={setProjectFilter}
              sessionStatusFilter={sessionStatusFilter} onChangeSessionStatus={setSessionStatusFilter}
              logStatusFilter={logStatusFilter} onChangeLogStatus={setLogStatusFilter}
              logCommandFilter={logCommandFilter} onChangeLogCommand={setLogCommandFilter}
              logChannelFilter={logChannelFilter} onChangeLogChannel={setLogChannelFilter}
              dateRange={dateRange} onChangeDateRange={setDateRange}
            />
          }
          primaryAction={
            <SelfCareToolbarActions
              t={t} activeTab={activeTab}
              canManage={canManage} hasFeature={hasFeature} exportingCsv={exportingCsv}
              onPurge={() => setPurgeModalOpen(true)}
              onExportCsv={() => void handleExportCsv()}
            />
          }
        />
      }
      footer={
        activeTab === "sessions" ? (
          <DataTableServerPagination
            pageIndex={sessionsPage}
            pageCount={sessionsQuery.data?.totalPages ?? 1}
            totalRows={sessionsQuery.data?.totalElements ?? 0}
            pageSize={pageSize}
            isLoading={sessionsQuery.isFetching}
            onPageChange={setSessionsPage}
            onPageSizeChange={setPageSize}
          />
        ) : (
          <DataTableServerPagination
            pageIndex={logsPage}
            pageCount={logsQuery.data?.totalPages ?? 1}
            totalRows={logsQuery.data?.totalElements ?? 0}
            pageSize={pageSize}
            isLoading={logsQuery.isFetching}
            onPageChange={setLogsPage}
            onPageSizeChange={setPageSize}
          />
        )
      }
    >
      {activeTab === "sessions" ? (
        <DataTable
          columns={sessionColumns}
          data={extractPageRows(sessionsQuery.data)}
          isLoading={sessionsQuery.isLoading}
          density="compact"
          showPagination={false}
          pageSize={pageSize}
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
          emptyState={{
            icon: <KeyRound className="size-6 mx-auto text-muted-foreground/60 mb-2" />,
            title: t("billing.sc_empty_sessions_title"),
            description: t("billing.sc_empty_sessions_desc"),
          }}
        />
      ) : (
        <DataTable
          columns={logColumns}
          data={extractPageRows(logsQuery.data)}
          isLoading={logsQuery.isLoading}
          density="compact"
          showPagination={false}
          pageSize={pageSize}
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
          emptyState={{
            icon: <Bot className="size-6 mx-auto text-muted-foreground/60 mb-2" />,
            title: t("billing.sc_empty_logs_title"),
            description: t("billing.sc_empty_logs_desc"),
          }}
        />
      )}

      <IssueMagicLinkModal open={magicModalOpen} onOpenChange={setMagicModalOpen} customers={safeCustomers} defaultTtlHours={configQuery.data?.magicLinkTtlHours || 168} />
      <WaBotSimulatorModal open={simModalOpen} onOpenChange={setSimModalOpen} customers={safeCustomers} botCommands={configQuery.data?.waBotCommands} />
      <SelfCareSettingsModal open={settingsModalOpen} onOpenChange={setSettingsModalOpen} config={configQuery.data} canManage={canManage && hasFeature} />
      <RevokeSessionConfirmModal session={revokeTarget} onClose={() => setRevokeTarget(null)} onConfirm={() => revokeTarget && revokeMutation.mutate(revokeTarget.id)} busy={revokeMutation.isPending} />
      <BotLogDetailModal logItem={inspectLog} onClose={() => setInspectLog(null)} />
      <PurgeInactiveSessionsModal open={purgeModalOpen} onOpenChange={setPurgeModalOpen} busy={purgeMutation.isPending} onConfirm={() => purgeMutation.mutate()} />
    </EnterpriseCommandCenterShell>
  );
}
