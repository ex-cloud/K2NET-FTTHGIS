import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  ActionTooltip,
  Badge,
  Button,
  DataTable,
  DataTableColumnHeader,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  RichKpiCard,
  type ColumnDef,
} from "@k2net/ui";
import {
  Ban,
  Bot,
  ExternalLink,
  Eye,
  KeyRound,
  Lock,
  MessageSquare,
  ShieldCheck,
  SlidersHorizontal,
  Ticket,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { extractTenantSlug } from "../../../lib/keycloak-config";
import { usePermissions } from "../../../hooks/use-permissions";
import { IssueMagicLinkModal, WaBotSimulatorModal } from "./SelfCareModals";
import {
  BotLogDetailModal,
  RevokeSessionConfirmModal,
  SelfCareSettingsModal,
} from "./SelfCareSettingsModals";
import type {
  PageEnvelope,
  PortalSessionItem,
  SelfCareConfigItem,
  SelfCareCustomerOption,
  SelfCareSummaryItem,
  WaBotLogItem,
} from "./self-care-types";

type TFunc = ReturnType<typeof useTranslation>["t"];

function getSessionStatusVariant(status: string): "secondary" | "destructive" | "outline" {
  if (status === "ACTIVE") return "secondary";
  if (status === "REVOKED") return "destructive";
  return "outline";
}

function getBotStatusVariant(status: string): "secondary" | "destructive" | "outline" {
  if (status === "REPLIED") return "secondary";
  if (status === "FAILED" || status === "BLOCKED") return "destructive";
  return "outline";
}

function buildSessionColumns(
  t: TFunc,
  canManage: boolean,
  onRevoke: (item: PortalSessionItem) => void
): ColumnDef<PortalSessionItem>[] {
  return [
    {
      accessorKey: "customerName",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("billing.sc_col_subscriber")} />,
      cell: ({ row }) => (
        <div className="min-w-0">
          <div className="text-xs font-medium text-foreground truncate">{row.original.customerName}</div>
          <div className="text-[11px] font-mono text-muted-foreground">
            {row.original.customerCode} · {row.original.maskedPhone || "-"}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("common.status")} />,
      cell: ({ row }) => (
        <div className="flex flex-col gap-1 items-start">
          <Badge variant={getSessionStatusVariant(row.original.status)} className="text-[10px] font-mono">
            {row.original.status}
          </Badge>
          <span className="text-[10px] font-mono text-muted-foreground">{row.original.authMethod}</span>
        </div>
      ),
    },
    {
      accessorKey: "tokenPrefix",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("billing.sc_col_token")} />,
      cell: ({ row }) => (
        <div className="font-mono text-[11px]">
          <div className="text-foreground">{row.original.tokenPrefix}</div>
          <div className="text-muted-foreground text-[10px]">{row.original.issuedBy || "-"}</div>
        </div>
      ),
    },
    {
      accessorKey: "expiresAt",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("billing.sc_col_expiry")} />,
      cell: ({ row }) => (
        <div className="font-mono text-[11px]">
          <div className="text-foreground">{new Date(row.original.expiresAt).toLocaleString()}</div>
          <div className="text-muted-foreground text-[10px]">
            {row.original.lastSeenAt
              ? t("billing.sc_last_seen", { date: new Date(row.original.lastSeenAt).toLocaleString() })
              : t("billing.sc_never_used")}
          </div>
        </div>
      ),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">{t("common.actions")}</span>,
      cell: ({ row }) =>
        canManage && row.original.status === "ACTIVE" ? (
          <div className="flex justify-end">
            <ActionTooltip label={t("billing.sc_revoke_btn")}>
              <Button
                size="icon-xs"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                onClick={() => onRevoke(row.original)}
              >
                <Ban className="size-3" />
              </Button>
            </ActionTooltip>
          </div>
        ) : null,
    },
  ];
}

function buildLogColumns(t: TFunc, onInspect: (item: WaBotLogItem) => void): ColumnDef<WaBotLogItem>[] {
  return [
    {
      accessorKey: "createdAt",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("billing.sc_log_col_time")} />,
      cell: ({ row }) => (
        <div className="font-mono text-[11px]">
          <div className="text-foreground">{new Date(row.original.createdAt).toLocaleString()}</div>
          <div className="text-muted-foreground text-[10px]">{row.original.channel} · {row.original.processingMs}ms</div>
        </div>
      ),
    },
    {
      accessorKey: "senderPhoneMasked",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("billing.sc_col_subscriber")} />,
      cell: ({ row }) => (
        <div>
          <div className="text-xs font-medium text-foreground">{row.original.customerName || t("billing.sc_unmatched_caller")}</div>
          <div className="text-[11px] font-mono text-muted-foreground">
            {row.original.customerCode ? `${row.original.customerCode} · ` : ""}
            {row.original.senderPhoneMasked}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "commandKey",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("billing.sc_log_col_command")} />,
      cell: ({ row }) => (
        <div className="space-y-0.5 max-w-xs">
          <Badge variant="outline" className="text-[10px] font-mono">
            {row.original.commandKey}
          </Badge>
          <div className="text-[11px] text-muted-foreground truncate">{row.original.inboundPreview}</div>
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("common.status")} />,
      cell: ({ row }) => (
        <Badge variant={getBotStatusVariant(row.original.status)} className="text-[10px] font-mono">
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">{t("common.actions")}</span>,
      cell: ({ row }) => (
        <div className="flex justify-end">
          <ActionTooltip label={t("billing.sc_log_inspect_btn")}>
            <Button size="icon-xs" variant="ghost" onClick={() => onInspect(row.original)}>
              <Eye className="size-3" />
            </Button>
          </ActionTooltip>
        </div>
      ),
    },
  ];
}

function SelfCareEntitlementBanner({ t, onOpenMarketplace }: { t: TFunc; onOpenMarketplace: () => void }) {
  return (
    <div className="rounded-lg border border-border bg-muted/30 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div className="flex items-start gap-2.5">
        <Lock className="size-4 text-muted-foreground mt-0.5 shrink-0" />
        <div className="space-y-0.5">
          <div className="text-xs font-semibold text-foreground">{t("billing.sc_locked_title")}</div>
          <p className="text-xs text-muted-foreground">{t("billing.sc_locked_desc")}</p>
        </div>
      </div>
      <Button size="sm" variant="outline" onClick={onOpenMarketplace} className="shrink-0">
        {t("billing.sc_locked_cta")}
      </Button>
    </div>
  );
}

function SelfCareKpiRow({ summary, t }: { summary: SelfCareSummaryItem | undefined; t: TFunc }) {
  const readyLabel =
    summary?.waCloudConfigured && summary?.onlinePaymentConfigured
      ? t("billing.sc_kpi_ready_full")
      : summary?.waCloudConfigured || summary?.onlinePaymentConfigured
        ? t("billing.sc_kpi_ready_partial")
        : t("billing.sc_kpi_ready_sandbox");

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("billing.sc_kpi_active_sessions")}
        value={String(summary?.activeSessionsCount ?? 0)}
        description={t("billing.sc_kpi_customers_phone", { count: summary?.totalCustomersWithPhone ?? 0 })}
        icon={<Users className="size-4 text-muted-foreground" />}
      />
      <RichKpiCard
        title={t("billing.sc_kpi_bot_24h")}
        value={String(summary?.botInteractions24h ?? 0)}
        description={t("billing.sc_kpi_bot_7d", { count: summary?.botInteractions7d ?? 0 })}
        icon={<Bot className="size-4 text-muted-foreground" />}
      />
      <RichKpiCard
        title={t("billing.sc_kpi_open_tickets")}
        value={String(summary?.openSubscriberTickets ?? 0)}
        description={t("billing.sc_kpi_open_tickets_desc")}
        icon={<Ticket className="size-4 text-muted-foreground" />}
      />
      <RichKpiCard
        title={t("billing.sc_kpi_readiness")}
        value={readyLabel}
        description={
          summary?.portalEnabled && summary?.waBotEnabled
            ? t("billing.sc_kpi_both_enabled")
            : t("billing.sc_kpi_check_settings")
        }
        icon={<ShieldCheck className="size-4 text-muted-foreground" />}
      />
    </EnterpriseKpiGrid>
  );
}

function SelfCareActionButtons({
  t,
  portalPath,
  canManage,
  hasFeature,
  onOpenSim,
  onOpenSettings,
  onOpenMagic,
}: {
  t: TFunc;
  portalPath: string;
  canManage: boolean;
  hasFeature: boolean;
  onOpenSim: () => void;
  onOpenSettings: () => void;
  onOpenMagic: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button
        size="sm"
        variant="outline"
        disabled={!portalPath}
        onClick={() => portalPath && window.open(portalPath, "_blank", "noopener,noreferrer")}
        className="gap-1.5"
      >
        <ExternalLink className="size-3.5" />
        {t("billing.sc_open_portal_btn")}
      </Button>
      {canManage && hasFeature && (
        <Button size="sm" variant="outline" onClick={onOpenSim} className="gap-1.5">
          <Bot className="size-3.5" />
          {t("billing.sc_sim_btn")}
        </Button>
      )}
      <Button size="sm" variant="outline" onClick={onOpenSettings} className="gap-1.5">
        <SlidersHorizontal className="size-3.5" />
        {t("billing.sc_settings_btn")}
      </Button>
      {canManage && hasFeature && (
        <Button size="sm" onClick={onOpenMagic} className="gap-1.5">
          <KeyRound className="size-3.5" />
          {t("billing.sc_issue_magic_btn")}
        </Button>
      )}
    </div>
  );
}

function resolvePortalPath(summarySlug?: string, configSlug?: string): string {
  const fromApi = summarySlug || configSlug;
  if (fromApi) return `/portal/${fromApi}`;
  const slug = extractTenantSlug();
  return slug && slug !== "__invalid_reserved__" ? `/portal/${slug}` : "";
}

export function SubscriberSelfCarePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canManage = canAccess("selfcare.manage");

  const [activeTab, setActiveTab] = React.useState<"sessions" | "logs">("sessions");
  const [compactView, setCompactView] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [magicModalOpen, setMagicModalOpen] = React.useState(false);
  const [simModalOpen, setSimModalOpen] = React.useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = React.useState(false);
  const [revokeTarget, setRevokeTarget] = React.useState<PortalSessionItem | null>(null);
  const [inspectLog, setInspectLog] = React.useState<WaBotLogItem | null>(null);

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
    queryKey: ["self-care-sessions"],
    queryFn: () => apiClient<PageEnvelope<PortalSessionItem>>("/api/v1/bss/self-care/sessions?page=0&size=50"),
  });
  const logsQuery = useQuery({
    queryKey: ["self-care-bot-logs"],
    queryFn: () => apiClient<PageEnvelope<WaBotLogItem>>("/api/v1/bss/self-care/bot-logs?page=0&size=50"),
  });

  const revokeMutation = useMutation({
    mutationFn: (sessionId: string) =>
      apiClient(`/api/v1/bss/self-care/sessions/${sessionId}`, { method: "DELETE" }),
    onSuccess: () => {
      setRevokeTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["self-care-sessions"] });
      void queryClient.invalidateQueries({ queryKey: ["self-care-summary"] });
      toast.success(t("billing.sc_revoked_toast"));
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const hasFeature = Boolean(summaryQuery.data?.hasSelfCareFeature);
  const showLockedBanner = !summaryQuery.isLoading && Boolean(summaryQuery.data) && !hasFeature;
  const portalPath = resolvePortalPath(
    summaryQuery.data?.organizationSlug,
    configQuery.data?.organizationSlug
  );

  const filteredSessions = React.useMemo(() => {
    const rows = Array.isArray(sessionsQuery.data?.content) ? sessionsQuery.data.content : [];
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.customerName.toLowerCase().includes(q) ||
        r.customerCode.toLowerCase().includes(q) ||
        r.tokenPrefix.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q)
    );
  }, [sessionsQuery.data, search]);

  const filteredLogs = React.useMemo(() => {
    const rows = Array.isArray(logsQuery.data?.content) ? logsQuery.data.content : [];
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.commandKey.toLowerCase().includes(q) ||
        r.senderPhoneMasked.toLowerCase().includes(q) ||
        (r.customerName || "").toLowerCase().includes(q) ||
        (r.inboundPreview || "").toLowerCase().includes(q)
    );
  }, [logsQuery.data, search]);

  const safeCustomers = React.useMemo(
    () => (Array.isArray(customersQuery.data) ? customersQuery.data : []),
    [customersQuery.data]
  );

  const sessionColumns = React.useMemo(
    () => buildSessionColumns(t, canManage, setRevokeTarget),
    [t, canManage]
  );
  const logColumns = React.useMemo(() => buildLogColumns(t, setInspectLog), [t]);

  const handleRefresh = () => {
    void summaryQuery.refetch();
    void configQuery.refetch();
    void sessionsQuery.refetch();
    void logsQuery.refetch();
  };

  return (
    <EnterpriseCommandCenterShell
      title={t("billing.sc_page_title")}
      description={t("billing.sc_page_subtitle")}
      icon={<MessageSquare className="size-4 text-primary" />}
      compactView={compactView}
      metaChips={[
        { label: t("billing.sc_kpi_active_sessions"), count: summaryQuery.data?.activeSessionsCount ?? 0 },
        { label: t("billing.sc_kpi_bot_24h"), count: summaryQuery.data?.botInteractions24h ?? 0 },
        { label: t("billing.sc_kpi_open_tickets"), count: summaryQuery.data?.openSubscriberTickets ?? 0, variant: "muted" },
      ]}
      kpiGrid={
        <div className="space-y-3">
          {showLockedBanner && (
            <SelfCareEntitlementBanner
              t={t}
              onOpenMarketplace={() => void navigate({ to: "/billing/marketplace" })}
            />
          )}
          <SelfCareKpiRow summary={summaryQuery.data} t={t} />
        </div>
      }
      toolbar={
        <EnterpriseToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder={t("billing.sc_search_ph")}
          clearSearchLabel={t("common.clear_search")}
          hasActiveFilters={Boolean(search.trim())}
          onResetFilters={() => setSearch("")}
          resetLabel={t("common.reset")}
          compactView={compactView}
          onToggleCompactView={() => setCompactView((v) => !v)}
          compactViewLabel={compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")}
          onRefresh={handleRefresh}
          isRefreshing={summaryQuery.isFetching || sessionsQuery.isFetching || logsQuery.isFetching}
          refreshLabel={t("common.refresh")}
          filters={
            <div className="flex items-center gap-1 rounded-md border border-border bg-muted/30 p-0.5">
              <Button
                size="xs"
                variant={activeTab === "sessions" ? "secondary" : "ghost"}
                onClick={() => setActiveTab("sessions")}
                className="gap-1"
              >
                <KeyRound className="size-3" />
                {t("billing.sc_tab_sessions")}
              </Button>
              <Button
                size="xs"
                variant={activeTab === "logs" ? "secondary" : "ghost"}
                onClick={() => setActiveTab("logs")}
                className="gap-1"
              >
                <Bot className="size-3" />
                {t("billing.sc_tab_bot_logs")}
              </Button>
            </div>
          }
          primaryAction={
            <SelfCareActionButtons
              t={t}
              portalPath={portalPath}
              canManage={canManage}
              hasFeature={hasFeature}
              onOpenSim={() => setSimModalOpen(true)}
              onOpenSettings={() => setSettingsModalOpen(true)}
              onOpenMagic={() => setMagicModalOpen(true)}
            />
          }
        />
      }
    >
      {activeTab === "sessions" ? (
        <DataTable
          columns={sessionColumns}
          data={filteredSessions}
          isLoading={sessionsQuery.isLoading}
          density="compact"
          emptyState={{
            icon: <KeyRound className="size-6 mx-auto text-muted-foreground/60 mb-2" />,
            title: t("billing.sc_empty_sessions_title"),
            description: t("billing.sc_empty_sessions_desc"),
          }}
        />
      ) : (
        <DataTable
          columns={logColumns}
          data={filteredLogs}
          isLoading={logsQuery.isLoading}
          density="compact"
          emptyState={{
            icon: <Bot className="size-6 mx-auto text-muted-foreground/60 mb-2" />,
            title: t("billing.sc_empty_logs_title"),
            description: t("billing.sc_empty_logs_desc"),
          }}
        />
      )}

      <IssueMagicLinkModal
        open={magicModalOpen}
        onOpenChange={setMagicModalOpen}
        customers={safeCustomers}
        defaultTtlHours={configQuery.data?.magicLinkTtlHours || 168}
      />
      <WaBotSimulatorModal
        open={simModalOpen}
        onOpenChange={setSimModalOpen}
        customers={safeCustomers}
        botCommands={configQuery.data?.waBotCommands}
      />
      <SelfCareSettingsModal
        open={settingsModalOpen}
        onOpenChange={setSettingsModalOpen}
        config={configQuery.data}
        canManage={canManage && hasFeature}
      />
      <RevokeSessionConfirmModal
        session={revokeTarget}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => revokeTarget && revokeMutation.mutate(revokeTarget.id)}
        busy={revokeMutation.isPending}
      />
      <BotLogDetailModal logItem={inspectLog} onClose={() => setInspectLog(null)} />
    </EnterpriseCommandCenterShell>
  );
}
