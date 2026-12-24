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
  Loader2,
} from "lucide-react";
import {
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  RichKpiCard,
  EnterpriseToolbar,
  DataTable,
  DataTableColumnHeader,
  useViewMode,
  Card,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Label,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  EmptyState,
  type ColumnDef,
} from "@k2net/ui";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import { extractTenantSlug } from "../../../lib/keycloak-config";
import { usePermissions } from "../../../hooks/use-permissions";

interface DispatchedTask {
  id: string;
  obsidianRef?: string;
  title: string;
  description?: string;
  type?: string;
  priority?: string;
  status: string;
  scope?: string;
  assigneeId?: string;
  referenceType?: string;
  referenceId?: string;
  createdAt?: string;
}

interface OrgMemberOption {
  id: string;
  userId?: string;
  email?: string;
  fullName?: string;
  username?: string;
  roleName?: string;
}

const STATUS_FILTER_OPTIONS = ["ALL", "TODO", "IN_PROGRESS", "WAITING", "RESOLVED"] as const;

function DispatcherCardsGrid({
  tasks,
  staffMap,
  canAssign,
  canUpdate,
  isStatusPending,
  onOpenAssign,
  onResolve,
}: {
  tasks: DispatchedTask[];
  staffMap: Map<string, string>;
  canAssign: boolean;
  canUpdate: boolean;
  isStatusPending: boolean;
  onOpenAssign: (task: DispatchedTask) => void;
  onResolve: (taskId: string) => void;
}) {
  const { t } = useTranslation();

  if (tasks.length === 0) {
    return (
      <div className="p-8">
        <EmptyState
          icon={<MapPin className="h-6 w-6 text-muted-foreground" />}
          title={t("issues.active_technicians")}
          description={t("issues.dispatcher_subtitle")}
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 p-4">
      {tasks.map((task) => {
        const assigneeLabel = task.assigneeId
          ? staffMap.get(task.assigneeId) || task.assigneeId
          : t("issues.unassigned_label");
        const st = (task.status || "").toUpperCase();
        const isTerminal = st === "RESOLVED" || st === "CLOSED";
        return (
          <Card
            key={task.id}
            className="p-4 border-border/60 bg-card flex flex-col justify-between gap-3 shadow-xs"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-xs font-semibold text-foreground truncate">{task.title}</h4>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    {task.obsidianRef || task.referenceId || task.id.slice(0, 8)}
                  </span>
                </div>
                <Badge variant="secondary" className="text-[10px] font-mono shrink-0">
                  {task.status}
                </Badge>
              </div>

              <div className="flex items-center justify-between text-xs border-t border-border/40 pt-2">
                <span className="text-muted-foreground">{t("issues.assigned_technician")}</span>
                <span className="font-medium text-foreground truncate max-w-[160px]">
                  {assigneeLabel}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-1.5 border-t border-border/40 pt-2.5">
              {canAssign && !isTerminal && (
                <Button size="sm" variant="outline" onClick={() => onOpenAssign(task)}>
                  <UserPlus className="size-3.5 mr-1" />
                  {t("issues.action_assign")}
                </Button>
              )}
              {canUpdate && !isTerminal && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isStatusPending}
                  onClick={() => onResolve(task.id)}
                >
                  <CheckCircle2 className="size-3.5 mr-1" />
                  {t("issues.action_resolve")}
                </Button>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

function AssignTechnicianDialog({
  target,
  staffOptions,
  selectedTechId,
  onSelectTech,
  isPending,
  onClose,
  onConfirm,
}: {
  target: DispatchedTask | null;
  staffOptions: OrgMemberOption[];
  selectedTechId: string;
  onSelectTech: (id: string) => void;
  isPending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("issues.assign_modal_title")}</DialogTitle>
          <DialogDescription>{t("issues.assign_modal_desc")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="rounded-md border border-border/60 bg-muted/20 p-2.5 text-xs">
            <div className="font-medium text-foreground">{target?.title}</div>
            <div className="font-mono text-[10px] text-muted-foreground mt-0.5">
              {target?.obsidianRef || target?.id}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">{t("issues.select_technician")}</Label>
            <Select value={selectedTechId} onValueChange={onSelectTech}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder={t("issues.select_technician_placeholder")} />
              </SelectTrigger>
              <SelectContent>
                {staffOptions.map((member) => {
                  const value = member.userId || member.id;
                  const label = member.fullName
                    ? `${member.fullName} (${member.email || member.roleName || "Staff"})`
                    : member.email || value;
                  return (
                    <SelectItem key={value} value={value} className="text-xs">
                      {label}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
        </div>

        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose} disabled={isPending}>
            {t("common.cancel")}
          </Button>
          <Button size="sm" onClick={onConfirm} disabled={isPending || !selectedTechId}>
            {isPending && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
            {t("issues.action_assign")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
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

  const canAssign = canAccess("ticket.assign") || canAccess("ticket.update");
  const canUpdate = canAccess("ticket.update");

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

  const handleConfirmAssign = () => {
    if (!assignTarget) return;
    if (!selectedTechId.trim()) {
      toast.error(t("issues.technician_required"));
      return;
    }
    assignMutation.mutate({ taskId: assignTarget.id, assigneeId: selectedTechId.trim() });
  };

  const columns = React.useMemo<ColumnDef<DispatchedTask>[]>(
    () => [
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
              {canAssign && !isTerminal && (
                <Button size="xs" variant="outline" onClick={() => handleOpenAssign(item)}>
                  <UserPlus className="size-3 mr-1" />
                  {t("issues.action_assign")}
                </Button>
              )}
              {canUpdate && st !== "IN_PROGRESS" && !isTerminal && (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={statusMutation.isPending}
                  onClick={() => statusMutation.mutate({ taskId: item.id, status: "IN_PROGRESS" })}
                >
                  <Play className="size-3 mr-1" />
                  {t("issues.action_start")}
                </Button>
              )}
              {canUpdate && !isTerminal && (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={statusMutation.isPending}
                  onClick={() => statusMutation.mutate({ taskId: item.id, status: "RESOLVED" })}
                >
                  <CheckCircle2 className="size-3 mr-1" />
                  {t("issues.action_resolve")}
                </Button>
              )}
            </div>
          );
        },
      },
    ],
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
          />
        )}
      </EnterpriseCommandCenterShell>

      <AssignTechnicianDialog
        target={assignTarget}
        staffOptions={staffOptions}
        selectedTechId={selectedTechId}
        onSelectTech={setSelectedTechId}
        isPending={assignMutation.isPending}
        onClose={() => setAssignTarget(null)}
        onConfirm={handleConfirmAssign}
      />
    </>
  );
}
