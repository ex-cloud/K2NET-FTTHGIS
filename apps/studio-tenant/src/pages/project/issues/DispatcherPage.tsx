import * as React from "react";
import { useParams } from "@tanstack/react-router";
import {
  MapPin,
  UserCheck,
  Clock,
  CheckCircle2,
  AlertCircle,
  Play,
  UserPlus,
  Radio,
  Map as MapIcon,
} from "lucide-react";
import {
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  RichKpiCard,
  EnterpriseToolbar,
  DataTable,
  DataTableColumnHeader,
  useViewMode,
  Badge,
  Button,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  type ColumnDef,
} from "@k2net/ui";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import { extractTenantSlug } from "../../../lib/keycloak-config";
import { usePermissions } from "../../../hooks/use-permissions";
import { FieldWorkLogsDialog } from "../../../components/issues/FieldWorkLogsDialog";
import { fetchLiveTechnicianLocations } from "../../../lib/field-ops";
import {
  LiveTechniciansRadarDialog,
  ProjectOfflineMapBundlesDialog,
} from "./LiveTechniciansPanel";
import {
  AssignTechnicianDialog,
  DispatcherCardsGrid,
  type DispatchedTask,
  type OrgMemberOption,
} from "./DispatcherParts";

const STATUS_FILTER_OPTIONS = ["ALL", "TODO", "IN_PROGRESS", "WAITING", "RESOLVED"] as const;

function buildDispatcherColumns({
  t,
  staffMap,
  canAssign,
  canUpdate,
  isStatusPending,
  onOpenAssign,
  onSetFieldLogTask,
  onStatusChange,
}: {
  t: ReturnType<typeof useTranslation>["t"];
  staffMap: Map<string, string>;
  canAssign: boolean;
  canUpdate: boolean;
  isStatusPending: boolean;
  onOpenAssign: (task: DispatchedTask) => void;
  onSetFieldLogTask: (task: DispatchedTask) => void;
  onStatusChange: (taskId: string, status: string) => void;
}): ColumnDef<DispatchedTask>[] {
  return [
    {
      accessorKey: "title",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("issues.active_task")} />
      ),
      cell: ({ row }) => {
        const item = row.original;
        return (
          <div className="min-w-0">
            <div className="font-medium text-xs text-foreground truncate max-w-[260px]">
              {item.title}
            </div>
            <div className="font-mono text-[10px] text-muted-foreground">
              {item.obsidianRef || item.referenceId || item.id.slice(0, 8)}
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: "assigneeId",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("issues.assigned_technician")} />
      ),
      cell: ({ row }) => {
        const raw = row.original.assigneeId;
        const resolved = raw ? staffMap.get(raw) || raw : null;
        return resolved ? (
          <span className="text-xs font-medium text-foreground">{resolved}</span>
        ) : (
          <Badge variant="outline" className="text-[10px] font-mono text-muted-foreground">
            {t("issues.unassigned_label")}
          </Badge>
        );
      },
    },
    {
      accessorKey: "priority",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("issues.priority")} />
      ),
      cell: ({ row }) => (
        <Badge variant="outline" className="text-[10px] font-mono">
          {row.original.priority || "NORMAL"}
        </Badge>
      ),
    },
    {
      accessorKey: "status",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("common.status")} />
      ),
      cell: ({ row }) => (
        <Badge variant="secondary" className="text-[10px] font-mono">
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">{t("common.actions")}</span>,
      cell: ({ row }) => {
        const item = row.original;
        const st = (item.status || "").toUpperCase();
        const isTerminal = st === "RESOLVED" || st === "CLOSED";
        return (
          <div className="flex items-center justify-end gap-1.5">
            <Button size="xs" variant="outline" onClick={() => onSetFieldLogTask(item)}>
              <MapPin className="size-3 mr-1" />
              {t("fieldOps.noc_logs_btn")}
            </Button>
            {canAssign && !isTerminal && (
              <Button size="xs" variant="outline" onClick={() => onOpenAssign(item)}>
                <UserPlus className="size-3 mr-1" />
                {t("issues.action_assign")}
              </Button>
            )}
            {canUpdate && st !== "IN_PROGRESS" && !isTerminal && (
              <Button
                size="xs"
                variant="outline"
                disabled={isStatusPending}
                onClick={() => onStatusChange(item.id, "IN_PROGRESS")}
              >
                <Play className="size-3 mr-1" />
                {t("issues.action_start")}
              </Button>
            )}
            {canUpdate && !isTerminal && (
              <Button
                size="xs"
                variant="outline"
                disabled={isStatusPending}
                onClick={() => onStatusChange(item.id, "RESOLVED")}
              >
                <CheckCircle2 className="size-3 mr-1" />
                {t("issues.action_resolve")}
              </Button>
            )}
          </div>
        );
      },
    },
  ];
}

export function DispatcherPage() {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const queryClient = useQueryClient();
  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";
  const tenantSlug = extractTenantSlug() || "";

  const [compactView, setCompactView] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("ALL");
  const [viewMode, setViewMode] = useViewMode({
    storageKey: "k2net:tenant:dispatcher:view",
    defaultMode: "table",
    allowedModes: ["table", "card"] as const,
  });

  const [assignTarget, setAssignTarget] = React.useState<DispatchedTask | null>(null);
  const [selectedTechId, setSelectedTechId] = React.useState<string>("");
  const [showLiveRadar, setShowLiveRadar] = React.useState(false);
  const [showMapBundles, setShowMapBundles] = React.useState(false);

  const canAssign = canAccess("ticket.assign") || canAccess("ticket.update");
  const canUpdate = canAccess("ticket.update");
  const canManageMaps = canAccess("network.manage");

  const { data: liveLocations = [], isLoading: isLoadingLiveLocations } = useQuery({
    queryKey: ["field-live-locations", projectId],
    queryFn: async () => {
      try {
        return await fetchLiveTechnicianLocations(projectId || undefined);
      } catch {
        return [];
      }
    },
    enabled: Boolean(projectId),
    refetchInterval: 30_000,
    staleTime: 15_000,
  });

  const {
    data: dispatchData,
    isLoading,
    refetch,
  } = useQuery<{ content: DispatchedTask[] } | DispatchedTask[]>({
    queryKey: ["project-dispatch", projectId, statusFilter],
    queryFn: async () => {
      const qs = new URLSearchParams({
        scope: "TENANT_INTERNAL",
        size: "100",
        sort: "createdAt",
        direction: "DESC",
      });
      if (projectId) qs.set("projectId", projectId);
      if (statusFilter !== "ALL") qs.set("status", statusFilter);
      return apiClient<{ content: DispatchedTask[] } | DispatchedTask[]>(
        `/api/v1/tasks?${qs.toString()}`
      );
    },
    enabled: Boolean(projectId),
    staleTime: 20 * 1000,
  });

  const { data: membersData } = useQuery<
    OrgMemberOption[] | { content?: OrgMemberOption[]; data?: OrgMemberOption[] }
  >({
    queryKey: ["org-members-dispatch", tenantSlug],
    queryFn: async () => {
      if (!tenantSlug) return [];
      try {
        return await apiClient<
          OrgMemberOption[] | { content?: OrgMemberOption[]; data?: OrgMemberOption[] }
        >(`/api/v1/organizations/${encodeURIComponent(tenantSlug)}/members`);
      } catch {
        return [];
      }
    },
    enabled: Boolean(tenantSlug),
    staleTime: 60 * 1000,
  });

  const staffOptions: OrgMemberOption[] = React.useMemo(() => {
    if (!membersData) return [];
    if (Array.isArray(membersData)) return membersData;
    if (Array.isArray(membersData.content)) return membersData.content;
    if (Array.isArray(membersData.data)) return membersData.data;
    return [];
  }, [membersData]);

  const staffMap = React.useMemo(() => {
    const map = new Map<string, string>();
    staffOptions.forEach((m) => {
      const key = m.userId || m.id;
      const label = m.fullName || m.email || m.username || key;
      if (key) map.set(key, label);
      if (m.email) map.set(m.email, label);
    });
    return map;
  }, [staffOptions]);

  const allTasks: DispatchedTask[] = React.useMemo(() => {
    if (!dispatchData) return [];
    if (Array.isArray(dispatchData)) return dispatchData;
    if (Array.isArray(dispatchData.content)) return dispatchData.content;
    return [];
  }, [dispatchData]);

  const filteredTasks = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allTasks;
    return allTasks.filter((task) => {
      const assigneeLabel = task.assigneeId ? staffMap.get(task.assigneeId) || task.assigneeId : "";
      return (
        (task.title || "").toLowerCase().includes(q) ||
        (task.obsidianRef || "").toLowerCase().includes(q) ||
        (task.referenceId || "").toLowerCase().includes(q) ||
        assigneeLabel.toLowerCase().includes(q)
      );
    });
  }, [allTasks, search, staffMap]);

  const kpiStats = React.useMemo(() => {
    let dispatched = 0;
    let unassigned = 0;
    let inProgress = 0;
    let resolved = 0;
    allTasks.forEach((task) => {
      const st = (task.status || "").toUpperCase();
      if (st === "RESOLVED" || st === "CLOSED") {
        resolved += 1;
      } else {
        if (st === "IN_PROGRESS") inProgress += 1;
        if (task.assigneeId?.trim()) dispatched += 1;
        else unassigned += 1;
      }
    });
    return { dispatched, unassigned, inProgress, resolved };
  }, [allTasks]);

  const assignMutation = useMutation({
    mutationFn: async ({ taskId, assigneeId }: { taskId: string; assigneeId: string }) =>
      apiClient(
        `/api/v1/tasks/${encodeURIComponent(taskId)}/assign?assigneeId=${encodeURIComponent(assigneeId)}`,
        { method: "PUT" }
      ),
    onSuccess: () => {
      toast.success(t("issues.ticket_assigned"));
      setAssignTarget(null);
      setSelectedTechId("");
      queryClient.invalidateQueries({ queryKey: ["project-dispatch", projectId] });
      queryClient.invalidateQueries({ queryKey: ["project-tickets"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : t("common.error")),
  });

  const statusMutation = useMutation({
    mutationFn: async ({ taskId, status }: { taskId: string; status: string }) => {
      if (status === "RESOLVED") {
        return apiClient(`/api/v1/tasks/${encodeURIComponent(taskId)}/resolve`, { method: "PUT" });
      }
      return apiClient(`/api/v1/tasks/${encodeURIComponent(taskId)}`, {
        method: "PUT",
        body: JSON.stringify({ status }),
      });
    },
    onSuccess: (_data, vars) => {
      toast.success(t("issues.ticket_status_updated", { status: vars.status }));
      queryClient.invalidateQueries({ queryKey: ["project-dispatch", projectId] });
      queryClient.invalidateQueries({ queryKey: ["project-tickets"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : t("common.error")),
  });

  const handleOpenAssign = React.useCallback((task: DispatchedTask) => {
    setAssignTarget(task);
    setSelectedTechId(task.assigneeId || "");
  }, []);
  const [fieldLogTask, setFieldLogTask] = React.useState<DispatchedTask | null>(null);

  const handleConfirmAssign = () => {
    if (!assignTarget) return;
    if (!selectedTechId.trim()) {
      toast.error(t("issues.technician_required"));
      return;
    }
    assignMutation.mutate({ taskId: assignTarget.id, assigneeId: selectedTechId.trim() });
  };

  const columns = React.useMemo<ColumnDef<DispatchedTask>[]>(
    () =>
      buildDispatcherColumns({
        t,
        staffMap,
        canAssign,
        canUpdate,
        isStatusPending: statusMutation.isPending,
        onOpenAssign: handleOpenAssign,
        onSetFieldLogTask: setFieldLogTask,
        onStatusChange: (taskId, status) => statusMutation.mutate({ taskId, status }),
      }),
    [canAssign, canUpdate, handleOpenAssign, staffMap, statusMutation, t]
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        title={t("issues.dispatcher_title")}
        description={t("issues.dispatcher_subtitle")}
        icon={<MapPin className="h-5 w-5" />}
        compactView={compactView}
        metaChips={[
          { label: t("issues.kpi_dispatched"), count: kpiStats.dispatched },
          { label: t("issues.kpi_unassigned"), count: kpiStats.unassigned, variant: "muted" },
        ]}
        actions={
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowLiveRadar(true)}
            >
              <Radio className="size-3.5 mr-1.5" />
              {t("fieldOps.noc_live_radar_btn", { count: liveLocations.length })}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowMapBundles(true)}
            >
              <MapIcon className="size-3.5 mr-1.5" />
              {t("fieldOps.noc_pmtiles_btn")}
            </Button>
          </div>
        }
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("issues.kpi_dispatched")}
              value={isLoading ? "..." : kpiStats.dispatched}
              description={t("issues.kpi_dispatched_sub")}
              icon={<UserCheck className="size-3.5" />}
            />
            <RichKpiCard
              title={t("issues.kpi_unassigned")}
              value={isLoading ? "..." : kpiStats.unassigned}
              description={t("issues.kpi_unassigned_sub")}
              icon={<AlertCircle className="size-3.5" />}
            />
            <RichKpiCard
              title={t("issues.kpi_in_progress")}
              value={isLoading ? "..." : kpiStats.inProgress}
              description={t("issues.kpi_in_progress_sub")}
              icon={<Clock className="size-3.5" />}
            />
            <RichKpiCard
              title={t("issues.kpi_resolved")}
              value={isLoading ? "..." : kpiStats.resolved}
              description={t("issues.kpi_resolved_sub")}
              icon={<CheckCircle2 className="size-3.5" />}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder={t("issues.dispatcher_search_placeholder")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
            compactViewLabel={
              compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
            }
            viewModes={["table", "card"]}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            onRefresh={() => refetch()}
            isRefreshing={isLoading}
            filters={
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-7 w-[150px] text-xs">
                  <SelectValue placeholder={t("issues.all_statuses")} />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_FILTER_OPTIONS.map((opt) => (
                    <SelectItem key={opt} value={opt} className="text-xs">
                      {opt === "ALL" ? t("issues.all_statuses") : opt.replace("_", " ")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            }
          />
        }
      >
        {viewMode === "table" ? (
          <DataTable
            columns={columns}
            data={filteredTasks}
            isLoading={isLoading}
            density="compact"
            showPagination={filteredTasks.length > 15}
            pageSize={15}
            containerClassName="border-0 rounded-none shadow-none bg-transparent"
            emptyState={{
              icon: <MapPin className="h-6 w-6 text-muted-foreground" />,
              title: t("issues.active_technicians"),
              description: t("issues.dispatcher_subtitle"),
            }}
          />
        ) : (
          <DispatcherCardsGrid
            tasks={filteredTasks}
            staffMap={staffMap}
            canAssign={canAssign}
            canUpdate={canUpdate}
            isStatusPending={statusMutation.isPending}
            onOpenAssign={handleOpenAssign}
            onResolve={(taskId) => statusMutation.mutate({ taskId, status: "RESOLVED" })}
            onViewFieldLogs={(task) => setFieldLogTask(task)}
          />
        )}
      </EnterpriseCommandCenterShell>

      <AssignTechnicianDialog
        target={assignTarget}
        staffOptions={staffOptions}
        liveLocations={liveLocations}
        selectedTechId={selectedTechId}
        onSelectTech={setSelectedTechId}
        isPending={assignMutation.isPending}
        onClose={() => setAssignTarget(null)}
        onConfirm={handleConfirmAssign}
      />
      <LiveTechniciansRadarDialog
        open={showLiveRadar}
        onOpenChange={setShowLiveRadar}
        locations={liveLocations}
        isLoading={isLoadingLiveLocations}
      />
      <ProjectOfflineMapBundlesDialog
        open={showMapBundles}
        onOpenChange={setShowMapBundles}
        projectId={projectId}
        canManage={canManageMaps}
      />
      <FieldWorkLogsDialog
        open={Boolean(fieldLogTask)}
        onOpenChange={(open) => !open && setFieldLogTask(null)}
        projectId={projectId}
        taskId={fieldLogTask?.id ?? null}
        taskTitle={fieldLogTask?.title ?? ""}
      />
    </>
  );
}
