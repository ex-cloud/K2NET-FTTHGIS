import * as React from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  RichKpiCard,
  EnterpriseToolbar,
  DataTable,
  Button,
  MonthPicker,
} from "@k2net/ui";
import { Radio, AlertTriangle, Users, ShieldCheck, CalendarClock, Plus } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import {
  OutageFormModal,
  ResolveOutageDialog,
  ConfirmWaBlastDialog,
  type OutageRecord,
  type PlannedMaintenanceRecord,
} from "./OutageModals";
import { OutageDetailModal, MaintenanceFormModal, DeleteMaintenanceDialog } from "./OutageMaintenanceModals";
import { buildOutageColumns, buildSlaColumns, buildMaintColumns, type SlaItem } from "./outage-columns";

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

export function OutageRadarSlaPage() {
  const { projectId } = useParams({ strict: false }) as { projectId: string };
  const navigate = useNavigate();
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
  const [detailTarget, setDetailTarget] = React.useState<OutageRecord | null>(null);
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

  const updateMaintStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiClient<PlannedMaintenanceRecord>(`/api/v1/network/outages/maintenances/${id}/status`, {
        method: "PUT",
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      toast.success(t("inventory.maint_toast_updated"));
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

  const openTickets = React.useCallback(() => {
    void navigate({ to: "/project/$projectId/issues/tickets", params: { projectId } });
  }, [navigate, projectId]);

  const outageColumns = React.useMemo(
    () =>
      buildOutageColumns({
        t,
        canManage,
        canBroadcast,
        isCreatingTicket: ticketMutation.isPending,
        onViewDetail: setDetailTarget,
        onOpenTickets: openTickets,
        onCreateTicket: (id) => ticketMutation.mutate(id),
        onBroadcast: setWaTarget,
        onResolve: setResolveTarget,
      }),
    [t, canManage, canBroadcast, ticketMutation, openTickets]
  );
  const slaColumns = React.useMemo(() => buildSlaColumns(t), [t]);
  const maintColumns = React.useMemo(
    () =>
      buildMaintColumns({
        t,
        canManage,
        isUpdating: updateMaintStatusMutation.isPending,
        onUpdateStatus: (id, status) => updateMaintStatusMutation.mutate({ id, status }),
        onDelete: setDeleteMaintTarget,
      }),
    [t, canManage, updateMaintStatusMutation]
  );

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
      <OutageDetailModal
        outage={detailTarget}
        onClose={() => setDetailTarget(null)}
        onOpenTickets={openTickets}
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
