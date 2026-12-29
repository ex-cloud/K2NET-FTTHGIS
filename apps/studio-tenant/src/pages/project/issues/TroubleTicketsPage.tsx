import * as React from "react";
import { useParams } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  Button,
  DataTable,
  DataTableServerPagination,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  RichKpiCard,
} from "@k2net/ui";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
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
import { FieldWorkLogsDialog } from "../../../components/issues/FieldWorkLogsDialog";
import {
  ArchiveResolvedTicketsModal,
  buildTicketColumns,
  TicketToolbarFilters,
  type DateRangeFilter,
  type PriorityFilter,
  type ProjectTicketSummary,
  type QueueView,
  type SourceFilter,
  type TicketItem,
  type TicketPageResponse,
} from "./TroubleTicketsParts";

function buildTicketQueryString(opts: {
  projectId: string;
  page: number;
  pageSize: number;
  queueView: QueueView;
  priorityFilter: PriorityFilter;
  sourceFilter: SourceFilter;
  dateRange: DateRangeFilter;
  searchQuery: string;
}): string {
  const qs = new URLSearchParams({
    scope: "TENANT_INTERNAL",
    projectId: opts.projectId,
    page: String(opts.page),
    size: String(opts.pageSize),
    sort: "createdAt",
    direction: "DESC",
  });
  if (opts.queueView !== "ALL") qs.set("statusGroup", opts.queueView);
  if (opts.priorityFilter !== "ALL") qs.set("priority", opts.priorityFilter);
  if (opts.sourceFilter !== "ALL") qs.set("source", opts.sourceFilter);
  if (opts.dateRange !== "ALL") qs.set("dateRange", opts.dateRange);
  if (opts.searchQuery.trim()) qs.set("search", opts.searchQuery.trim());
  return qs.toString();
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
  const [queueView, setQueueView] = React.useState<QueueView>("ACTIVE");
  const [priorityFilter, setPriorityFilter] = React.useState<PriorityFilter>("ALL");
  const [sourceFilter, setSourceFilter] = React.useState<SourceFilter>("ALL");
  const [dateRange, setDateRange] = React.useState<DateRangeFilter>("ALL");
  const [page, setPage] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(25);
  const [compactView, setCompactView] = React.useState(false);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = React.useState(false);
  const [archiveDays, setArchiveDays] = React.useState("30");
  const [fieldLogTicket, setFieldLogTicket] = React.useState<TicketItem | null>(null);

  React.useEffect(() => {
    setPage(0);
  }, [projectId, queueView, priorityFilter, sourceFilter, dateRange, searchQuery, pageSize]);

  const summaryQuery = useQuery<ProjectTicketSummary>({
    queryKey: ["project-trouble-tickets-summary", projectId],
    queryFn: () =>
      apiClient<ProjectTicketSummary>(
        `/api/v1/tasks/project-summary?projectId=${encodeURIComponent(projectId)}`
      ),
    enabled: Boolean(projectId),
    staleTime: 20 * 1000,
  });

  const { data: ticketData, isLoading, isFetching, refetch } = useQuery<TicketPageResponse>({
    queryKey: ["project-trouble-tickets", projectId, queueView, priorityFilter, sourceFilter, dateRange, searchQuery, page, pageSize],
    queryFn: () =>
      apiClient<TicketPageResponse>(
        `/api/v1/tasks?${buildTicketQueryString({ projectId, page, pageSize, queueView, priorityFilter, sourceFilter, dateRange, searchQuery })}`
      ),
    enabled: Boolean(projectId),
    staleTime: 20 * 1000,
  });

  const tickets = Array.isArray(ticketData?.content) ? ticketData.content : [];
  const stats = summaryQuery.data ?? { total: 0, open: 0, inProgress: 0, resolved: 0 };

  const invalidateTickets = () => {
    void queryClient.invalidateQueries({ queryKey: ["project-trouble-tickets", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["project-trouble-tickets-summary", projectId] });
  };

  const createMutation = useMutation({
    mutationFn: (payload: CreateTicketPayload) =>
      apiClient<TicketItem>("/api/v1/tasks", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      toast.success(t("issues.ticket_created"));
      setCreateOpen(false);
      invalidateTickets();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiClient<TicketItem>(`/api/v1/tasks/${id}`, { method: "PUT", body: JSON.stringify({ status }) }),
    onSuccess: (_data, vars) => {
      toast.success(t("issues.ticket_status_updated", { status: vars.status }));
      invalidateTickets();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const archiveMutation = useMutation({
    mutationFn: (olderThanDays: number) =>
      apiClient<{ archivedCount: number }>(
        `/api/v1/tasks/archive-resolved?projectId=${encodeURIComponent(projectId)}&olderThanDays=${olderThanDays}`,
        { method: "POST" }
      ),
    onSuccess: (res) => {
      toast.success(t("issues.archive_resolved_success", { count: res.archivedCount ?? 0 }));
      setArchiveConfirmOpen(false);
      invalidateTickets();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const columns = React.useMemo(
    () =>
      buildTicketColumns(
        t,
        canUpdate,
        statusMutation.isPending,
        (id, status) => statusMutation.mutate({ id, status }),
        (ticket) => setFieldLogTicket(ticket)
      ),
    [t, canUpdate, statusMutation]
  );

  const hasActiveFilters = [
    searchQuery.trim(),
    queueView !== "ACTIVE",
    priorityFilter !== "ALL",
    sourceFilter !== "ALL",
    dateRange !== "ALL",
  ].some(Boolean);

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
            <RichKpiCard title={t("issues.kpi_total")} value={summaryQuery.isLoading ? "..." : stats.total} description={t("issues.kpi_total_sub")} icon={<Ticket className="size-3.5" />} />
            <RichKpiCard title={t("issues.kpi_open")} value={summaryQuery.isLoading ? "..." : stats.open} description={t("issues.kpi_open_sub")} icon={<Clock className="size-3.5" />} />
            <RichKpiCard title={t("issues.kpi_in_progress")} value={summaryQuery.isLoading ? "..." : stats.inProgress} description={t("issues.kpi_in_progress_sub")} icon={<Wrench className="size-3.5" />} />
            <RichKpiCard title={t("issues.kpi_resolved")} value={summaryQuery.isLoading ? "..." : stats.resolved} description={t("issues.kpi_resolved_sub")} icon={<CheckCircle2 className="size-3.5" />} />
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
              setQueueView("ACTIVE");
              setPriorityFilter("ALL");
              setSourceFilter("ALL");
              setDateRange("ALL");
            }}
            resetLabel={t("common.reset")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((prev) => !prev)}
            compactViewLabel={compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")}
            onRefresh={() => {
              void refetch();
              void summaryQuery.refetch();
            }}
            isRefreshing={isFetching || summaryQuery.isFetching}
            refreshLabel={t("common.refresh")}
            filters={
              <TicketToolbarFilters
                t={t}
                queueView={queueView}
                onChangeQueueView={setQueueView}
                sourceFilter={sourceFilter}
                onChangeSource={setSourceFilter}
                priorityFilter={priorityFilter}
                onChangePriority={setPriorityFilter}
                dateRange={dateRange}
                onChangeDateRange={setDateRange}
              />
            }
            primaryAction={
              <div className="flex items-center gap-1.5">
                {canUpdate && stats.resolved > 0 && (
                  <Button size="sm" variant="outline" onClick={() => setArchiveConfirmOpen(true)} className="gap-1.5">
                    <Archive className="size-3.5" />
                    <span>{t("issues.archive_resolved_btn")}</span>
                  </Button>
                )}
                {canCreate && (
                  <Button size="sm" onClick={() => setCreateOpen(true)} className="gap-1.5">
                    <Plus className="size-3.5" />
                    <span>{t("issues.create_ticket")}</span>
                  </Button>
                )}
              </div>
            }
          />
        }
        footer={
          <DataTableServerPagination
            pageIndex={page}
            pageCount={ticketData?.totalPages ?? 1}
            totalRows={ticketData?.totalElements ?? 0}
            pageSize={pageSize}
            isLoading={isFetching}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        }
      >
        <DataTable
          columns={columns}
          data={tickets}
          isLoading={isLoading}
          density="compact"
          showPagination={false}
          pageSize={pageSize}
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
          emptyState={{
            icon: <AlertTriangle className="size-6 text-muted-foreground/60" />,
            title: t("common.no_results"),
            description: t("issues.tickets_subtitle"),
          }}
        />
      </EnterpriseCommandCenterShell>

      <CreateTicketModal open={createOpen} onOpenChange={setCreateOpen} projectId={projectId} isSubmitting={createMutation.isPending} onSubmit={(payload) => createMutation.mutate(payload)} />
      <ArchiveResolvedTicketsModal
        open={archiveConfirmOpen}
        onOpenChange={setArchiveConfirmOpen}
        archiveDays={archiveDays}
        onChangeDays={setArchiveDays}
        isPending={archiveMutation.isPending}
        onConfirm={() => archiveMutation.mutate(Number(archiveDays) || 30)}
      />
      <FieldWorkLogsDialog
        open={Boolean(fieldLogTicket)}
        onOpenChange={(open) => !open && setFieldLogTicket(null)}
        projectId={projectId}
        taskId={fieldLogTicket?.id ?? null}
        taskTitle={fieldLogTicket?.title ?? ""}
      />
    </>
  );
}
