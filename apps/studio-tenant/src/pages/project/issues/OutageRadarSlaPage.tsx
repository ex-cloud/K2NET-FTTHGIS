import * as React from "react";
import { useParams } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  RichKpiCard,
  EnterpriseToolbar,
  DataTable,
  DataTableColumnHeader,
  Badge,
  Button,
  MonthPicker,
  type ColumnDef,
} from "@k2net/ui";
import {
  Radio,
  AlertTriangle,
  Users,
  ShieldCheck,
  CalendarClock,
  Plus,
  Send,
  Ticket,
  CheckCircle2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import {
  OutageFormModal,
  ResolveOutageDialog,
  ConfirmWaBlastDialog,
  MaintenanceFormModal,
  DeleteMaintenanceDialog,
  type OutageRecord,
  type PlannedMaintenanceRecord,
} from "./OutageModals";

interface SlaItem {
  subscriptionId: string;
  customerId: string;
  customerCode: string;
  customerName: string;
  contractNumber: string;
  planName: string;
  planType: string;
  corporate: boolean;
  slaTargetPercent: number;
  downtimeMinutes: number;
  outageCount: number;
  achievedUptimePercent: number;
  complianceStatus: "MEETING_SLA" | "BREACHED";
}

interface CorporateSlaSummary {
  projectId: string;
  billingPeriod: string;
  totalMinutesInPeriod: number;
  totalMonitoredSubscribers: number;
  corporateSubscribersCount: number;
  meetingSlaCount: number;
  breachedSlaCount: number;
  averageUptimePercent: number;
  totalOutageIncidentsInPeriod: number;
  items: SlaItem[];
}

type TranslateFn = ReturnType<typeof useTranslation>["t"];

function buildOutageColumns(opts: {
  t: TranslateFn;
  canManage: boolean;
  canBroadcast: boolean;
  isCreatingTicket: boolean;
  onCreateTicket: (id: string) => void;
  onBroadcast: (o: OutageRecord) => void;
  onResolve: (o: OutageRecord) => void;
}): ColumnDef<OutageRecord>[] {
  const { t, canManage, canBroadcast, isCreatingTicket, onCreateTicket, onBroadcast, onResolve } = opts;
  return [
    {
      accessorKey: "title",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.outage_col_incident")} />,
      cell: ({ row }) => (
        <div className="min-w-0">
          <div className="text-xs font-medium text-foreground truncate">{row.original.title}</div>
          <div className="text-[11px] font-mono text-muted-foreground">
            {row.original.rootAssetType} · {row.original.rootAssetCode}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "severity",
      header: t("inventory.outage_col_severity"),
      cell: ({ row }) => (
        <Badge variant={row.original.severity === "CRITICAL" ? "destructive" : "secondary"} className="text-[10px] font-medium">
          {row.original.severity}
        </Badge>
      ),
    },
    {
      accessorKey: "affectedCustomersCount",
      header: t("inventory.outage_col_impact"),
      cell: ({ row }) => (
        <div className="text-xs font-mono">
          {row.original.affectedCustomersCount} ({row.original.affectedCorporateCount} Corp)
        </div>
      ),
    },
    {
      accessorKey: "waBroadcastStatus",
      header: t("inventory.outage_col_broadcast"),
      cell: ({ row }) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="text-[10px] font-medium font-mono">
            WA: {row.original.waBroadcastStatus}
          </Badge>
          {row.original.linkedTaskId && (
            <Badge variant="secondary" className="text-[10px] font-medium font-mono">TICKET</Badge>
          )}
        </div>
      ),
    },
    {
      accessorKey: "durationMinutes",
      header: t("inventory.outage_col_duration"),
      cell: ({ row }) => (
        <div className="text-xs font-mono text-muted-foreground">
          {row.original.durationMinutes}m · {new Date(row.original.startedAt).toLocaleString()}
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: t("inventory.outage_col_status"),
      cell: ({ row }) => (
        <Badge variant={row.original.status === "RESOLVED" ? "outline" : "destructive"} className="text-[10px] font-medium">
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: () => <div className="text-right">{t("common.actions")}</div>,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1">
          {canManage && !row.original.linkedTaskId && (
            <Button size="xs" variant="outline" disabled={isCreatingTicket} onClick={() => onCreateTicket(row.original.id)} className="h-6 px-2 text-[11px] gap-1">
              <Ticket className="size-3" />
              {t("inventory.outage_btn_mass_ticket")}
            </Button>
          )}
          {canBroadcast && (
            <Button size="xs" variant="outline" onClick={() => onBroadcast(row.original)} className="h-6 px-2 text-[11px] gap-1">
              <Send className="size-3" />
              {t("inventory.outage_btn_wa_blast")}
            </Button>
          )}
          {canManage && row.original.status !== "RESOLVED" && (
            <Button size="xs" variant="secondary" onClick={() => onResolve(row.original)} className="h-6 px-2 text-[11px] gap-1">
              <CheckCircle2 className="size-3" />
              {t("inventory.outage_btn_resolve")}
            </Button>
          )}
        </div>
      ),
    },
  ];
}

function buildSlaColumns(t: TranslateFn): ColumnDef<SlaItem>[] {
  return [
    {
      accessorKey: "customerName",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.sla_col_subscriber")} />,
      cell: ({ row }) => (
        <div>
          <div className="text-xs font-medium text-foreground flex items-center gap-1.5">
            <span>{row.original.customerName}</span>
            {row.original.corporate && <Badge variant="secondary" className="text-[10px] font-medium">CORP</Badge>}
          </div>
          <div className="text-[11px] font-mono text-muted-foreground">
            {row.original.customerCode} · {row.original.contractNumber}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "planName",
      header: t("inventory.sla_col_plan"),
      cell: ({ row }) => (
        <div className="text-xs">
          <div>{row.original.planName}</div>
          <div className="text-[11px] font-mono text-muted-foreground">
            Target ≥ {Number(row.original.slaTargetPercent).toFixed(2)}%
          </div>
        </div>
      ),
    },
    {
      accessorKey: "downtimeMinutes",
      header: t("inventory.sla_col_downtime"),
      cell: ({ row }) => (
        <div className="text-xs font-mono">
          {row.original.downtimeMinutes} min ({row.original.outageCount}×)
        </div>
      ),
    },
    {
      accessorKey: "achievedUptimePercent",
      header: t("inventory.sla_col_uptime"),
      cell: ({ row }) => (
        <div className="text-xs font-mono font-medium">
          {Number(row.original.achievedUptimePercent).toFixed(3)}%
        </div>
      ),
    },
    {
      accessorKey: "complianceStatus",
      header: t("inventory.sla_col_compliance"),
      cell: ({ row }) => (
        <Badge variant={row.original.complianceStatus === "BREACHED" ? "destructive" : "outline"} className="text-[10px] font-medium">
          {row.original.complianceStatus}
        </Badge>
      ),
    },
  ];
}

function buildMaintColumns(t: TranslateFn, canManage: boolean, onDelete: (m: PlannedMaintenanceRecord) => void): ColumnDef<PlannedMaintenanceRecord>[] {
  return [
    {
      accessorKey: "title",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.maint_col_window")} />,
      cell: ({ row }) => (
        <div>
          <div className="text-xs font-medium text-foreground">{row.original.title}</div>
          <div className="text-[11px] font-mono text-muted-foreground">
            {row.original.targetAssetType} · {row.original.targetAssetCode}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "scheduledStart",
      header: t("inventory.maint_col_schedule"),
      cell: ({ row }) => (
        <div className="text-xs font-mono text-muted-foreground">
          {new Date(row.original.scheduledStart).toLocaleString()} → {new Date(row.original.scheduledEnd).toLocaleString()}
        </div>
      ),
    },
    {
      accessorKey: "estimatedAffectedCount",
      header: t("inventory.maint_col_impact"),
      cell: ({ row }) => <span className="text-xs font-mono">{row.original.estimatedAffectedCount}</span>,
    },
    {
      accessorKey: "status",
      header: t("inventory.outage_col_status"),
      cell: ({ row }) => <Badge variant="outline" className="text-[10px] font-medium">{row.original.status}</Badge>,
    },
    {
      id: "actions",
      header: () => <div className="text-right">{t("common.actions")}</div>,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1">
          {canManage && (
            <Button size="xs" variant="ghost" onClick={() => onDelete(row.original)} className="h-6 px-2 text-destructive hover:text-destructive">
              <Trash2 className="size-3" />
            </Button>
          )}
        </div>
      ),
    },
  ];
}

export function OutageRadarSlaPage() {
  const { projectId } = useParams({ strict: false }) as { projectId: string };
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canManage = canAccess("outage.manage") || canAccess("network.manage");
  const canBroadcast = canAccess("outage.broadcast") || canManage;

  const [activeTab, setActiveTab] = React.useState<"incidents" | "sla" | "maintenance">("incidents");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [compactView, setCompactView] = React.useState(false);
  const [slaPeriod, setSlaPeriod] = React.useState(() => new Date().toISOString().slice(0, 7));

  const [formMode, setFormMode] = React.useState<"simulate" | "declare" | null>(null);
  const [resolveTarget, setResolveTarget] = React.useState<OutageRecord | null>(null);
  const [waTarget, setWaTarget] = React.useState<OutageRecord | null>(null);
  const [maintModalOpen, setMaintModalOpen] = React.useState(false);
  const [deleteMaintTarget, setDeleteMaintTarget] = React.useState<PlannedMaintenanceRecord | null>(null);

  const { data: outagesPage, isLoading: loadingOutages, isFetching: fetchingOutages, refetch: refetchOutages } = useQuery<{ content?: OutageRecord[] }>({
    queryKey: ["project-outages", projectId],
    queryFn: () => apiClient<{ content?: OutageRecord[] }>(`/api/v1/network/outages?projectId=${encodeURIComponent(projectId)}&size=100`),
    staleTime: 15 * 1000,
  });

  const { data: slaSummary, isLoading: loadingSla, refetch: refetchSla } = useQuery<CorporateSlaSummary>({
    queryKey: ["project-sla-summary", projectId, slaPeriod],
    queryFn: () =>
      apiClient<CorporateSlaSummary>(
        `/api/v1/network/outages/sla-summary?projectId=${encodeURIComponent(projectId)}&period=${encodeURIComponent(slaPeriod)}`
      ),
    staleTime: 20 * 1000,
  });

  const { data: maintPage, isLoading: loadingMaint, refetch: refetchMaint } = useQuery<{ content?: PlannedMaintenanceRecord[] }>({
    queryKey: ["project-maintenances", projectId],
    queryFn: () => apiClient<{ content?: PlannedMaintenanceRecord[] }>(`/api/v1/network/outages/maintenances?projectId=${encodeURIComponent(projectId)}&size=100`),
    staleTime: 20 * 1000,
  });

  const outages = React.useMemo(() => outagesPage?.content || [], [outagesPage]);
  const maintenances = React.useMemo(() => maintPage?.content || [], [maintPage]);
  const slaItems = React.useMemo(() => slaSummary?.items || [], [slaSummary]);

  const declareMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiClient<OutageRecord>("/api/v1/network/outages", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      toast.success(t("inventory.outage_toast_created"));
      setFormMode(null);
      void queryClient.invalidateQueries({ queryKey: ["project-outages", projectId] });
      void queryClient.invalidateQueries({ queryKey: ["project-sla-summary", projectId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const resolveMutation = useMutation({
    mutationFn: ({ id, rca }: { id: string; rca: string }) =>
      apiClient<OutageRecord>(`/api/v1/network/outages/${id}/status`, {
        method: "PUT",
        body: JSON.stringify({ status: "RESOLVED", rootCauseSummary: rca }),
      }),
    onSuccess: () => {
      toast.success(t("inventory.outage_toast_resolved"));
      setResolveTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["project-outages", projectId] });
      void queryClient.invalidateQueries({ queryKey: ["project-sla-summary", projectId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const ticketMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient<OutageRecord>(`/api/v1/network/outages/${id}/create-ticket`, { method: "POST" }),
    onSuccess: () => {
      toast.success(t("inventory.outage_toast_ticket_created"));
      void queryClient.invalidateQueries({ queryKey: ["project-outages", projectId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const waBlastMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient<{ outage: OutageRecord; blastResult: { status: string; reason?: string; queuedCount: number } }>(
        `/api/v1/network/outages/${id}/broadcast-whatsapp`,
        { method: "POST" }
      ),
    onSuccess: (res) => {
      const st = res?.blastResult?.status;
      if (st === "QUEUED") {
        toast.success(t("inventory.outage_toast_wa_queued", { count: res.blastResult.queuedCount }));
      } else if (res?.blastResult?.reason === "NO_ACTIVE_ENTITLEMENT") {
        toast.warning(t("inventory.outage_toast_wa_no_entitlement"));
      } else {
        toast.info(t("inventory.outage_toast_wa_skipped"));
      }
      setWaTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["project-outages", projectId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const createMaintMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiClient<PlannedMaintenanceRecord>("/api/v1/network/outages/maintenances", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast.success(t("inventory.maint_toast_created"));
      setMaintModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["project-maintenances", projectId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMaintMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient<void>(`/api/v1/network/outages/maintenances/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success(t("inventory.maint_toast_deleted"));
      setDeleteMaintTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["project-maintenances", projectId] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const activeOutages = outages.filter((o) => o.status !== "RESOLVED");
  const totalActiveImpacted = activeOutages.reduce((acc, o) => acc + (o.affectedCustomersCount || 0), 0);
  const scheduledMaintCount = maintenances.filter((m) => m.status === "SCHEDULED" || m.status === "IN_PROGRESS").length;

  const filteredOutages = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return outages;
    return outages.filter((o) =>
      [o.title, o.rootAssetCode, o.rootAssetType, o.status, o.severity].join(" ").toLowerCase().includes(q)
    );
  }, [outages, searchQuery]);

  const filteredSla = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return slaItems;
    return slaItems.filter((s) =>
      [s.customerName, s.customerCode, s.contractNumber, s.planName, s.complianceStatus].join(" ").toLowerCase().includes(q)
    );
  }, [slaItems, searchQuery]);

  const filteredMaint = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return maintenances;
    return maintenances.filter((m) =>
      [m.title, m.targetAssetCode, m.targetAssetType, m.status].join(" ").toLowerCase().includes(q)
    );
  }, [maintenances, searchQuery]);

  const outageColumns = React.useMemo(
    () =>
      buildOutageColumns({
        t,
        canManage,
        canBroadcast,
        isCreatingTicket: ticketMutation.isPending,
        onCreateTicket: (id) => ticketMutation.mutate(id),
        onBroadcast: setWaTarget,
        onResolve: setResolveTarget,
      }),
    [t, canManage, canBroadcast, ticketMutation]
  );
  const slaColumns = React.useMemo(() => buildSlaColumns(t), [t]);
  const maintColumns = React.useMemo(() => buildMaintColumns(t, canManage, setDeleteMaintTarget), [t, canManage]);

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Radio className="size-5" />}
        title={t("inventory.outage_title")}
        description={t("inventory.outage_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("inventory.outage_kpi_active"), count: activeOutages.length },
          { label: t("inventory.outage_kpi_impacted"), count: totalActiveImpacted, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard title={t("inventory.outage_kpi_active")} value={String(activeOutages.length)} description={t("inventory.outage_kpi_active_sub")} icon={<AlertTriangle className="size-4" />} />
            <RichKpiCard title={t("inventory.outage_kpi_impacted")} value={String(totalActiveImpacted)} description={t("inventory.outage_kpi_impacted_sub")} icon={<Users className="size-4" />} />
            <RichKpiCard title={t("inventory.outage_kpi_sla_avg")} value={`${Number(slaSummary?.averageUptimePercent ?? 100).toFixed(2)}%`} description={`${slaSummary?.breachedSlaCount ?? 0} BREACHED · ${slaPeriod}`} icon={<ShieldCheck className="size-4" />} />
            <RichKpiCard title={t("inventory.outage_kpi_maint")} value={String(scheduledMaintCount)} description={t("inventory.outage_kpi_maint_sub")} icon={<CalendarClock className="size-4" />} />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("common.search")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
            onRefresh={() => { void refetchOutages(); void refetchSla(); void refetchMaint(); }}
            isRefreshing={fetchingOutages}
            filters={
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center rounded-md border border-border bg-muted/40 p-0.5">
                  {(["incidents", "sla", "maintenance"] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setActiveTab(tab)}
                      className={`h-6 rounded-sm px-2.5 text-xs font-medium transition-colors ${
                        activeTab === tab ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {tab === "incidents"
                        ? t("inventory.outage_tab_incidents")
                        : tab === "sla"
                          ? t("inventory.outage_tab_sla")
                          : t("inventory.outage_tab_maintenance")}
                    </button>
                  ))}
                </div>
                {activeTab === "sla" && (
                  <div className="w-40">
                    <MonthPicker value={slaPeriod} onChange={setSlaPeriod} />
                  </div>
                )}
              </div>
            }
            primaryAction={
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="outline" onClick={() => setFormMode("simulate")} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                  <Radio className="size-3.5" />
                  {t("inventory.outage_btn_simulate")}
                </Button>
                {canManage && activeTab !== "maintenance" && (
                  <Button size="sm" variant="destructive" onClick={() => setFormMode("declare")} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                    <Plus className="size-3.5" />
                    {t("inventory.outage_btn_declare")}
                  </Button>
                )}
                {canManage && activeTab === "maintenance" && (
                  <Button size="sm" onClick={() => setMaintModalOpen(true)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                    <Plus className="size-3.5" />
                    {t("inventory.outage_btn_schedule_maint")}
                  </Button>
                )}
              </div>
            }
          />
        }
      >
        {activeTab === "incidents" && (
          <DataTable columns={outageColumns} data={filteredOutages} isLoading={loadingOutages} density="compact" containerClassName="border-0 rounded-none shadow-none bg-transparent" />
        )}
        {activeTab === "sla" && (
          <DataTable columns={slaColumns} data={filteredSla} isLoading={loadingSla} density="compact" containerClassName="border-0 rounded-none shadow-none bg-transparent" />
        )}
        {activeTab === "maintenance" && (
          <DataTable columns={maintColumns} data={filteredMaint} isLoading={loadingMaint} density="compact" containerClassName="border-0 rounded-none shadow-none bg-transparent" />
        )}
      </EnterpriseCommandCenterShell>

      <OutageFormModal
        open={formMode !== null}
        onOpenChange={(o) => !o && setFormMode(null)}
        projectId={projectId}
        mode={formMode || "simulate"}
        isSubmitting={declareMutation.isPending}
        onDeclare={(payload) => declareMutation.mutate(payload)}
      />
      <ResolveOutageDialog
        outage={resolveTarget}
        onClose={() => setResolveTarget(null)}
        isSubmitting={resolveMutation.isPending}
        onConfirm={(id, rca) => resolveMutation.mutate({ id, rca })}
      />
      <ConfirmWaBlastDialog
        outage={waTarget}
        onClose={() => setWaTarget(null)}
        isSubmitting={waBlastMutation.isPending}
        onConfirm={(id) => waBlastMutation.mutate(id)}
      />
      <MaintenanceFormModal
        open={maintModalOpen}
        onOpenChange={setMaintModalOpen}
        projectId={projectId}
        isSubmitting={createMaintMutation.isPending}
        onSubmit={(payload) => createMaintMutation.mutate(payload)}
      />
      <DeleteMaintenanceDialog
        item={deleteMaintTarget}
        onClose={() => setDeleteMaintTarget(null)}
        isSubmitting={deleteMaintMutation.isPending}
        onConfirm={(id) => deleteMaintMutation.mutate(id)}
      />
    </>
  );
}
