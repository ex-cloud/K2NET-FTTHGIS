import * as React from "react";
import { useParams } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  DataTable,
  DataTableColumnHeader,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  RichKpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@k2net/ui";
import { Activity, Clock, PowerOff, Radio, Router, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { useProjects } from "../../../hooks/useProjects";
import { ManualCoaModal, type RadiusNasRecord } from "./RadiusModals";

interface RadiusSessionRecord {
  radacctId: number;
  projectId?: string;
  projectName?: string;
  nasDeviceId?: string;
  nasName?: string;
  acctSessionId: string;
  username: string;
  nasIpAddress: string;
  framedIpAddress?: string;
  callingStationId?: string;
  startTime?: string;
  stopTime?: string | null;
  sessionTimeSeconds: number;
  inputOctets: number;
  outputOctets: number;
  active: boolean;
}

interface RadiusCoaLogRecord {
  id: string;
  username: string;
  actionType: string;
  targetIp?: string;
  coaPort?: number;
  status: string;
  responseMessage?: string;
  latencyMs?: number;
  triggeredBy?: string;
  createdAt?: string;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** idx).toFixed(1)} ${units[idx]}`;
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${s}s`;
}

export function RadiusSessionsPage() {
  const { projectId: fixedProjectId } = useParams({ strict: false }) as { projectId?: string };
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canCoa = canAccess("radius.coa.execute") || canAccess("radius.manage");

  const [tab, setTab] = React.useState<"sessions" | "coa">("sessions");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [projectFilter, setProjectFilter] = React.useState(fixedProjectId || "ALL");
  const [activeOnly, setActiveOnly] = React.useState(true);
  const [compactView, setCompactView] = React.useState(false);
  const [coaModal, setCoaModal] = React.useState<{
    open: boolean;
    nasId?: string;
    username?: string;
    sessionId?: string;
    framedIp?: string;
  }>({ open: false });

  const { projects = [] } = useProjects();
  const effectiveProject = fixedProjectId || (projectFilter !== "ALL" ? projectFilter : undefined);

  const { data: sessions = [], isLoading, isFetching, refetch } = useQuery<RadiusSessionRecord[]>({
    queryKey: ["radius-sessions", effectiveProject, activeOnly],
    queryFn: () => {
      const params = new URLSearchParams();
      if (effectiveProject) params.set("projectId", effectiveProject);
      params.set("activeOnly", String(activeOnly));
      return apiClient<RadiusSessionRecord[]>(`/api/v1/radius/sessions?${params.toString()}`);
    },
    staleTime: 15 * 1000,
  });

  const { data: coaPage } = useQuery<{ content?: RadiusCoaLogRecord[] }>({
    queryKey: ["radius-coa-logs", effectiveProject],
    queryFn: () => {
      const qs = effectiveProject ? `?projectId=${encodeURIComponent(effectiveProject)}` : "";
      return apiClient<{ content?: RadiusCoaLogRecord[] }>(`/api/v1/radius/coa-logs${qs}`);
    },
    staleTime: 15 * 1000,
  });

  const { data: nasList = [] } = useQuery<RadiusNasRecord[]>({
    queryKey: ["radius-nas-list", effectiveProject || "ALL"],
    queryFn: () => {
      const qs = effectiveProject ? `?projectId=${encodeURIComponent(effectiveProject)}` : "";
      return apiClient<RadiusNasRecord[]>(`/api/v1/radius/nas${qs}`);
    },
    staleTime: 30 * 1000,
  });

  const coaLogs = React.useMemo(() => coaPage?.content || [], [coaPage]);

  const coaMutation = useMutation({
    mutationFn: (payload: { nasId: string; username: string; acctSessionId?: string; framedIp?: string; actionType: string }) =>
      apiClient<RadiusCoaLogRecord>("/api/v1/radius/coa/disconnect", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setCoaModal({ open: false });
      const msg = t("inventory.radius_sess_coa_result", { status: res.status, message: res.responseMessage || "" });
      if (res.status === "ACK") toast.success(msg);
      else toast.info(msg);
      void queryClient.invalidateQueries({ queryKey: ["radius-sessions"] });
      void queryClient.invalidateQueries({ queryKey: ["radius-coa-logs"] });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const filteredSessions = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.username.toLowerCase().includes(q) ||
        (s.framedIpAddress || "").toLowerCase().includes(q) ||
        (s.callingStationId || "").toLowerCase().includes(q)
    );
  }, [sessions, searchQuery]);

  const sessionColumns = React.useMemo<ColumnDef<RadiusSessionRecord>[]>(
    () => [
      {
        accessorKey: "username",
        header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.radius_sess_col_user")} />,
        cell: ({ row }) => (
          <div className="font-mono text-xs">
            <div className="font-medium text-foreground">{row.original.username}</div>
            <div className="text-[10px] text-muted-foreground">{row.original.acctSessionId}</div>
          </div>
        ),
      },
      {
        accessorKey: "framedIpAddress",
        header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.radius_sess_col_nas")} />,
        cell: ({ row }) => (
          <div className="font-mono text-xs">
            <div className="text-foreground">{row.original.framedIpAddress || "—"}</div>
            <div className="text-[10px] text-muted-foreground">{row.original.nasName || row.original.nasIpAddress}</div>
          </div>
        ),
      },
      {
        accessorKey: "callingStationId",
        header: () => <span>{t("inventory.radius_sess_col_caller")}</span>,
        cell: ({ row }) => <span className="font-mono text-[11px] text-muted-foreground">{row.original.callingStationId || "—"}</span>,
      },
      {
        accessorKey: "sessionTimeSeconds",
        header: () => <span>{t("inventory.radius_sess_col_usage")}</span>,
        cell: ({ row }) => (
          <div className="font-mono text-[11px]">
            <div className="text-foreground">{formatDuration(row.original.sessionTimeSeconds)}</div>
            <div className="text-[10px] text-muted-foreground">
              ↓{formatBytes(row.original.outputOctets)} / ↑{formatBytes(row.original.inputOctets)}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "active",
        header: () => <span>{t("common.status")}</span>,
        cell: ({ row }) => (
          <Badge variant={row.original.active ? "secondary" : "outline"} className="text-[10px] font-mono">
            {row.original.active ? t("inventory.radius_sess_online") : t("inventory.radius_sess_stopped")}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) =>
          canCoa && row.original.active && row.original.nasDeviceId ? (
            <div className="flex justify-end">
              <Button
                size="xs"
                variant="outline"
                className="h-6 px-2 text-[11px] gap-1 text-destructive border-destructive/40"
                onClick={() =>
                  setCoaModal({
                    open: true,
                    nasId: row.original.nasDeviceId,
                    username: row.original.username,
                    sessionId: row.original.acctSessionId,
                    framedIp: row.original.framedIpAddress,
                  })
                }
              >
                <PowerOff className="size-3" />
                {t("inventory.radius_sess_coa_btn")}
              </Button>
            </div>
          ) : null,
      },
    ],
    [canCoa, t]
  );

  const coaColumns = React.useMemo<ColumnDef<RadiusCoaLogRecord>[]>(
    () => [
      {
        accessorKey: "username",
        header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.radius_coa_col_action")} />,
        cell: ({ row }) => (
          <div className="font-mono text-xs">
            <div className="font-medium text-foreground">{row.original.username} · {row.original.actionType}</div>
            <div className="text-[10px] text-muted-foreground">
              {row.original.targetIp || "—"}{row.original.coaPort != null ? `:${row.original.coaPort}` : ""}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: () => <span>{t("common.status")}</span>,
        cell: ({ row }) => (
          <Badge variant={row.original.status === "ACK" ? "secondary" : "destructive"} className="text-[10px] font-mono">
            {row.original.status} {row.original.latencyMs != null ? `(${row.original.latencyMs}ms)` : ""}
          </Badge>
        ),
      },
      {
        accessorKey: "responseMessage",
        header: () => <span>{t("inventory.radius_coa_col_result")}</span>,
        cell: ({ row }) => <span className="text-xs text-muted-foreground">{row.original.responseMessage || "—"}</span>,
      },
      {
        accessorKey: "triggeredBy",
        header: () => <span>{t("inventory.radius_coa_col_actor")}</span>,
        cell: ({ row }) => <span className="font-mono text-[11px] text-muted-foreground">{row.original.triggeredBy || "—"}</span>,
      },
    ],
    [t]
  );

  const onlineCount = sessions.filter((s) => s.active).length;

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Activity className="size-5" />}
        title={t("inventory.radius_sess_title")}
        description={t("inventory.radius_sess_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("inventory.radius_nas_kpi_sessions"), count: onlineCount },
          { label: t("inventory.radius_sess_tab_coa"), count: coaLogs.length, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard title={t("inventory.radius_nas_kpi_sessions")} value={onlineCount} description={t("inventory.radius_nas_kpi_sessions_sub")} icon={<Radio className="size-3.5" />} />
            <RichKpiCard title={t("inventory.radius_nas_kpi_total")} value={nasList.length} description={t("inventory.radius_nas_kpi_server_sub")} icon={<Router className="size-3.5" />} />
            <RichKpiCard title={t("inventory.radius_sess_tab_coa")} value={coaLogs.length} description={t("inventory.radius_coa_col_result")} icon={<ShieldAlert className="size-3.5" />} />
            <RichKpiCard
              title={t("inventory.radius_sess_all_history")}
              value={sessions.length}
              description={t("inventory.radius_sess_col_usage")}
              icon={<Clock className="size-3.5" />}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("common.search")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
            onRefresh={() => void refetch()}
            isRefreshing={isFetching}
            filters={
              <div className="flex items-center gap-2">
                <Tabs value={tab} onValueChange={(v) => setTab(v as "sessions" | "coa")}>
                  <TabsList className="h-7">
                    <TabsTrigger value="sessions" className="text-xs h-6 px-2.5">{t("inventory.radius_sess_tab_live")}</TabsTrigger>
                    <TabsTrigger value="coa" className="text-xs h-6 px-2.5">{t("inventory.radius_sess_tab_coa")}</TabsTrigger>
                  </TabsList>
                </Tabs>
                {!fixedProjectId && (
                  <Select value={projectFilter} onValueChange={setProjectFilter}>
                    <SelectTrigger className="h-7 w-[150px] text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL" className="text-xs">{t("billing.bss_all_projects")}</SelectItem>
                      {projects.map((p) => (
                        <SelectItem key={p.id} value={p.id} className="text-xs">{p.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                {tab === "sessions" && (
                  <Button size="sm" variant="outline" onClick={() => setActiveOnly((v) => !v)} className="h-7 px-2.5 text-xs font-medium">
                    {activeOnly ? t("inventory.radius_sess_active_only") : t("inventory.radius_sess_all_history")}
                  </Button>
                )}
              </div>
            }
            primaryAction={
              canCoa && nasList.length > 0 ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setCoaModal({ open: true })}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5"
                >
                  <PowerOff className="size-3.5" />
                  {t("inventory.radius_sess_coa_manual_btn")}
                </Button>
              ) : undefined
            }
          />
        }
      >
        {tab === "sessions" ? (
          <DataTable
            columns={sessionColumns}
            data={filteredSessions}
            isLoading={isLoading}
            density="compact"
            showPagination={filteredSessions.length > 15}
            pageSize={15}
            containerClassName="border-0 rounded-none shadow-none bg-transparent"
            emptyState={{ icon: <Activity className="size-6 text-muted-foreground" />, title: t("common.no_results"), description: t("inventory.radius_sess_subtitle") }}
          />
        ) : (
          <DataTable
            columns={coaColumns}
            data={coaLogs}
            isLoading={isLoading}
            density="compact"
            showPagination={coaLogs.length > 15}
            pageSize={15}
            containerClassName="border-0 rounded-none shadow-none bg-transparent"
            emptyState={{ icon: <ShieldAlert className="size-6 text-muted-foreground" />, title: t("common.no_results"), description: t("inventory.radius_coa_col_result") }}
          />
        )}
      </EnterpriseCommandCenterShell>

      <ManualCoaModal
        open={coaModal.open}
        onOpenChange={(o) => setCoaModal((prev) => ({ ...prev, open: o }))}
        nasList={nasList}
        initialNasId={coaModal.nasId}
        initialUsername={coaModal.username}
        initialSessionId={coaModal.sessionId}
        initialFramedIp={coaModal.framedIp}
        isSubmitting={coaMutation.isPending}
        onConfirm={(payload) => coaMutation.mutate(payload)}
      />
    </>
  );
}
