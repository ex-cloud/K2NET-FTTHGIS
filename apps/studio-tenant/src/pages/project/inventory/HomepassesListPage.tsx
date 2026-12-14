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
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Home,
  Pencil,
  Plus,
  SearchCheck,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { useTenantInfo } from "../../../hooks/useTenantInfo";
import { useTenantSubscription } from "../../../hooks/useTenantSubscription";
import { ConfirmDeleteOspDialog } from "./PoleModals";
import {
  FeasibilityCheckModal,
  HomepassFormModal,
  type HomepassRecord,
} from "./HomepassModals";

interface HomepassSummary {
  totalHomepasses: number;
  coveredCount: number;
  leadCount: number;
  surveyedCount: number;
  convertedCount: number;
  activeSubscribers: number;
  takeUpRatePct: number;
  maxHomepassesQuota: number;
  usedHomepassesOrg: number;
  hasCoverageWidgetFeature: boolean;
}

interface HomepassColumnHandlers {
  t: ReturnType<typeof useTranslation>["t"];
  canFeasibility: boolean;
  canManage: boolean;
  isDispatching: boolean;
  onDispatch: (id: string) => void;
  onEdit: (item: HomepassRecord) => void;
  onDelete: (item: HomepassRecord) => void;
}

function buildHomepassColumns(h: HomepassColumnHandlers): ColumnDef<HomepassRecord>[] {
  return [
    {
      accessorKey: "code",
      header: ({ column }) => <DataTableColumnHeader column={column} title={h.t("inventory.homepass_col_premise")} />,
      cell: ({ row }) => (
        <div>
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-foreground">{row.original.code}</span>
            <Badge variant="outline" className="text-[10px] font-mono">{row.original.buildingType}</Badge>
          </div>
          <div className="text-[11px] text-muted-foreground truncate max-w-[230px]">{row.original.address}</div>
        </div>
      ),
    },
    {
      id: "nearestOdp",
      header: () => <span>{h.t("inventory.homepass_col_odp")}</span>,
      cell: ({ row }) => {
        const dropText = row.original.estimatedDropMeters != null ? ` · ${Math.round(row.original.estimatedDropMeters)}m` : "";
        return (
          <span className="font-mono text-xs text-foreground">
            {row.original.nearestOdpCode || "—"}{dropText}
          </span>
        );
      },
    },
    {
      accessorKey: "estimatedRxDbm",
      header: () => <span>{h.t("inventory.homepass_col_budget")}</span>,
      cell: ({ row }) => (
        <span className="font-mono text-xs text-foreground">
          {row.original.estimatedRxDbm != null ? `${row.original.estimatedRxDbm.toFixed(2)} dBm` : "—"}
        </span>
      ),
    },
    {
      id: "lead",
      header: () => <span>{h.t("inventory.homepass_col_lead")}</span>,
      cell: ({ row }) => {
        const leadText = row.original.leadName ? `${row.original.leadName} (${row.original.leadPhone || "-"})` : "—";
        return <span className="text-xs text-muted-foreground">{leadText}</span>;
      },
    },
    {
      accessorKey: "status",
      header: () => <span>{h.t("common.status")}</span>,
      cell: ({ row }) => <Badge variant="secondary" className="text-[10px] font-mono">{row.original.status}</Badge>,
    },
    {
      id: "actions",
      header: () => <div className="text-right">{h.t("common.actions")}</div>,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1">
          {h.canFeasibility && row.original.status !== "CONVERTED" && (
            <Button
              size="xs"
              variant="outline"
              disabled={h.isDispatching}
              onClick={() => h.onDispatch(row.original.id)}
              className="h-6 px-2 text-[11px] gap-1"
            >
              <ClipboardCheck className="size-3" />
              {h.t("inventory.homepass_dispatch_psb")}
            </Button>
          )}
          {h.canManage && (
            <>
              <Button size="xs" variant="ghost" onClick={() => h.onEdit(row.original)}>
                <Pencil className="size-3" />
              </Button>
              <Button size="xs" variant="ghost" className="text-destructive" onClick={() => h.onDelete(row.original)}>
                <Trash2 className="size-3" />
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];
}

function HomepassKpiCards({
  t,
  isLoading,
  summary,
  fallbackCount,
}: {
  t: ReturnType<typeof useTranslation>["t"];
  isLoading: boolean;
  summary: HomepassSummary | undefined;
  fallbackCount: number;
}) {
  const totalValue = isLoading ? "..." : (summary?.totalHomepasses ?? fallbackCount);
  const coveredValue = isLoading ? "..." : (summary?.coveredCount ?? 0);
  const leadsValue = isLoading ? "..." : ((summary?.leadCount ?? 0) + (summary?.surveyedCount ?? 0));
  const takeupValue = isLoading ? "..." : `${summary?.takeUpRatePct ?? 0}%`;

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("inventory.homepass_kpi_total")}
        value={totalValue}
        description={t("inventory.homepass_kpi_total_sub", {
          used: summary?.usedHomepassesOrg ?? fallbackCount,
          max: summary?.maxHomepassesQuota ?? 2500,
        })}
        icon={<Home className="size-3.5" />}
      />
      <RichKpiCard
        title={t("inventory.homepass_kpi_covered")}
        value={coveredValue}
        description={t("inventory.homepass_kpi_covered_sub")}
        icon={<CheckCircle2 className="size-3.5" />}
      />
      <RichKpiCard
        title={t("inventory.homepass_kpi_leads")}
        value={leadsValue}
        description={t("inventory.homepass_kpi_leads_sub")}
        icon={<SearchCheck className="size-3.5" />}
      />
      <RichKpiCard
        title={t("inventory.homepass_kpi_takeup")}
        value={takeupValue}
        description={t("inventory.homepass_kpi_takeup_sub", { subs: summary?.activeSubscribers ?? 0 })}
        icon={<TrendingUp className="size-3.5" />}
      />
    </EnterpriseKpiGrid>
  );
}

export function HomepassesListPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";
  const { slug } = useTenantInfo();
  const { canAccess } = usePermissions();
  const { canAccessCoverageWidget } = useTenantSubscription();
  const canManage = canAccess("network.osp.manage") || canAccess("network.manage");
  const canFeasibility = canAccess("sales.feasibility.check") || canManage;

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [feasibilityOpen, setFeasibilityOpen] = React.useState(false);
  const [editingItem, setEditingItem] = React.useState<HomepassRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<HomepassRecord | null>(null);

  const { data: pageData, isLoading, isFetching, refetch } = useQuery<{ content?: HomepassRecord[] }>({
    queryKey: ["project-homepasses", projectId],
    enabled: Boolean(projectId),
    queryFn: () =>
      apiClient<{ content?: HomepassRecord[] }>(
        `/api/v1/network/homepasses?size=200&projectId=${encodeURIComponent(projectId)}`
      ),
    staleTime: 20 * 1000,
  });

  const { data: summary } = useQuery<HomepassSummary>({
    queryKey: ["project-homepasses-summary", projectId],
    enabled: Boolean(projectId),
    queryFn: () =>
      apiClient<HomepassSummary>(`/api/v1/network/homepasses/summary?projectId=${encodeURIComponent(projectId)}`),
    staleTime: 20 * 1000,
  });

  const homepasses = React.useMemo(() => pageData?.content || [], [pageData]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["project-homepasses", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["project-homepasses-summary", projectId] });
  };

  const saveMutation = useMutation({
    mutationFn: ({ payload, editId }: { payload: Record<string, unknown>; editId?: string }) =>
      editId
        ? apiClient(`/api/v1/network/homepasses/${editId}`, { method: "PUT", body: JSON.stringify(payload) })
        : apiClient("/api/v1/network/homepasses", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: (_, vars) => {
      setModalOpen(false);
      setEditingItem(null);
      toast.success(vars.editId ? t("inventory.homepass_updated") : t("inventory.homepass_created"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient(`/api/v1/network/homepasses/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeleteTarget(null);
      toast.success(t("inventory.homepass_deleted"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const dispatchMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient<{ obsidianRef?: string }>(`/api/v1/network/homepasses/${id}/dispatch-psb`, { method: "POST" }),
    onSuccess: (res) => {
      toast.success(t("inventory.homepass_psb_dispatched", { ref: res.obsidianRef || "" }));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const filtered = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return homepasses.filter((h) => {
      const matchesQ =
        !q ||
        h.code.toLowerCase().includes(q) ||
        h.address.toLowerCase().includes(q) ||
        (h.leadName || "").toLowerCase().includes(q);
      const matchesStatus = statusFilter === "ALL" || h.status === statusFilter;
      return matchesQ && matchesStatus;
    });
  }, [homepasses, searchQuery, statusFilter]);

  const columns = React.useMemo(
    () =>
      buildHomepassColumns({
        t,
        canFeasibility,
        canManage,
        isDispatching: dispatchMutation.isPending,
        onDispatch: (id) => dispatchMutation.mutate(id),
        onEdit: (item) => {
          setEditingItem(item);
          setModalOpen(true);
        },
        onDelete: (item) => setDeleteTarget(item),
      }),
    [canFeasibility, canManage, dispatchMutation, t]
  );

  const widgetUnlocked = Boolean(summary?.hasCoverageWidgetFeature || canAccessCoverageWidget);
  const totalChipCount = summary?.totalHomepasses ?? homepasses.length;
  const leadsChipCount = (summary?.leadCount ?? 0) + (summary?.surveyedCount ?? 0);

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Home className="size-5" />}
        title={t("inventory.homepass_title")}
        description={t("inventory.homepass_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("inventory.homepass_kpi_total"), count: totalChipCount },
          { label: t("inventory.homepass_kpi_leads"), count: leadsChipCount, variant: "muted" },
        ]}
        kpiGrid={
          <HomepassKpiCards t={t} isLoading={isLoading} summary={summary} fallbackCount={homepasses.length} />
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
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-7 w-[140px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL" className="text-xs">{t("common.all")}</SelectItem>
                  <SelectItem value="COVERED" className="text-xs">COVERED</SelectItem>
                  <SelectItem value="UNCOVERED" className="text-xs">UNCOVERED</SelectItem>
                  <SelectItem value="LEAD" className="text-xs">LEAD</SelectItem>
                  <SelectItem value="SURVEYED" className="text-xs">SURVEYED</SelectItem>
                  <SelectItem value="CONVERTED" className="text-xs">CONVERTED</SelectItem>
                </SelectContent>
              </Select>
            }
            secondaryActions={
              <div className="flex items-center gap-1.5">
                {widgetUnlocked && slug && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => window.open(`/coverage-check/${encodeURIComponent(slug)}`, "_blank", "noopener,noreferrer")}
                    className="h-7 px-2.5 text-xs font-medium gap-1.5"
                  >
                    <ExternalLink className="size-3.5" />
                    {t("inventory.homepass_public_widget_cta")}
                  </Button>
                )}
                {canFeasibility && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setFeasibilityOpen(true)}
                    className="h-7 px-2.5 text-xs font-medium gap-1.5"
                  >
                    <SearchCheck className="size-3.5" />
                    {t("inventory.homepass_feasibility_btn")}
                  </Button>
                )}
              </div>
            }
            primaryAction={
              canManage ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingItem(null);
                    setModalOpen(true);
                  }}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5"
                >
                  <Plus className="size-3.5" />
                  {t("inventory.homepass_add_btn")}
                </Button>
              ) : undefined
            }
          />
        }
      >
        <DataTable
          columns={columns}
          data={filtered}
          isLoading={isLoading}
          density="compact"
          showPagination={filtered.length > 15}
          pageSize={15}
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
          emptyState={{
            icon: <Home className="size-6 text-muted-foreground" />,
            title: t("common.no_results"),
            description: t("inventory.homepass_subtitle"),
          }}
        />
      </EnterpriseCommandCenterShell>

      <HomepassFormModal
        open={modalOpen}
        onOpenChange={(o) => {
          setModalOpen(o);
          if (!o) setEditingItem(null);
        }}
        projectId={projectId}
        editingItem={editingItem}
        isSubmitting={saveMutation.isPending}
        onSubmit={(payload, editId) => saveMutation.mutate({ payload, editId })}
      />

      <FeasibilityCheckModal
        open={feasibilityOpen}
        onOpenChange={setFeasibilityOpen}
        projectId={projectId}
        onSaved={invalidateAll}
      />

      <ConfirmDeleteOspDialog
        open={Boolean(deleteTarget)}
        title={t("inventory.delete_confirm_title")}
        description={t("inventory.delete_confirm_desc", { code: deleteTarget?.code || "" })}
        isDeleting={deleteMutation.isPending}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </>
  );
}
