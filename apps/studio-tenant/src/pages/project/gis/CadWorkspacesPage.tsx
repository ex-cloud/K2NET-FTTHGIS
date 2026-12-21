import * as React from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  RichKpiCard,
  EnterpriseToolbar,
  PageHeaderTabs,
  DataTable,
  DataTableColumnHeader,
  TierQuotaGuard,
  Badge,
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ColumnDef,
} from "@k2net/ui";
import {
  Compass,
  FolderKanban,
  FileEdit,
  CheckCircle2,
  Wallet,
  ExternalLink,
  Copy,
  Pencil,
  Trash2,
  Send,
  Archive,
  RotateCcw,
  Lock,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import { ensureSudoElevation, fetchCadSudoPolicy } from "../../../lib/sudo-guard";
import { usePermissions } from "../../../hooks/use-permissions";
import { useTenantSubscription } from "../../../hooks/useTenantSubscription";
import { CadWorkspaceWizardModal } from "../../../components/gis/cad/CadWorkspaceWizardModal";
import { AiFtthPlannerModal } from "../../../components/gis/cad/AiFtthPlannerModal";
import {
  AiFtthPlannerHistoryPanel,
  CadWorkspacesPrimaryActions,
} from "../../../components/gis/cad/AiFtthPlannerHistoryPanel";
import { useAiFtthDesigner } from "../../../components/gis/cad/useAiFtthDesigner";
import {
  ArchiveCadWorkspaceDialog,
  DeleteCadWorkspaceGuardDialog,
  isWorkspaceLocked,
  UnlockCadWorkspaceDialog,
} from "../../../components/gis/cad/CadGovernanceModals";
import type { CadWorkspaceRecord } from "../../../components/gis/cad/cad-types";

const STATUS_FILTERS = ["ALL", "DRAFT", "IN_REVIEW", "APPROVED", "COMMITTED", "AS_BUILT", "ARCHIVED"] as const;
const STAGE_FILTERS = ["ALL", "HLD", "LLD", "AS_BUILT", "EXPANSION"] as const;

type TranslateFn = ReturnType<typeof useTranslation>["t"];

function formatIdr(v: number): string {
  return `IDR ${Math.round(v || 0).toLocaleString("en-US")}`;
}

function statusBadgeVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (status === "COMMITTED" || status === "AS_BUILT") return "secondary";
  if (status === "APPROVED") return "default";
  if (status === "ARCHIVED") return "destructive";
  return "outline";
}

function buildWorkspaceColumns({
  t,
  canManage,
  onOpenStudio,
  onTransition,
  onEdit,
  onClone,
  onArchive,
  onUnlock,
  onDelete,
}: {
  t: TranslateFn;
  canManage: boolean;
  onOpenStudio: (ws: CadWorkspaceRecord) => void;
  onTransition: (id: string, status: string) => void;
  onEdit: (ws: CadWorkspaceRecord) => void;
  onClone: (ws: CadWorkspaceRecord) => void;
  onArchive: (ws: CadWorkspaceRecord) => void;
  onUnlock: (ws: CadWorkspaceRecord) => void;
  onDelete: (ws: CadWorkspaceRecord) => void;
}): ColumnDef<CadWorkspaceRecord>[] {
  return [
    {
      accessorKey: "code",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("gis.cad_ws_col_design")} />,
      cell: ({ row }) => (
        <div>
          <div className="text-xs font-medium text-foreground">{row.original.name}</div>
          <div className="text-[11px] font-mono text-muted-foreground">{row.original.code}</div>
        </div>
      ),
    },
    {
      accessorKey: "designStage",
      header: t("gis.cad_ws_col_survey"),
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <Badge variant="outline" className="text-[10px] font-medium font-mono">{row.original.designStage}</Badge>
          <div className="text-[11px] text-muted-foreground">
            {row.original.surveyorName || "—"}{row.original.surveyDate ? ` · ${row.original.surveyDate}` : ""}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "targetPopCode",
      header: t("gis.cad_ws_col_scope"),
      cell: ({ row }) => (
        <div className="text-[11px] font-mono text-muted-foreground space-y-0.5">
          <div>
            POP: {row.original.targetPopCode || "—"} · OLT: {row.original.targetOltCode || "—"}
          </div>
          <div>
            {row.original.defaultBasemap} · ODP {row.original.odpCoverageRadiusM}m
          </div>
        </div>
      ),
    },
    {
      accessorKey: "plannedLengthMeters",
      header: t("gis.cad_ws_col_metrics"),
      cell: ({ row }) => {
        const w = row.original;
        const km = ((w.plannedLengthMeters || 0) / 1000).toFixed(2);
        return (
          <div className="text-[11px] font-mono space-y-0.5">
            <div className="text-foreground">
              {w.status === "COMMITTED" || w.status === "AS_BUILT"
                ? `${w.committedAssetsCount} committed assets`
                : `${w.plannedNodesCount} nodes · ${w.plannedCablesCount} cables (${km} km)`}
            </div>
            <div className="text-muted-foreground">{formatIdr(w.estimatedBoqIdr)}</div>
          </div>
        );
      },
    },
    {
      accessorKey: "status",
      header: t("gis.cad_ws_col_status"),
      cell: ({ row }) => {
        const locked = isWorkspaceLocked(row.original.status);
        return (
          <div className="space-y-0.5">
            <Badge variant={statusBadgeVariant(row.original.status)} className="text-[10px] font-medium font-mono inline-flex items-center gap-1">
              {locked && <Lock className="size-2.5" />}
              {row.original.status}
            </Badge>
            {row.original.status === "APPROVED" && (
              <div className="text-[10px] text-primary font-medium">
                {t("gis.cad_ws_approved_not_live")}
              </div>
            )}
            {row.original.committedAt && (
              <div className="text-[10px] font-mono text-muted-foreground">
                {new Date(row.original.committedAt).toLocaleDateString()}
              </div>
            )}
          </div>
        );
      },
    },
    {
      id: "actions",
      header: () => <div className="text-right">{t("common.actions")}</div>,
      cell: ({ row }) => {
        const w = row.original;
        const locked = isWorkspaceLocked(w.status);
        const isArchivedCommitted = w.status === "ARCHIVED" && Boolean(w.committedAt);
        return (
          <div className="flex items-center justify-end gap-1">
            <Button
              size="xs"
              variant={locked ? "outline" : "default"}
              disabled={w.status === "ARCHIVED"}
              onClick={() => onOpenStudio(w)}
              className="h-6 px-2 text-[11px] font-medium gap-1"
            >
              {locked ? <Lock className="size-3" /> : <ExternalLink className="size-3" />}
              {locked ? t("gis.cad_ws_btn_view") : t("gis.cad_ws_btn_open")}
            </Button>
            {canManage && w.status === "DRAFT" && (
              <Button size="xs" variant="outline" onClick={() => onTransition(w.id, "IN_REVIEW")} title={t("gis.cad_ws_status_submit")} className="h-6 px-2 text-[11px] gap-1">
                <Send className="size-3" />
              </Button>
            )}
            {canManage && w.status === "IN_REVIEW" && (
              <>
                <Button size="xs" variant="ghost" onClick={() => onTransition(w.id, "DRAFT")} title={t("gis.cad_ws_btn_return_draft")} className="h-6 px-1.5">
                  <RotateCcw className="size-3" />
                </Button>
                <Button size="xs" variant="outline" onClick={() => onTransition(w.id, "APPROVED")} title={t("gis.cad_ws_status_approve")} className="h-6 px-2 text-[11px] gap-1">
                  <CheckCircle2 className="size-3" />
                </Button>
              </>
            )}
            {canManage && (
              <>
                <Button size="xs" variant="ghost" onClick={() => onClone(w)} title={t("gis.cad_ws_btn_clone")} className="h-6 px-1.5">
                  <Copy className="size-3" />
                </Button>
                {locked && (
                  <Button size="xs" variant="ghost" onClick={() => onUnlock(w)} title={t("gis.cad_ws_btn_unlock")} className="h-6 px-1.5">
                    <Unlock className="size-3" />
                  </Button>
                )}
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => onEdit(w)}
                  title={locked ? t("gis.cad_ws_edit_locked_hint") : t("common.edit")}
                  className="h-6 px-1.5"
                >
                  {locked ? <Lock className="size-3 text-muted-foreground" /> : <Pencil className="size-3" />}
                </Button>
                {w.status !== "ARCHIVED" ? (
                  <Button size="xs" variant="ghost" onClick={() => onArchive(w)} title={t("gis.cad_ws_status_archive")} className="h-6 px-1.5">
                    <Archive className="size-3" />
                  </Button>
                ) : isArchivedCommitted ? (
                  <Button size="xs" variant="outline" onClick={() => onUnlock(w)} title={t("gis.cad_ws_btn_unlock")} className="h-6 px-2 text-[11px] font-medium gap-1">
                    <Unlock className="size-3" />
                    {t("gis.cad_ws_status_reopen")}
                  </Button>
                ) : (
                  <Button size="xs" variant="outline" onClick={() => onTransition(w.id, "DRAFT")} title={t("gis.cad_ws_status_reopen")} className="h-6 px-2 text-[11px] font-medium gap-1">
                    <RotateCcw className="size-3" />
                    {t("gis.cad_ws_status_reopen")}
                  </Button>
                )}
                <Button size="xs" variant="ghost" onClick={() => onDelete(w)} title={t("common.delete")} className="h-6 px-1.5 text-destructive hover:text-destructive">
                  <Trash2 className="size-3" />
                </Button>
              </>
            )}
          </div>
        );
      },
    },
  ];
}

export function CadWorkspacesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { projectId } = useParams({ strict: false }) as { projectId: string };
  const { canAccess } = usePermissions();
  const canManage = canAccess("network.manage");
  const { canAccessCadBuilder, tier } = useTenantSubscription();

  const [activeTab, setActiveTab] = React.useState<"workspaces" | "ai_planner">("workspaces");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [stageFilter, setStageFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const aiDesigner = useAiFtthDesigner(projectId, canAccessCadBuilder);

  const [wizardOpen, setWizardOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<CadWorkspaceRecord | null>(null);
  const [cloning, setCloning] = React.useState<CadWorkspaceRecord | null>(null);
  const [archiveTarget, setArchiveTarget] = React.useState<CadWorkspaceRecord | null>(null);
  const [unlockTarget, setUnlockTarget] = React.useState<CadWorkspaceRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<CadWorkspaceRecord | null>(null);

  const { data: summary } = useQuery<{
    totalWorkspaces: number;
    activeDrafts: number;
    committedPlans: number;
    totalPlannedLengthMeters: number;
    totalEstimatedBoqIdr: number;
    totalCommittedAssets: number;
  }>({
    queryKey: ["cad-workspaces-summary", projectId],
    queryFn: () => apiClient(`/api/v1/network/cad/workspaces/summary?projectId=${encodeURIComponent(projectId)}`),
    enabled: Boolean(projectId) && canAccessCadBuilder,
    staleTime: 15 * 1000,
  });

  const { data: pageData, isLoading, isFetching, refetch } = useQuery<{ content?: CadWorkspaceRecord[] }>({
    queryKey: ["cad-workspaces", projectId, statusFilter, stageFilter, searchQuery],
    queryFn: () => {
      const qs = new URLSearchParams({ projectId, size: "100" });
      if (statusFilter !== "ALL") qs.set("status", statusFilter);
      if (stageFilter !== "ALL") qs.set("designStage", stageFilter);
      if (searchQuery.trim()) qs.set("search", searchQuery.trim());
      return apiClient(`/api/v1/network/cad/workspaces?${qs.toString()}`);
    },
    enabled: Boolean(projectId) && canAccessCadBuilder,
    staleTime: 15 * 1000,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["cad-workspaces-summary", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["cad-workspaces", projectId] });
  };

  const openStudio = React.useCallback(
    (ws: CadWorkspaceRecord) => {
      void navigate({
        to: "/project/$projectId/infrastructure/canvas/$workspaceId",
        params: { projectId, workspaceId: ws.id },
      });
    },
    [navigate, projectId]
  );

  const saveMutation = useMutation({
    mutationFn: async ({ payload }: { payload: Record<string, unknown>; launch: boolean }) => {
      if (editing) {
        const locked = isWorkspaceLocked(editing.status);
        if (locked) {
          const policy = await fetchCadSudoPolicy();
          const ok = await ensureSudoElevation("cad.workspace.edit_locked", {
            strictNoGrace: policy.sudoStrictNoGrace,
            required: policy.sudoRequireCadLock,
          });
          if (!ok) return null;
        }
        return apiClient<CadWorkspaceRecord>(
          locked
            ? `/api/v1/network/cad/workspaces/${editing.id}/locked-metadata`
            : `/api/v1/network/cad/workspaces/${editing.id}`,
          { method: "PUT", body: JSON.stringify(payload) }
        );
      }
      if (cloning) {
        return apiClient<CadWorkspaceRecord>(`/api/v1/network/cad/workspaces/${cloning.id}/clone`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }
      return apiClient<CadWorkspaceRecord>("/api/v1/network/cad/workspaces", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (res, vars) => {
      if (!res) return;
      toast.success(editing ? t("gis.cad_ws_toast_updated") : cloning ? t("gis.cad_ws_toast_cloned") : t("gis.cad_ws_toast_created"));
      setWizardOpen(false);
      setEditing(null);
      setCloning(null);
      invalidateAll();
      if (vars.launch && res?.id) {
        openStudio(res);
      }
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const transitionMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiClient<CadWorkspaceRecord>(`/api/v1/network/cad/workspaces/${id}/status`, {
        method: "PUT",
        body: JSON.stringify({ status }),
      }),
    onSuccess: (res) => {
      toast.success(t("gis.cad_ws_toast_status", { status: res.status }));
      setArchiveTarget(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const unlockMutation = useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const policy = await fetchCadSudoPolicy();
      const ok = await ensureSudoElevation("cad.workspace.unlock", {
        strictNoGrace: policy.sudoStrictNoGrace,
        required: policy.sudoRequireCadLock,
      });
      if (!ok) return null;
      return apiClient<CadWorkspaceRecord>(`/api/v1/network/cad/workspaces/${id}/unlock`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
    },
    onSuccess: (res) => {
      if (!res) return;
      toast.success(t("gis.cad_ws_toast_unlocked"));
      setUnlockTarget(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (ws: CadWorkspaceRecord) => {
      const locked = isWorkspaceLocked(ws.status);
      if (locked) {
        const policy = await fetchCadSudoPolicy();
        const ok = await ensureSudoElevation("cad.workspace.force_delete", {
          strictNoGrace: policy.sudoStrictNoGrace,
          required: policy.sudoRequireCadLock,
        });
        if (!ok) return false;
      }
      await apiClient<void>(
        locked
          ? `/api/v1/network/cad/workspaces/${ws.id}/force`
          : `/api/v1/network/cad/workspaces/${ws.id}`,
        { method: "DELETE" }
      );
      return true;
    },
    onSuccess: (deleted) => {
      if (!deleted) return;
      toast.success(t("gis.cad_ws_toast_deleted"));
      setDeleteTarget(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const rows = pageData?.content || [];
  const totalKm = (((summary?.totalPlannedLengthMeters ?? 0) as number) / 1000).toFixed(2);

  const columns = React.useMemo(
    () =>
      buildWorkspaceColumns({
        t,
        canManage,
        onOpenStudio: openStudio,
        onTransition: (id, status) => transitionMutation.mutate({ id, status }),
        onEdit: (ws) => {
          setCloning(null);
          setEditing(ws);
          setWizardOpen(true);
        },
        onClone: (ws) => {
          setEditing(null);
          setCloning(ws);
          setWizardOpen(true);
        },
        onArchive: (ws) => setArchiveTarget(ws),
        onUnlock: (ws) => setUnlockTarget(ws),
        onDelete: (ws) => setDeleteTarget(ws),
      }),
    [t, canManage, openStudio, transitionMutation]
  );

  return (
    <TierQuotaGuard
      featureName={t("gis.cad_ws_title")}
      featureDescription={t("billing.upgrade_prompt")}
      isAllowed={canAccessCadBuilder}
      requiredTier="pro"
      currentTier={tier}
      onUpgradeClick={() => void navigate({ to: "/billing/plans" })}
      className="flex-1 flex flex-col min-h-0"
    >
      <EnterpriseCommandCenterShell
        icon={<Compass className="size-5" />}
        title={t("gis.cad_ws_title")}
        description={t("gis.cad_ws_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("gis.cad_ws_kpi_active"), count: summary?.activeDrafts ?? 0 },
          { label: t("gis.cad_ws_kpi_committed"), count: summary?.committedPlans ?? 0, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard title={t("gis.cad_ws_kpi_total")} value={String(summary?.totalWorkspaces ?? rows.length)} description={t("gis.cad_ws_kpi_total_sub")} icon={<FolderKanban className="size-4" />} />
            <RichKpiCard title={t("gis.cad_ws_kpi_active")} value={String(summary?.activeDrafts ?? 0)} description={t("gis.cad_ws_kpi_active_sub")} icon={<FileEdit className="size-4" />} />
            <RichKpiCard title={t("gis.cad_ws_kpi_committed")} value={String(summary?.committedPlans ?? 0)} description={t("gis.cad_ws_kpi_committed_sub", { assets: summary?.totalCommittedAssets ?? 0 })} icon={<CheckCircle2 className="size-4" />} />
            <RichKpiCard title={t("gis.cad_ws_kpi_boq")} value={formatIdr(summary?.totalEstimatedBoqIdr ?? 0)} description={t("gis.cad_ws_kpi_boq_sub", { km: totalKm })} icon={<Wallet className="size-4" />} />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <div className="space-y-3">
            <PageHeaderTabs
              activeTab={activeTab}
              onTabChange={(tab) => setActiveTab(tab)}
              tabs={[
                { id: "workspaces" as const, label: t("gis.ai_planner_tab_workspaces"), count: rows.length },
                { id: "ai_planner" as const, label: t("gis.ai_planner_tab_runs"), count: aiDesigner.runs.length },
              ]}
            />
            <EnterpriseToolbar
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder={t("common.search")}
              compactView={compactView}
              onToggleCompactView={() => setCompactView((v) => !v)}
              onRefresh={() => {
                void refetch();
                void aiDesigner.refetchRuns();
              }}
              isRefreshing={isFetching}
              filters={
                activeTab === "workspaces" ? (
                  <div className="flex items-center gap-1.5">
                    <Select value={statusFilter} onValueChange={setStatusFilter}>
                      <SelectTrigger className="h-7 w-36 text-xs font-mono"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {STATUS_FILTERS.map((s) => <SelectItem key={s} value={s} className="text-xs font-mono">{s}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Select value={stageFilter} onValueChange={setStageFilter}>
                      <SelectTrigger className="h-7 w-32 text-xs font-mono"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {STAGE_FILTERS.map((s) => <SelectItem key={s} value={s} className="text-xs font-mono">{s}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                ) : undefined
              }
              primaryAction={
                canManage ? (
                  <CadWorkspacesPrimaryActions
                    activeTab={activeTab}
                    onLaunchAiPlanner={aiDesigner.launchNewWizard}
                    onNewWorkspace={() => {
                      setEditing(null);
                      setCloning(null);
                      setWizardOpen(true);
                    }}
                  />
                ) : undefined
              }
            />
          </div>
        }
      >
        {activeTab === "workspaces" ? (
          <DataTable columns={columns} data={rows} isLoading={isLoading} density="compact" containerClassName="border-0 rounded-none shadow-none bg-transparent" />
        ) : (
          <AiFtthPlannerHistoryPanel
            context={aiDesigner.context}
            runs={aiDesigner.runs}
            isLoading={aiDesigner.isLoadingRuns}
            canManage={canManage}
            onInspectRun={(id) => void aiDesigner.inspectRun(id)}
            onOpenCadDraft={aiDesigner.openInCadDraft}
            onOpenLinkedWorkspace={(workspaceId) =>
              void navigate({
                to: "/project/$projectId/infrastructure/canvas/$workspaceId",
                params: { projectId, workspaceId },
              })
            }
            onDeleteRun={aiDesigner.deleteRun}
            isDeletingRun={aiDesigner.isDeleting}
            onLaunchWizard={aiDesigner.launchNewWizard}
          />
        )}
      </EnterpriseCommandCenterShell>

      <AiFtthPlannerModal
        open={aiDesigner.plannerModalOpen}
        onOpenChange={aiDesigner.setPlannerModalOpen}
        context={aiDesigner.context}
        initialResult={aiDesigner.selectedRunDetail}
        isRunning={aiDesigner.isRunning}
        isOpeningCad={aiDesigner.isOpeningCad}
        onRun={aiDesigner.runSimulation}
        onOpenCadDraft={aiDesigner.openInCadDraft}
      />

      <CadWorkspaceWizardModal
        open={wizardOpen}
        onOpenChange={(o) => { setWizardOpen(o); if (!o) { setEditing(null); setCloning(null); } }}
        projectId={projectId}
        editing={editing}
        cloning={cloning}
        isSubmitting={saveMutation.isPending}
        onSubmit={(payload, launch) => saveMutation.mutate({ payload, launch })}
      />
      <ArchiveCadWorkspaceDialog
        workspace={archiveTarget}
        onClose={() => setArchiveTarget(null)}
        isSubmitting={transitionMutation.isPending}
        onConfirm={(id) => transitionMutation.mutate({ id, status: "ARCHIVED" })}
      />
      <UnlockCadWorkspaceDialog
        workspace={unlockTarget}
        onClose={() => setUnlockTarget(null)}
        isSubmitting={unlockMutation.isPending}
        onConfirm={(id, reason) => unlockMutation.mutate({ id, reason })}
      />
      <DeleteCadWorkspaceGuardDialog
        workspace={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        isSubmitting={deleteMutation.isPending}
        onConfirm={(ws) => deleteMutation.mutate(ws)}
      />
    </TierQuotaGuard>
  );
}
