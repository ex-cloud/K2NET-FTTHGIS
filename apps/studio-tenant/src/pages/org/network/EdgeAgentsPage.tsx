import * as React from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ActionTooltip,
  Badge,
  Button,
  Card,
  DataTable,
  DataTableColumnHeader,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  RichKpiCard,
  type ColumnDef,
} from "@k2net/ui";
import {
  Activity,
  Cpu,
  KeyRound,
  Lock,
  Network,
  Play,
  Plus,
  ShieldOff,
  Terminal,
  Trash2,
} from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { useProjects } from "../../../hooks/useProjects";
import {
  EdgeConfirmActionDialog,
  EdgeDeployBundleModal,
  EdgeJobsModal,
  EnrollEdgeAgentModal,
} from "./EdgeAgentModals";
import {
  formatEdgeTimestamp,
  getEdgeStatusBadgeClass,
  type DeployBundle,
  type EdgeAgentRecord,
  type EdgeAgentSummary,
  type EnrollAgentPayload,
  type EnrollAgentResponse,
} from "./edge-agent-types";

interface ProjectItem {
  id: string;
  name: string;
}

const STATUS_OPTIONS = ["ALL", "ONLINE", "PENDING_ENROLLMENT", "OFFLINE", "REVOKED"] as const;

function buildEdgeColumns({
  t,
  canManage,
  onOpenBundle,
  onOpenJobs,
  onConfirmAction,
}: {
  t: (k: string) => string;
  canManage: boolean;
  onOpenBundle: (agent: EdgeAgentRecord) => void;
  onOpenJobs: (agent: EdgeAgentRecord) => void;
  onConfirmAction: (action: "rotate" | "revoke" | "delete", agent: EdgeAgentRecord) => void;
}): ColumnDef<EdgeAgentRecord>[] {
  return [
    {
      accessorKey: "name",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("gis.edge_col_agent")} />,
      cell: ({ row }) => (
        <div className="space-y-0.5 max-w-[230px]">
          <div className="text-xs font-medium text-foreground truncate">{row.original.name}</div>
          <div className="text-[11px] font-mono text-muted-foreground flex items-center gap-1.5">
            <span>{row.original.agentCode}</span>
            {row.original.projectName && <span>· {row.original.projectName}</span>}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "effectiveStatus",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("gis.edge_col_status")} />,
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <Badge
            variant="outline"
            className={`text-[10px] font-mono ${getEdgeStatusBadgeClass(row.original.effectiveStatus)}`}
          >
            {row.original.effectiveStatus}
          </Badge>
          <div className="text-[10px] font-mono text-muted-foreground">{row.original.deploymentMode}</div>
        </div>
      ),
    },
    {
      accessorKey: "wireguardIp",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("gis.edge_col_tunnel")} />,
      cell: ({ row }) => (
        <div className="space-y-0.5 font-mono text-[11px]">
          <div className="text-foreground">{row.original.wireguardIp}/32</div>
          <div className="text-muted-foreground">
            {row.original.localIp ? `LAN ${row.original.localIp}` : row.original.tokenPrefix}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "lastHeartbeatAt",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("gis.edge_col_telemetry")} />,
      cell: ({ row }) => (
        <div className="space-y-0.5 font-mono text-[11px] text-muted-foreground">
          <div>
            {row.original.hostOs
              ? `${row.original.hostOs}/${row.original.hostArch || "?"} · v${row.original.agentVersion || "1.0"}`
              : t("gis.edge_awaiting_heartbeat")}
          </div>
          <div>
            {row.original.tunnelLatencyMs !== null
              ? `${row.original.tunnelLatencyMs} ms · ${formatEdgeTimestamp(row.original.lastHeartbeatAt)}`
              : formatEdgeTimestamp(row.original.lastHeartbeatAt)}
          </div>
        </div>
      ),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">{t("common.actions")}</span>,
      cell: ({ row }) => {
        const agent = row.original;
        return (
          <div className="flex items-center justify-end gap-1">
            <ActionTooltip label={t("gis.edge_action_jobs")}>
              <Button size="xs" variant="outline" onClick={() => onOpenJobs(agent)}>
                <Play className="size-3" />
              </Button>
            </ActionTooltip>
            {canManage && (
              <>
                <ActionTooltip label={t("gis.edge_action_bundle")}>
                  <Button size="xs" variant="outline" onClick={() => onOpenBundle(agent)}>
                    <Terminal className="size-3" />
                  </Button>
                </ActionTooltip>
                <ActionTooltip label={t("gis.edge_action_rotate")}>
                  <Button size="xs" variant="outline" onClick={() => onConfirmAction("rotate", agent)}>
                    <KeyRound className="size-3" />
                  </Button>
                </ActionTooltip>
                {agent.effectiveStatus !== "REVOKED" && (
                  <ActionTooltip label={t("gis.edge_action_revoke")}>
                    <Button size="xs" variant="outline" onClick={() => onConfirmAction("revoke", agent)}>
                      <ShieldOff className="size-3" />
                    </Button>
                  </ActionTooltip>
                )}
                <ActionTooltip label={t("gis.edge_action_delete")}>
                  <Button size="xs" variant="ghost" onClick={() => onConfirmAction("delete", agent)}>
                    <Trash2 className="size-3 text-destructive" />
                  </Button>
                </ActionTooltip>
              </>
            )}
          </div>
        );
      },
    },
  ];
}

function EdgeKpiCards({
  summary,
  fallbackTotal,
}: {
  summary?: EdgeAgentSummary;
  fallbackTotal: number;
}) {
  const { t } = useTranslation();
  const latencySub =
    summary?.avgTunnelLatencyMs !== null && summary?.avgTunnelLatencyMs !== undefined
      ? `${t("gis.edge_avg_latency")}: ${summary.avgTunnelLatencyMs} ms`
      : summary?.wireguardServerEndpoint || "edge.kdua.net:51821";

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("gis.edge_kpi_total")}
        value={String(summary?.totalAgents ?? fallbackTotal)}
        icon={<Cpu className="size-4" />}
        description={`${summary?.pendingAgents ?? 0} ${t("gis.edge_pending_label")}`}
      />
      <RichKpiCard
        title={t("gis.edge_kpi_online")}
        value={String(summary?.onlineAgents ?? 0)}
        icon={<Activity className="size-4" />}
        description={`${summary?.offlineAgents ?? 0} ${t("gis.edge_offline_label")}`}
      />
      <RichKpiCard
        title={t("gis.edge_kpi_jobs_24h")}
        value={String(summary?.completedJobs24h ?? 0)}
        icon={<Play className="size-4" />}
        description={t("gis.edge_kpi_jobs_sub")}
      />
      <RichKpiCard
        title={t("gis.edge_kpi_subnet")}
        value={summary?.wireguardSubnet || "10.201.0.0/16"}
        icon={<Network className="size-4" />}
        description={latencySub}
      />
    </EnterpriseKpiGrid>
  );
}

function EdgeEntitlementBanner() {
  const { t } = useTranslation();
  return (
    <Card className="p-4 border-border bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-start gap-2.5">
        <Lock className="size-4 text-primary mt-0.5 shrink-0" />
        <div className="space-y-0.5">
          <div className="text-xs font-medium text-foreground">{t("gis.edge_locked_title")}</div>
          <p className="text-[11px] text-muted-foreground">{t("gis.edge_locked_desc")}</p>
        </div>
      </div>
      <Button asChild size="sm" variant="default" className="shrink-0">
        <Link to="/billing/marketplace">{t("packages.feature_guard.btn_view_marketplace")}</Link>
      </Button>
    </Card>
  );
}

function filterEdgeAgents(agents: EdgeAgentRecord[], search: string, statusFilter: string): EdgeAgentRecord[] {
  const q = search.trim().toLowerCase();
  return agents.filter((a) => {
    if (statusFilter !== "ALL" && a.effectiveStatus !== statusFilter) return false;
    if (!q) return true;
    return [a.name, a.agentCode, a.wireguardIp, a.projectName || ""].some((v) =>
      v.toLowerCase().includes(q)
    );
  });
}

export function EdgeAgentsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canManage = canAccess(["edge.agent.manage", "network.manage"]);

  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("ALL");
  const [projectFilter, setProjectFilter] = React.useState<string>("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const [enrollOpen, setEnrollOpen] = React.useState(false);
  const [bundleModalOpen, setBundleModalOpen] = React.useState(false);
  const [activeBundle, setActiveBundle] = React.useState<DeployBundle | null>(null);
  const [oneTimeToken, setOneTimeToken] = React.useState<string | null>(null);

  const [jobsAgent, setJobsAgent] = React.useState<EdgeAgentRecord | null>(null);
  const [confirmState, setConfirmState] = React.useState<{
    action: "rotate" | "revoke" | "delete" | null;
    agent: EdgeAgentRecord | null;
  }>({ action: null, agent: null });

  const { data: summary } = useQuery<EdgeAgentSummary>({
    queryKey: ["edge-agent-summary"],
    queryFn: () => apiClient<EdgeAgentSummary>("/api/v1/network/edge-agents/summary"),
    refetchInterval: 30000,
  });

  const { data: agents = [], isLoading, refetch, isFetching } = useQuery<EdgeAgentRecord[]>({
    queryKey: ["edge-agents", projectFilter],
    queryFn: () => {
      const qs = projectFilter !== "ALL" ? `?projectId=${encodeURIComponent(projectFilter)}` : "";
      return apiClient<EdgeAgentRecord[]>(`/api/v1/network/edge-agents${qs}`);
    },
    refetchInterval: 30000,
  });

  const { projects: orgProjects } = useProjects();
  const projects: ProjectItem[] = React.useMemo(
    () => orgProjects.map((p) => ({ id: p.id, name: p.name, code: p.code })),
    [orgProjects]
  );

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["edge-agents"] });
    queryClient.invalidateQueries({ queryKey: ["edge-agent-summary"] });
  };

  const enrollMutation = useMutation({
    mutationFn: (payload: EnrollAgentPayload) =>
      apiClient<EnrollAgentResponse>("/api/v1/network/edge-agents", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (resp) => {
      toast.success(t("gis.edge_toast_enrolled"));
      setEnrollOpen(false);
      setActiveBundle(resp.deployBundle);
      setOneTimeToken(resp.oneTimeToken);
      setBundleModalOpen(true);
      invalidateAll();
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : t("gis.edge_toast_error"));
    },
  });

  const bundleMutation = useMutation({
    mutationFn: (agentId: string) =>
      apiClient<DeployBundle>(`/api/v1/network/edge-agents/${agentId}/deploy-bundle`),
    onSuccess: (bundle) => {
      setActiveBundle(bundle);
      setOneTimeToken(null);
      setBundleModalOpen(true);
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : t("gis.edge_toast_error"));
    },
  });

  const actionMutation = useMutation({
    mutationFn: async ({ action, agentId }: { action: "rotate" | "revoke" | "delete"; agentId: string }) => {
      if (action === "rotate") {
        return apiClient<EnrollAgentResponse>(`/api/v1/network/edge-agents/${agentId}/rotate-token`, {
          method: "POST",
        });
      }
      if (action === "revoke") {
        return apiClient<EdgeAgentRecord>(`/api/v1/network/edge-agents/${agentId}/revoke`, {
          method: "POST",
        });
      }
      await apiClient(`/api/v1/network/edge-agents/${agentId}`, { method: "DELETE" });
      return null;
    },
    onSuccess: (result, vars) => {
      setConfirmState({ action: null, agent: null });
      invalidateAll();
      if (vars.action === "rotate" && result && "oneTimeToken" in result) {
        toast.success(t("gis.edge_toast_rotated"));
        setActiveBundle(result.deployBundle);
        setOneTimeToken(result.oneTimeToken);
        setBundleModalOpen(true);
      } else if (vars.action === "revoke") {
        toast.success(t("gis.edge_toast_revoked"));
      } else {
        toast.success(t("gis.edge_toast_deleted"));
      }
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : t("gis.edge_toast_error"));
    },
  });

  const filteredAgents = React.useMemo(
    () => filterEdgeAgents(agents, search, statusFilter),
    [agents, search, statusFilter]
  );

  const columns = React.useMemo(
    () =>
      buildEdgeColumns({
        t: (k) => t(k as never),
        canManage,
        onOpenBundle: (a) => bundleMutation.mutate(a.id),
        onOpenJobs: (a) => setJobsAgent(a),
        onConfirmAction: (action, agent) => setConfirmState({ action, agent }),
      }),
    [bundleMutation, canManage, t]
  );

  const featureUnlocked = summary ? summary.hasEdgeAgentFeature : true;

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Cpu className="size-5" />}
        title={t("gis.edge_page_title")}
        description={t("gis.edge_page_desc")}
        compactView={compactView}
        metaChips={[
          { label: t("gis.edge_kpi_total"), count: summary?.totalAgents ?? agents.length },
          { label: t("gis.edge_kpi_online"), count: summary?.onlineAgents ?? 0 },
          { label: t("gis.edge_kpi_jobs_24h"), count: summary?.completedJobs24h ?? 0, variant: "muted" },
        ]}
        kpiGrid={<EdgeKpiCards summary={summary} fallbackTotal={agents.length} />}
        toolbar={
          <EnterpriseToolbar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder={t("gis.edge_search_ph")}
            clearSearchLabel={t("common.clear_search")}
            hasActiveFilters={Boolean(search.trim()) || statusFilter !== "ALL" || projectFilter !== "ALL"}
            onResetFilters={() => {
              setSearch("");
              setStatusFilter("ALL");
              setProjectFilter("ALL");
            }}
            resetLabel={t("common.reset")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
            compactViewLabel={compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")}
            onRefresh={() => refetch()}
            isRefreshing={isFetching}
            refreshLabel={t("common.refresh")}
            filters={
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={projectFilter}
                  onChange={(e) => setProjectFilter(e.target.value)}
                  className="h-7 rounded-md border border-border bg-card px-2.5 text-xs text-foreground font-medium"
                >
                  <option value="ALL">{t("billing.sc_filter_all_projects")}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="h-7 rounded-md border border-border bg-card px-2.5 text-xs text-foreground font-medium"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt === "ALL" ? t("gis.edge_filter_all_status") : opt}
                    </option>
                  ))}
                </select>
              </div>
            }
            primaryAction={
              canManage && featureUnlocked ? (
                <Button size="sm" onClick={() => setEnrollOpen(true)} className="gap-1.5">
                  <Plus className="size-3.5" />
                  {t("gis.edge_btn_enroll")}
                </Button>
              ) : undefined
            }
          />
        }
      >
        {!featureUnlocked && <EdgeEntitlementBanner />}

        <DataTable
          columns={columns}
          data={filteredAgents}
          isLoading={isLoading}
          density="compact"
          showPagination={filteredAgents.length > 15}
          pageSize={15}
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
          emptyState={{
            icon: <Cpu className="size-6 mx-auto text-muted-foreground/60 mb-2" />,
            title: t("gis.edge_empty_title"),
            description: t("gis.edge_empty_desc"),
          }}
        />
      </EnterpriseCommandCenterShell>

      <EnrollEdgeAgentModal
        open={enrollOpen}
        onOpenChange={setEnrollOpen}
        projects={projects}
        submitting={enrollMutation.isPending}
        onSubmit={async (payload) => {
          await enrollMutation.mutateAsync(payload);
        }}
      />

      <EdgeDeployBundleModal
        open={bundleModalOpen}
        onOpenChange={setBundleModalOpen}
        bundle={activeBundle}
        oneTimeToken={oneTimeToken}
      />

      <EdgeJobsModal
        open={Boolean(jobsAgent)}
        onOpenChange={(v) => {
          if (!v) setJobsAgent(null);
        }}
        agent={jobsAgent}
        canManage={canManage}
      />

      <EdgeConfirmActionDialog
        open={Boolean(confirmState.action && confirmState.agent)}
        onOpenChange={(v) => {
          if (!v) setConfirmState({ action: null, agent: null });
        }}
        actionType={confirmState.action}
        agent={confirmState.agent}
        pending={actionMutation.isPending}
        onConfirm={async () => {
          if (!confirmState.action || !confirmState.agent) return;
          await actionMutation.mutateAsync({
            action: confirmState.action,
            agentId: confirmState.agent.id,
          });
        }}
      />
    </>
  );
}
