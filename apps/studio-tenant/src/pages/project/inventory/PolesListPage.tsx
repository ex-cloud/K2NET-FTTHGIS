import * as React from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  Card,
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
import {
  Building2,
  Coins,
  FileCheck2,
  Lock,
  MapPin,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  UtilityPole,
} from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { useTenantSubscription } from "../../../hooks/useTenantSubscription";
import {
  ConfirmDeleteOspDialog,
  PermitFormModal,
  PoleFormModal,
  type NetworkPoleRecord,
  type UtilityPolePermitRecord,
} from "./PoleModals";

interface PoleSummary {
  totalPoles: number;
  ownPoles: number;
  rentedPoles: number;
  totalMonthlyRowFee: number;
  totalPermits: number;
  expiringSoonPermits: number;
  expiredPermits: number;
  hasRowPermitFeature: boolean;
}

function buildPoleColumns(opts: {
  t: ReturnType<typeof useTranslation>["t"];
  formatCurrency: (val: number) => string;
  canManage: boolean;
  onMap: () => void;
  onEdit: (pole: NetworkPoleRecord) => void;
  onDelete: (pole: NetworkPoleRecord) => void;
}): ColumnDef<NetworkPoleRecord>[] {
  return [
    {
      accessorKey: "code",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("inventory.poles_col_pole")} />,
      cell: ({ row }) => (
        <div>
          <div className="font-mono text-xs font-semibold text-foreground">{row.original.code}</div>
          <div className="text-[11px] text-muted-foreground truncate max-w-[240px]">
            {row.original.name}{row.original.address ? ` · ${row.original.address}` : ""}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "ownershipType",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("inventory.poles_col_specs")} />,
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5">
          <Badge variant="outline" className="text-[10px] font-mono">{row.original.ownershipType}</Badge>
          <span className="text-[11px] font-mono text-muted-foreground">
            {row.original.structureType} · {row.original.heightMeters}m
          </span>
        </div>
      ),
    },
    {
      accessorKey: "monthlyRowFee",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("inventory.poles_col_row")} />,
      cell: ({ row }) => (
        <span className="font-mono text-xs font-medium text-foreground">
          {opts.formatCurrency(Number(row.original.monthlyRowFee || 0))}
        </span>
      ),
    },
    {
      id: "links",
      header: () => <span>{opts.t("inventory.poles_col_links")}</span>,
      cell: ({ row }) => (
        <span className="text-[11px] font-mono text-muted-foreground">
          {row.original.permitCount ?? 0} RoW · {row.original.closureCount ?? 0} JC
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: () => <span>{opts.t("common.status")}</span>,
      cell: ({ row }) => <Badge variant="secondary" className="text-[10px] font-mono">{row.original.status}</Badge>,
    },
    {
      id: "actions",
      header: () => <div className="text-right">{opts.t("common.actions")}</div>,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1">
          <Button size="xs" variant="outline" onClick={opts.onMap} className="h-6 px-2 text-[11px] gap-1">
            <MapPin className="size-3" />
          </Button>
          {opts.canManage && (
            <>
              <Button size="xs" variant="ghost" onClick={() => opts.onEdit(row.original)}>
                <Pencil className="size-3" />
              </Button>
              <Button size="xs" variant="ghost" className="text-destructive" onClick={() => opts.onDelete(row.original)}>
                <Trash2 className="size-3" />
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];
}

function buildPermitColumns(opts: {
  t: ReturnType<typeof useTranslation>["t"];
  formatCurrency: (val: number) => string;
  canManage: boolean;
  onEdit: (permit: UtilityPolePermitRecord) => void;
  onDelete: (permit: UtilityPolePermitRecord) => void;
}): ColumnDef<UtilityPolePermitRecord>[] {
  return [
    {
      accessorKey: "permitNumber",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("inventory.permits_number")} />,
      cell: ({ row }) => (
        <div>
          <div className="font-mono text-xs font-semibold text-foreground">{row.original.permitNumber}</div>
          <div className="text-[11px] text-muted-foreground">
            {row.original.utilityProvider}{row.original.poleCode ? ` · ${row.original.poleCode}` : ""}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "poleCount",
      header: () => <span>{opts.t("inventory.permits_pole_count")}</span>,
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.poleCount}</span>,
    },
    {
      accessorKey: "monthlyFee",
      header: () => <span>{opts.t("inventory.poles_col_row")}</span>,
      cell: ({ row }) => <span className="font-mono text-xs">{opts.formatCurrency(Number(row.original.monthlyFee || 0))}</span>,
    },
    {
      accessorKey: "expiryDate",
      header: () => <span>{opts.t("inventory.permits_expiry")}</span>,
      cell: ({ row }) => {
        const days = row.original.daysUntilExpiry ?? 0;
        const badgeVariant = days < 0 ? "destructive" : days <= 30 ? "secondary" : "outline";
        return (
          <div className="flex items-center gap-1.5 font-mono text-xs">
            <span>{row.original.expiryDate}</span>
            <Badge variant={badgeVariant} className="text-[10px]">
              {days < 0 ? opts.t("inventory.permits_expired_badge") : opts.t("inventory.permits_days_left", { days })}
            </Badge>
          </div>
        );
      },
    },
    {
      id: "actions",
      header: () => <div className="text-right">{opts.t("common.actions")}</div>,
      cell: ({ row }) =>
        opts.canManage ? (
          <div className="flex items-center justify-end gap-1">
            <Button size="xs" variant="ghost" onClick={() => opts.onEdit(row.original)}>
              <Pencil className="size-3" />
            </Button>
            <Button size="xs" variant="ghost" className="text-destructive" onClick={() => opts.onDelete(row.original)}>
              <Trash2 className="size-3" />
            </Button>
          </div>
        ) : null,
    },
  ];
}

function PoleKpiCards({
  t,
  formatCurrency,
  isLoading,
  summary,
  fallbackCount,
}: {
  t: ReturnType<typeof useTranslation>["t"];
  formatCurrency: (val: number) => string;
  isLoading: boolean;
  summary: PoleSummary | undefined;
  fallbackCount: number;
}) {
  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("inventory.poles_kpi_total")}
        value={isLoading ? "..." : (summary?.totalPoles ?? fallbackCount)}
        description={t("inventory.poles_kpi_total_sub")}
        icon={<UtilityPole className="size-3.5" />}
      />
      <RichKpiCard
        title={t("inventory.poles_kpi_own")}
        value={isLoading ? "..." : (summary?.ownPoles ?? 0)}
        description={t("inventory.poles_kpi_own_sub")}
        icon={<Building2 className="size-3.5" />}
      />
      <RichKpiCard
        title={t("inventory.poles_kpi_rented")}
        value={isLoading ? "..." : (summary?.rentedPoles ?? 0)}
        description={t("inventory.poles_kpi_rented_sub")}
        icon={<ShieldCheck className="size-3.5" />}
      />
      <RichKpiCard
        title={t("inventory.poles_kpi_row_fee")}
        value={isLoading ? "..." : formatCurrency(Number(summary?.totalMonthlyRowFee ?? 0))}
        description={t("inventory.poles_kpi_row_fee_sub", {
          expiring: summary?.expiringSoonPermits ?? 0,
          expired: summary?.expiredPermits ?? 0,
        })}
        icon={<Coins className="size-3.5" />}
      />
    </EnterpriseKpiGrid>
  );
}

export function PolesListPage() {
  const { t, formatCurrency } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";
  const { canAccess } = usePermissions();
  const { canAccessRowPermits } = useTenantSubscription();
  const canManage = canAccess("network.osp.manage") || canAccess("network.manage");

  const [activeTab, setActiveTab] = React.useState<"poles" | "permits">("poles");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [ownershipFilter, setOwnershipFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [poleModalOpen, setPoleModalOpen] = React.useState(false);
  const [editingPole, setEditingPole] = React.useState<NetworkPoleRecord | null>(null);
  const [permitModalOpen, setPermitModalOpen] = React.useState(false);
  const [editingPermit, setEditingPermit] = React.useState<UtilityPolePermitRecord | null>(null);
  const [deletePoleTarget, setDeletePoleTarget] = React.useState<NetworkPoleRecord | null>(null);
  const [deletePermitTarget, setDeletePermitTarget] = React.useState<UtilityPolePermitRecord | null>(null);

  const { data: polesPage, isLoading, isFetching, refetch } = useQuery<{ content?: NetworkPoleRecord[] }>({
    queryKey: ["project-poles", projectId],
    enabled: Boolean(projectId),
    queryFn: () =>
      apiClient<{ content?: NetworkPoleRecord[] }>(
        `/api/v1/network/poles?size=200&projectId=${encodeURIComponent(projectId)}`
      ),
    staleTime: 20 * 1000,
  });

  const { data: summary } = useQuery<PoleSummary>({
    queryKey: ["project-poles-summary", projectId],
    enabled: Boolean(projectId),
    queryFn: () =>
      apiClient<PoleSummary>(`/api/v1/network/poles/summary?projectId=${encodeURIComponent(projectId)}`),
    staleTime: 20 * 1000,
  });

  const permitsUnlocked = Boolean(summary?.hasRowPermitFeature || canAccessRowPermits);

  const { data: permits = [], isLoading: permitsLoading, refetch: refetchPermits } = useQuery<UtilityPolePermitRecord[]>({
    queryKey: ["project-pole-permits", projectId],
    enabled: Boolean(projectId && permitsUnlocked && activeTab === "permits"),
    queryFn: () =>
      apiClient<UtilityPolePermitRecord[]>(
        `/api/v1/network/poles/permits?projectId=${encodeURIComponent(projectId)}`
      ).catch(() => []),
    staleTime: 20 * 1000,
  });

  const poles = React.useMemo(() => polesPage?.content || [], [polesPage]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["project-poles", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["project-poles-summary", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["project-pole-permits", projectId] });
  };

  const savePoleMutation = useMutation({
    mutationFn: ({ payload, editId }: { payload: Record<string, unknown>; editId?: string }) =>
      editId
        ? apiClient(`/api/v1/network/poles/${editId}`, { method: "PUT", body: JSON.stringify(payload) })
        : apiClient("/api/v1/network/poles", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: (_, vars) => {
      setPoleModalOpen(false);
      setEditingPole(null);
      toast.success(vars.editId ? t("inventory.poles_updated") : t("inventory.poles_created"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const deletePoleMutation = useMutation({
    mutationFn: (id: string) => apiClient(`/api/v1/network/poles/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeletePoleTarget(null);
      toast.success(t("inventory.poles_deleted"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const savePermitMutation = useMutation({
    mutationFn: ({ payload, editId }: { payload: Record<string, unknown>; editId?: string }) =>
      editId
        ? apiClient(`/api/v1/network/poles/permits/${editId}`, { method: "PUT", body: JSON.stringify(payload) })
        : apiClient("/api/v1/network/poles/permits", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: (_, vars) => {
      setPermitModalOpen(false);
      setEditingPermit(null);
      toast.success(vars.editId ? t("inventory.poles_updated") : t("inventory.permits_created"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const deletePermitMutation = useMutation({
    mutationFn: (id: string) => apiClient(`/api/v1/network/poles/permits/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeletePermitTarget(null);
      toast.success(t("inventory.permits_deleted"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const filteredPoles = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return poles.filter((p) => {
      const matchesQ =
        !q ||
        p.code.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        (p.address || "").toLowerCase().includes(q);
      const matchesOwn = ownershipFilter === "ALL" || p.ownershipType === ownershipFilter;
      return matchesQ && matchesOwn;
    });
  }, [poles, searchQuery, ownershipFilter]);

  const poleColumns = React.useMemo(
    () =>
      buildPoleColumns({
        t,
        formatCurrency,
        canManage,
        onMap: () => void navigate({ to: "/project/$projectId/infrastructure/topology", params: { projectId } }),
        onEdit: (pole) => {
          setEditingPole(pole);
          setPoleModalOpen(true);
        },
        onDelete: (pole) => setDeletePoleTarget(pole),
      }),
    [canManage, formatCurrency, navigate, projectId, t]
  );

  const permitColumns = React.useMemo(
    () =>
      buildPermitColumns({
        t,
        formatCurrency,
        canManage,
        onEdit: (permit) => {
          setEditingPermit(permit);
          setPermitModalOpen(true);
        },
        onDelete: (permit) => setDeletePermitTarget(permit),
      }),
    [canManage, formatCurrency, t]
  );

  const primaryActionButton = React.useMemo(() => {
    if (!canManage) return undefined;
    if (activeTab === "poles") {
      return (
        <Button
          size="sm"
          onClick={() => {
            setEditingPole(null);
            setPoleModalOpen(true);
          }}
          className="h-7 px-2.5 text-xs font-medium gap-1.5"
        >
          <Plus className="size-3.5" />
          {t("inventory.poles_add_btn")}
        </Button>
      );
    }
    if (!permitsUnlocked) return undefined;
    return (
      <Button
        size="sm"
        onClick={() => {
          setEditingPermit(null);
          setPermitModalOpen(true);
        }}
        className="h-7 px-2.5 text-xs font-medium gap-1.5"
      >
        <Plus className="size-3.5" />
        {t("inventory.poles_add_permit_btn")}
      </Button>
    );
  }, [activeTab, canManage, permitsUnlocked, t]);

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<UtilityPole className="size-5" />}
        title={t("inventory.poles_title")}
        description={t("inventory.poles_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("inventory.poles_kpi_total"), count: summary?.totalPoles ?? poles.length },
          { label: t("inventory.poles_kpi_rented"), count: summary?.rentedPoles ?? 0, variant: "muted" },
        ]}
        kpiGrid={
          <PoleKpiCards
            t={t}
            formatCurrency={formatCurrency}
            isLoading={isLoading}
            summary={summary}
            fallbackCount={poles.length}
          />
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("common.search")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
            onRefresh={() => {
              void refetch();
              if (permitsUnlocked) void refetchPermits();
            }}
            isRefreshing={isFetching}
            filters={
              <div className="flex items-center gap-2">
                <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "poles" | "permits")}>
                  <TabsList className="h-7 p-0.5">
                    <TabsTrigger value="poles" className="h-6 text-xs px-2.5">
                      {t("inventory.poles_tab_poles")}
                    </TabsTrigger>
                    <TabsTrigger value="permits" className="h-6 text-xs px-2.5 gap-1">
                      <FileCheck2 className="size-3" />
                      {t("inventory.poles_tab_permits")}
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
                {activeTab === "poles" && (
                  <Select value={ownershipFilter} onValueChange={setOwnershipFilter}>
                    <SelectTrigger className="h-7 w-[140px] text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL" className="text-xs">{t("common.all")}</SelectItem>
                      <SelectItem value="OWN" className="text-xs">OWN</SelectItem>
                      <SelectItem value="PLN_RENT" className="text-xs">PLN_RENT</SelectItem>
                      <SelectItem value="TELKOM_RENT" className="text-xs">TELKOM_RENT</SelectItem>
                      <SelectItem value="JOINT" className="text-xs">JOINT</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </div>
            }
            primaryAction={primaryActionButton}
          />
        }
      >
        {activeTab === "poles" ? (
          <DataTable
            columns={poleColumns}
            data={filteredPoles}
            isLoading={isLoading}
            density="compact"
            showPagination={filteredPoles.length > 15}
            pageSize={15}
            containerClassName="border-0 rounded-none shadow-none bg-transparent"
            emptyState={{
              icon: <UtilityPole className="size-6 text-muted-foreground" />,
              title: t("common.no_results"),
              description: t("inventory.poles_subtitle"),
            }}
          />
        ) : !permitsUnlocked ? (
          <Card className="p-8 border-border/60 bg-card flex flex-col items-center text-center gap-3">
            <Lock className="size-8 text-muted-foreground" />
            <div className="space-y-1 max-w-md">
              <h3 className="text-sm font-semibold text-foreground">{t("inventory.permits_upgrade_title")}</h3>
              <p className="text-xs text-muted-foreground">{t("inventory.permits_upgrade_desc")}</p>
            </div>
            <Button
              size="sm"
              onClick={() => void navigate({ to: "/billing/marketplace" })}
              className="h-7 px-2.5 text-xs font-medium"
            >
              {t("nav.billing_marketplace")}
            </Button>
          </Card>
        ) : (
          <DataTable
            columns={permitColumns}
            data={permits}
            isLoading={permitsLoading}
            density="compact"
            containerClassName="border-0 rounded-none shadow-none bg-transparent"
            emptyState={{
              icon: <FileCheck2 className="size-6 text-muted-foreground" />,
              title: t("common.no_results"),
              description: t("inventory.poles_subtitle"),
            }}
          />
        )}
      </EnterpriseCommandCenterShell>

      <PoleFormModal
        open={poleModalOpen}
        onOpenChange={(o) => {
          setPoleModalOpen(o);
          if (!o) setEditingPole(null);
        }}
        projectId={projectId}
        editingPole={editingPole}
        isSubmitting={savePoleMutation.isPending}
        onSubmit={(payload, editId) => savePoleMutation.mutate({ payload, editId })}
      />

      <PermitFormModal
        open={permitModalOpen}
        onOpenChange={(o) => {
          setPermitModalOpen(o);
          if (!o) setEditingPermit(null);
        }}
        projectId={projectId}
        poles={poles}
        editingPermit={editingPermit}
        isSubmitting={savePermitMutation.isPending}
        onSubmit={(payload, editId) => savePermitMutation.mutate({ payload, editId })}
      />

      <ConfirmDeleteOspDialog
        open={Boolean(deletePoleTarget)}
        title={t("inventory.delete_confirm_title")}
        description={t("inventory.delete_confirm_desc", { code: deletePoleTarget?.code || "" })}
        isDeleting={deletePoleMutation.isPending}
        onClose={() => setDeletePoleTarget(null)}
        onConfirm={() => {
          if (deletePoleTarget) deletePoleMutation.mutate(deletePoleTarget.id);
        }}
      />

      <ConfirmDeleteOspDialog
        open={Boolean(deletePermitTarget)}
        title={t("inventory.delete_confirm_title")}
        description={t("inventory.delete_confirm_desc", { code: deletePermitTarget?.permitNumber || "" })}
        isDeleting={deletePermitMutation.isPending}
        onClose={() => setDeletePermitTarget(null)}
        onConfirm={() => {
          if (deletePermitTarget) deletePermitMutation.mutate(deletePermitTarget.id);
        }}
      />
    </>
  );
}
