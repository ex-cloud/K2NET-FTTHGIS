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
} from "@k2net/ui";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Play,
  Plus,
  Ticket,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import {
  CreateTicketModal,
  type CreateTicketPayload,
} from "../../../components/issues/CreateTicketModal";

interface TicketItem {
  id: string;
  title: string;
  type?: string;
  status: string;
  priority?: string;
  description?: string;
  reporterId?: string;
  assigneeId?: string;
  referenceType?: string;
  referenceId?: string;
  createdAt?: string;
}

type StatusFilter = "ALL" | "BACKLOG" | "TODO" | "IN_PROGRESS" | "WAITING_ON_CLIENT" | "RESOLVED" | "CLOSED";
type PriorityFilter = "ALL" | "URGENT" | "HIGH" | "NORMAL" | "LOW";

function getTicketStatusVariant(
  status?: string
): "default" | "secondary" | "outline" | "destructive" {
  const s = (status || "").toUpperCase();
  if (s === "RESOLVED" || s === "CLOSED") return "outline";
  if (s === "IN_PROGRESS") return "default";
  if (s === "TODO" || s === "BACKLOG") return "destructive";
  return "secondary";
}

function getPriorityVariant(
  priority?: string
): "default" | "secondary" | "outline" | "destructive" {
  const p = (priority || "").toUpperCase();
  if (p === "URGENT") return "destructive";
  if (p === "HIGH") return "default";
  return "secondary";
}

export function TroubleTicketsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canCreate = canAccess("ticket.create");
  const canUpdate = canAccess("ticket.update") || canAccess("task.update");
  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("ALL");
  const [priorityFilter, setPriorityFilter] = React.useState<PriorityFilter>("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [createOpen, setCreateOpen] = React.useState(false);

  const { data: ticketData, isLoading, isFetching, refetch } = useQuery<
    { content: TicketItem[] } | TicketItem[]
  >({
    queryKey: ["project-trouble-tickets", projectId],
    queryFn: async () =>
      apiClient<{ content: TicketItem[] } | TicketItem[]>(
        "/api/v1/tasks?size=100&scope=TENANT_INTERNAL"
      ),
    staleTime: 30 * 1000,
  });

  const tickets = React.useMemo<TicketItem[]>(() => {
    if (!ticketData) return [];
    if (Array.isArray(ticketData)) return ticketData;
    return Array.isArray(ticketData.content) ? ticketData.content : [];
  }, [ticketData]);

  const filteredTickets = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((item) => {
      if (statusFilter !== "ALL" && (item.status || "").toUpperCase() !== statusFilter) {
        return false;
      }
      if (priorityFilter !== "ALL" && (item.priority || "").toUpperCase() !== priorityFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (item.title || "").toLowerCase().includes(q) ||
        (item.description || "").toLowerCase().includes(q) ||
        (item.id || "").toLowerCase().includes(q) ||
        (item.referenceType || "").toLowerCase().includes(q)
      );
    });
  }, [tickets, searchQuery, statusFilter, priorityFilter]);

  const stats = React.useMemo(() => {
    const total = tickets.length;
    const open = tickets.filter((x) => {
      const s = (x.status || "").toUpperCase();
      return s === "TODO" || s === "BACKLOG" || s === "WAITING_ON_CLIENT";
    }).length;
    const inProgress = tickets.filter((x) => (x.status || "").toUpperCase() === "IN_PROGRESS").length;
    const resolved = tickets.filter((x) => {
      const s = (x.status || "").toUpperCase();
      return s === "RESOLVED" || s === "CLOSED";
    }).length;
    return { total, open, inProgress, resolved };
  }, [tickets]);

  const createMutation = useMutation({
    mutationFn: async (payload: CreateTicketPayload) =>
      apiClient<TicketItem>("/api/v1/tasks", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast.success(t("issues.ticket_created"));
      setCreateOpen(false);
      queryClient.invalidateQueries({ queryKey: ["project-trouble-tickets", projectId] });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) =>
      apiClient<TicketItem>(`/api/v1/tasks/${id}`, {
        method: "PUT",
        body: JSON.stringify({ status }),
      }),
    onSuccess: (_data, vars) => {
      toast.success(t("issues.ticket_status_updated", { status: vars.status }));
      queryClient.invalidateQueries({ queryKey: ["project-trouble-tickets", projectId] });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const columns = React.useMemo<ColumnDef<TicketItem>[]>(
    () => [
      {
        accessorKey: "title",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("issues.ticket_number")} />
        ),
        cell: ({ row }) => (
          <div className="min-w-0 max-w-md">
            <span className="text-xs font-semibold text-foreground block truncate">
              {row.original.title}
            </span>
            <span className="font-mono text-[10px] text-muted-foreground block truncate">
              {row.original.id.slice(0, 8).toUpperCase()}
              {row.original.description ? ` · ${row.original.description}` : ""}
            </span>
          </div>
        ),
      },
      {
        accessorKey: "type",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("issues.issue_type")} />
        ),
        cell: ({ row }) => (
          <Badge variant="outline" className="text-[10px] font-mono uppercase">
            {row.original.type || "TICKET"}
          </Badge>
        ),
      },
      {
        accessorKey: "priority",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("issues.priority")} />
        ),
        cell: ({ row }) => (
          <Badge
            variant={getPriorityVariant(row.original.priority)}
            className="text-[10px] font-mono uppercase"
          >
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
          <Badge
            variant={getTicketStatusVariant(row.original.status)}
            className="text-[10px] font-mono uppercase"
          >
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) => {
          const st = (row.original.status || "").toUpperCase();
          if (!canUpdate || st === "RESOLVED" || st === "CLOSED") {
            return <span className="text-xs text-muted-foreground block text-right">—</span>;
          }
          return (
            <div className="flex items-center justify-end gap-1">
              {st !== "IN_PROGRESS" && (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={statusMutation.isPending}
                  onClick={() =>
                    statusMutation.mutate({ id: row.original.id, status: "IN_PROGRESS" })
                  }
                  className="gap-1"
                >
                  <Play className="size-3" />
                  {t("issues.action_start")}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={statusMutation.isPending}
                onClick={() =>
                  statusMutation.mutate({ id: row.original.id, status: "RESOLVED" })
                }
                className="gap-1"
              >
                <CheckCircle2 className="size-3" />
                {t("issues.action_resolve")}
              </Button>
            </div>
          );
        },
      },
    ],
    [canUpdate, statusMutation, t]
  );

  const createButton = canCreate ? (
    <Button size="sm" onClick={() => setCreateOpen(true)} className="gap-1.5">
      <Plus className="size-3.5" />
      <span>{t("issues.create_ticket")}</span>
    </Button>
  ) : undefined;

  const hasActiveFilters =
    Boolean(searchQuery.trim()) || statusFilter !== "ALL" || priorityFilter !== "ALL";

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<AlertTriangle className="size-5" />}
        title={t("issues.tickets_title")}
        description={t("issues.tickets_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("issues.kpi_open"), count: stats.open },
          { label: t("issues.kpi_total"), count: stats.total, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("issues.kpi_total")}
              value={isLoading ? "..." : stats.total}
              description={t("issues.kpi_total_sub")}
              icon={<Ticket className="size-3.5" />}
            />
            <RichKpiCard
              title={t("issues.kpi_open")}
              value={isLoading ? "..." : stats.open}
              description={t("issues.kpi_open_sub")}
              icon={<Clock className="size-3.5" />}
            />
            <RichKpiCard
              title={t("issues.kpi_in_progress")}
              value={isLoading ? "..." : stats.inProgress}
              description={t("issues.kpi_in_progress_sub")}
              icon={<Wrench className="size-3.5" />}
            />
            <RichKpiCard
              title={t("issues.kpi_resolved")}
              value={isLoading ? "..." : stats.resolved}
              description={t("issues.kpi_resolved_sub")}
              icon={<CheckCircle2 className="size-3.5" />}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("issues.search_tickets_placeholder")}
            clearSearchLabel={t("common.clear_search")}
            hasActiveFilters={hasActiveFilters}
            onResetFilters={() => {
              setSearchQuery("");
              setStatusFilter("ALL");
              setPriorityFilter("ALL");
            }}
            resetLabel={t("common.reset")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((prev) => !prev)}
            compactViewLabel={
              compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
            }
            onRefresh={() => void refetch()}
            isRefreshing={isFetching}
            refreshLabel={t("common.refresh")}
            filters={
              <div className="flex items-center gap-1.5">
                <Select
                  value={statusFilter}
                  onValueChange={(v) => setStatusFilter(v as StatusFilter)}
                >
                  <SelectTrigger className="h-7 w-[140px] text-xs bg-card border-border/80">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-popover border-border text-foreground text-xs">
                    <SelectItem value="ALL">{t("issues.all_statuses")}</SelectItem>
                    <SelectItem value="TODO">{t("issues.status_open")}</SelectItem>
                    <SelectItem value="BACKLOG">{t("issues.status_backlog")}</SelectItem>
                    <SelectItem value="IN_PROGRESS">{t("issues.status_in_progress")}</SelectItem>
                    <SelectItem value="WAITING_ON_CLIENT">{t("issues.status_waiting")}</SelectItem>
                    <SelectItem value="RESOLVED">{t("issues.status_resolved")}</SelectItem>
                    <SelectItem value="CLOSED">{t("issues.status_closed")}</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={priorityFilter}
                  onValueChange={(v) => setPriorityFilter(v as PriorityFilter)}
                >
                  <SelectTrigger className="h-7 w-[130px] text-xs bg-card border-border/80">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-popover border-border text-foreground text-xs">
                    <SelectItem value="ALL">{t("issues.all_priorities")}</SelectItem>
                    <SelectItem value="URGENT">{t("issues.priority_urgent")}</SelectItem>
                    <SelectItem value="HIGH">{t("issues.priority_high")}</SelectItem>
                    <SelectItem value="NORMAL">{t("issues.priority_normal")}</SelectItem>
                    <SelectItem value="LOW">{t("issues.priority_low")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            }
            primaryAction={createButton}
          />
        }
      >
        <DataTable
          columns={columns}
          data={filteredTickets}
          isLoading={isLoading}
          density="compact"
          showPagination={filteredTickets.length > 15}
          pageSize={15}
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
          emptyState={{
            icon: <AlertTriangle className="size-6 text-muted-foreground/60" />,
            title: t("common.no_results"),
            description: t("issues.tickets_subtitle"),
            action: createButton,
          }}
        />
      </EnterpriseCommandCenterShell>

      <CreateTicketModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        projectId={projectId}
        isSubmitting={createMutation.isPending}
        onSubmit={(payload) => createMutation.mutate(payload)}
      />
    </>
  );
}
