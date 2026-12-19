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
  PageHeaderTabs,
  RichKpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ColumnDef,
} from "@k2net/ui";
import {
  Cable,
  Download,
  FileText,
  Layers,
  Lock,
  Map as MapIcon,
  Pencil,
  Plus,
  Route,
  Trash2,
  Wallet,
} from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import { apiClient, getApiAuthToken, getImpersonationSessionId } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { useTenantInfo } from "../../../hooks/useTenantInfo";
import { WholesaleCoreMatrixPanel } from "./WholesaleCoreMatrixPanel";
import {
  WholesaleCoreAllocatorModal,
  WholesaleDeleteLeaseDialog,
  WholesaleLeaseFormModal,
} from "./WholesaleLeaseModals";
import { WholesaleRouteMapModal } from "./WholesaleRouteMapModal";
import {
  formatWholesaleIdr,
  getWholesaleStatusBadgeClass,
  type UpsertWholesaleLeaseInput,
  type WholesaleCableSummary,
  type WholesaleLease,
  type WholesaleSummary,
} from "./wholesale-types";

const STATUS_FILTERS = ["ALL", "ACTIVE", "DRAFT", "SUSPENDED", "TERMINATED", "EXPIRED"] as const;

async function downloadWholesaleMrrCsv(slug?: string | null): Promise<void> {
  const headers: Record<string, string> = {};
  if (slug) headers["X-Tenant-Slug"] = slug;
  const token = getApiAuthToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const impId = getImpersonationSessionId();
  if (impId) headers["X-Impersonation-Session-Id"] = impId;

  const res = await fetch("/api/v1/commercial/wholesale-leases/export-mrr", { method: "GET", headers });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  const disp = res.headers.get("Content-Disposition");
  const match = disp?.match(/filename="?([^";]+)"?/i);
  link.download = match?.[1] || `k2net-wholesale-mrr-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function buildLeaseColumns({
  t,
  canManage,
  onManageCores,
  onPreviewMap,
  onEdit,
  onDelete,
}: {
  t: (k: string, params?: Record<string, string | number>) => string;
  canManage: boolean;
  onManageCores: (lease: WholesaleLease) => void;
  onPreviewMap: (lease: WholesaleLease) => void;
  onEdit: (lease: WholesaleLease) => void;
  onDelete: (lease: WholesaleLease) => void;
}): ColumnDef<WholesaleLease>[] {
  return [
    {
      accessorKey: "contractNumber",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("gis.wholesale_col_contract")} />
      ),
      cell: ({ row }) => (
        <div className="space-y-0.5 max-w-[240px]">
          <div className="text-xs font-medium text-foreground truncate">{row.original.lesseeCompanyName}</div>
          <div className="text-[11px] font-mono text-muted-foreground">{row.original.contractNumber}</div>
        </div>
      ),
    },
    {
      accessorKey: "aEndLabel",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("gis.wholesale_col_route")} />
      ),
      cell: ({ row }) => (
        <div className="text-xs text-foreground truncate max-w-[200px]">
          {row.original.aEndLabel || "-"} {" -> "} {row.original.zEndLabel || "-"}
        </div>
      ),
    },
    {
      accessorKey: "leaseType",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("gis.wholesale_col_type")} />
      ),
      cell: ({ row }) => (
        <Badge variant="outline" className="text-[10px] font-mono">
          {row.original.leaseType}
        </Badge>
      ),
    },
    {
      accessorKey: "allocatedCoreCount",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("gis.wholesale_col_cores")} />
      ),
      cell: ({ row }) => (
        <div className="font-mono text-xs space-y-0.5">
          <div>{row.original.allocatedCoreCount} cores</div>
          <div className="text-[11px] text-muted-foreground">{row.original.leasedSpanKm.toFixed(2)} km</div>
        </div>
      ),
    },
    {
      accessorKey: "monthlyRecurringIdr",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("gis.wholesale_col_mrr")} />
      ),
      cell: ({ row }) => (
        <div className="font-mono text-xs space-y-0.5">
          <div>{formatWholesaleIdr(row.original.monthlyRecurringIdr)}</div>
          <div className="text-[11px] text-muted-foreground">SLA {row.original.slaAvailabilityPct}%</div>
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("gis.wholesale_col_status")} />
      ),
      cell: ({ row }) => (
        <Badge
          variant="outline"
          className={`text-[10px] font-mono ${getWholesaleStatusBadgeClass(row.original.status)}`}
        >
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: () => <div className="text-right text-xs">{t("gis.wholesale_col_actions")}</div>,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1">
          {canManage && (
            <ActionTooltip
              label={t("gis.wholesale_alloc_title", { contract: row.original.contractNumber })}
              enableGlobalShortcut={false}
            >
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => onManageCores(row.original)}
                className="gap-1"
              >
                <Cable className="size-3" />
                {t("gis.wholesale_action_cores")}
              </Button>
            </ActionTooltip>
          )}
          <ActionTooltip
            label={t("gis.wholesale_map_title", { contract: row.original.contractNumber })}
            enableGlobalShortcut={false}
          >
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => onPreviewMap(row.original)}
              className="gap-1"
            >
              <MapIcon className="size-3" />
              {t("gis.wholesale_action_map")}
            </Button>
          </ActionTooltip>
          {canManage && (
            <>
              <ActionTooltip label={t("gis.wholesale_action_edit")} enableGlobalShortcut={false}>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => onEdit(row.original)}
                  aria-label={t("gis.wholesale_action_edit")}
                >
                  <Pencil className="size-3" />
                </Button>
              </ActionTooltip>
              <ActionTooltip label={t("gis.wholesale_action_delete")} enableGlobalShortcut={false}>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => onDelete(row.original)}
                  aria-label={t("gis.wholesale_action_delete")}
                  className="text-destructive hover:text-destructive"
                >
                  <Trash2 className="size-3" />
                </Button>
              </ActionTooltip>
            </>
          )}
        </div>
      ),
    },
  ];
}

export function WholesaleFiberPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { slug } = useTenantInfo();
  const { canAccess } = usePermissions();
  const canManage = canAccess(["wholesale.manage", "network.manage"]);

  const [activeTab, setActiveTab] = React.useState<"contracts" | "matrix">("contracts");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<WholesaleLease | null>(null);
  const [allocatingLeaseId, setAllocatingLeaseId] = React.useState<string | null>(null);
  const [mapLease, setMapLease] = React.useState<WholesaleLease | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<WholesaleLease | null>(null);

  const { data: summary, isLoading: loadingSummary } = useQuery<WholesaleSummary>({
    queryKey: ["wholesale-summary"],
    queryFn: () => apiClient<WholesaleSummary>("/api/v1/commercial/wholesale-leases/summary"),
    staleTime: 20 * 1000,
  });

  const isEntitled = summary ? summary.entitled : true;

  const {
    data: leases = [],
    isLoading: loadingLeases,
    isFetching,
    refetch,
  } = useQuery<WholesaleLease[]>({
    queryKey: ["wholesale-leases", statusFilter, searchQuery],
    queryFn: () =>
      apiClient<WholesaleLease[]>("/api/v1/commercial/wholesale-leases", {
        params: {
          status: statusFilter !== "ALL" ? statusFilter : undefined,
          search: searchQuery.trim() || undefined,
        },
      }),
    enabled: isEntitled,
    staleTime: 15 * 1000,
  });

  const { data: cables = [] } = useQuery<WholesaleCableSummary[]>({
    queryKey: ["wholesale-cables"],
    queryFn: () => apiClient<WholesaleCableSummary[]>("/api/v1/commercial/wholesale-leases/cables"),
    enabled: isEntitled,
    staleTime: 20 * 1000,
  });

  const invalidateAll = React.useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["wholesale-summary"] });
    void queryClient.invalidateQueries({ queryKey: ["wholesale-leases"] });
    void queryClient.invalidateQueries({ queryKey: ["wholesale-cables"] });
    void queryClient.invalidateQueries({ queryKey: ["wholesale-cable-cores"] });
    void queryClient.invalidateQueries({ queryKey: ["wholesale-outage-impact"] });
    void queryClient.invalidateQueries({ queryKey: ["wholesale-route-geojson"] });
  }, [queryClient]);

  const saveMutation = useMutation({
    mutationFn: async (payload: UpsertWholesaleLeaseInput) => {
      if (editing) {
        return apiClient<WholesaleLease>(
          `/api/v1/commercial/wholesale-leases/${encodeURIComponent(editing.id)}`,
          { method: "PUT", body: JSON.stringify(payload) }
        );
      }
      return apiClient<WholesaleLease>("/api/v1/commercial/wholesale-leases", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      toast.success(editing ? t("gis.wholesale_toast_updated") : t("gis.wholesale_toast_created"));
      setFormOpen(false);
      setEditing(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient(`/api/v1/commercial/wholesale-leases/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      toast.success(t("gis.wholesale_toast_deleted"));
      setDeleteTarget(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const allocateMutation = useMutation({
    mutationFn: ({ leaseId, cableId, coreNumbers }: { leaseId: string; cableId: string; coreNumbers: number[] }) =>
      apiClient<WholesaleLease>(
        `/api/v1/commercial/wholesale-leases/${encodeURIComponent(leaseId)}/allocate-cores`,
        { method: "POST", body: JSON.stringify({ cableId, coreNumbers }) }
      ),
    onSuccess: () => {
      toast.success(t("gis.wholesale_toast_cores_locked"));
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const releaseMutation = useMutation({
    mutationFn: ({ leaseId, allocationId }: { leaseId: string; allocationId: string }) =>
      apiClient<WholesaleLease>(
        `/api/v1/commercial/wholesale-leases/${encodeURIComponent(leaseId)}/release-cores`,
        { method: "POST", body: JSON.stringify({ allocationIds: [allocationId] }) }
      ),
    onSuccess: () => {
      toast.success(t("gis.wholesale_toast_cores_released"));
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const handleExportMrr = async () => {
    try {
      await downloadWholesaleMrrCsv(slug);
      toast.success(t("gis.wholesale_toast_mrr_exported"));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  const allocatingLease = React.useMemo(
    () => leases.find((l) => l.id === allocatingLeaseId) || null,
    [allocatingLeaseId, leases]
  );

  const columns = React.useMemo(
    () =>
      buildLeaseColumns({
        t,
        canManage,
        onManageCores: (l) => setAllocatingLeaseId(l.id),
        onPreviewMap: (l) => setMapLease(l),
        onEdit: (l) => {
          setEditing(l);
          setFormOpen(true);
        },
        onDelete: (l) => setDeleteTarget(l),
      }),
    [canManage, t]
  );

  if (!loadingSummary && summary && !summary.entitled) {
    return (
      <div className="p-6 max-w-3xl">
        <Card className="p-6 border-border/60 bg-card space-y-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-muted border border-border/60 shrink-0">
              <Lock className="size-4 text-muted-foreground" />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-foreground">{t("gis.wholesale_locked_title")}</h2>
                <Badge variant="outline" className="text-[10px] font-mono">PKG_WHOLESALE_LEASED</Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">{t("gis.wholesale_locked_desc")}</p>
              <div className="pt-1">
                <Button asChild size="sm" variant="outline">
                  <Link to="/billing/marketplace">{t("gis.wholesale_open_marketplace")}</Link>
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Layers className="size-5" />}
        title={t("gis.wholesale_title")}
        description={t("gis.wholesale_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("gis.wholesale_kpi_active_contracts"), count: summary?.activeLeases ?? 0 },
          { label: t("gis.wholesale_kpi_leased_cores"), count: summary?.totalLeasedCores ?? 0, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("gis.wholesale_kpi_active_contracts")}
              value={String(summary?.activeLeases ?? 0)}
              description={t("gis.wholesale_kpi_active_contracts_sub", { total: summary?.totalLeases ?? 0 })}
              icon={<FileText className="size-4" />}
            />
            <RichKpiCard
              title={t("gis.wholesale_kpi_leased_cores")}
              value={String(summary?.totalLeasedCores ?? 0)}
              description={t("gis.wholesale_kpi_leased_cores_sub")}
              icon={<Cable className="size-4" />}
            />
            <RichKpiCard
              title={t("gis.wholesale_kpi_leased_span")}
              value={`${(summary?.totalLeasedSpanKm ?? 0).toFixed(2)} km`}
              description={t("gis.wholesale_kpi_leased_span_sub")}
              icon={<Route className="size-4" />}
            />
            <RichKpiCard
              title={t("gis.wholesale_kpi_mrr")}
              value={formatWholesaleIdr(summary?.totalMonthlyMrrIdr ?? 0)}
              description={t("gis.wholesale_kpi_mrr_sub")}
              icon={<Wallet className="size-4" />}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <div className="space-y-3">
            <PageHeaderTabs
              activeTab={activeTab}
              onTabChange={(val) => setActiveTab(val)}
              tabs={[
                { id: "contracts" as const, label: t("gis.wholesale_tab_contracts"), count: leases.length },
                { id: "matrix" as const, label: t("gis.wholesale_tab_matrix"), count: cables.length },
              ]}
            />
            {activeTab === "contracts" && (
              <EnterpriseToolbar
                searchValue={searchQuery}
                onSearchChange={setSearchQuery}
                searchPlaceholder={t("gis.wholesale_search_placeholder")}
                compactView={compactView}
                onToggleCompactView={() => setCompactView((v) => !v)}
                onRefresh={() => void refetch()}
                isRefreshing={isFetching}
                filters={
                  <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="h-7 w-36 text-xs font-mono">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {STATUS_FILTERS.map((st) => (
                        <SelectItem key={st} value={st} className="text-xs font-mono">
                          {st === "ALL" ? t("gis.wholesale_filter_all") : st}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                }
                primaryAction={
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleExportMrr}
                      className="gap-1.5"
                    >
                      <Download className="size-3.5" />
                      {t("gis.wholesale_btn_export_mrr")}
                    </Button>
                    {canManage && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          setEditing(null);
                          setFormOpen(true);
                        }}
                        className="gap-1.5"
                      >
                        <Plus className="size-3.5" />
                        {t("gis.wholesale_btn_new_lease")}
                      </Button>
                    )}
                  </div>
                }
              />
            )}
          </div>
        }
      >
        {activeTab === "contracts" ? (
          <DataTable
            columns={columns}
            data={leases}
            isLoading={loadingLeases}
            density="compact"
            containerClassName="border-0 rounded-none shadow-none bg-transparent"
            emptyState={{
              icon: <Layers className="size-6 mx-auto text-muted-foreground/60 mb-2" />,
              title: t("gis.wholesale_empty_title"),
              description: t("gis.wholesale_empty_desc"),
            }}
          />
        ) : (
          <div className="p-4">
            <WholesaleCoreMatrixPanel cables={cables} />
          </div>
        )}
      </EnterpriseCommandCenterShell>

      <WholesaleLeaseFormModal
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
        editing={editing}
        isSaving={saveMutation.isPending}
        onSubmit={async (payload) => {
          await saveMutation.mutateAsync(payload);
        }}
      />
      <WholesaleCoreAllocatorModal
        lease={allocatingLease}
        cables={cables}
        isBusy={allocateMutation.isPending || releaseMutation.isPending}
        onClose={() => setAllocatingLeaseId(null)}
        onAllocate={async (leaseId, cableId, coreNumbers) => {
          await allocateMutation.mutateAsync({ leaseId, cableId, coreNumbers });
        }}
        onRelease={async (leaseId, allocationId) => {
          await releaseMutation.mutateAsync({ leaseId, allocationId });
        }}
      />
      <WholesaleRouteMapModal lease={mapLease} onClose={() => setMapLease(null)} />
      <WholesaleDeleteLeaseDialog
        target={deleteTarget}
        isBusy={deleteMutation.isPending}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (deleteTarget) await deleteMutation.mutateAsync(deleteTarget.id);
        }}
      />
    </>
  );
}
