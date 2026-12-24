import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ColumnDef,
} from "@k2net/ui";
import { Cpu, Package, Wrench, UserCheck, Plus, ArrowLeftRight, Pencil, Trash2, Wifi } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { useProjects } from "../../../hooks/useProjects";
import {
  RegisterOntModal,
  OntLifecycleModal,
  DeleteOntDialog,
  type CpeOntAssetRecord,
  type WarehouseItemRecord,
  type SubscriberContractOption,
} from "./WarehouseModals";

const STATUS_FILTERS = ["ALL", "IN_WAREHOUSE", "ASSIGNED_TECH", "INSTALLED_SUBSCRIBER", "RMA", "RETIRED"] as const;

function getWarrantyBadgeState(warrantyUntil?: string | null): "expired" | "expiring" | "active" | null {
  if (!warrantyUntil) return null;
  const endTs = Date.parse(`${warrantyUntil}T23:59:59`);
  if (Number.isNaN(endTs)) return null;
  const diffDays = (endTs - Date.now()) / (1000 * 60 * 60 * 24);
  if (diffDays < 0) return "expired";
  if (diffDays <= 30) return "expiring";
  return "active";
}

export function WarehouseOntSerialsPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const { projects } = useProjects();
  const canManage = canAccess("warehouse.manage") || canAccess("inventory.edit");

  const [searchQuery, setSearchQuery] = React.useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("sku") || "";
  });
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [projectFilter, setProjectFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const [registerOpen, setRegisterOpen] = React.useState(false);
  const [editingOnt, setEditingOnt] = React.useState<CpeOntAssetRecord | null>(null);
  const [transitionTarget, setTransitionTarget] = React.useState<CpeOntAssetRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<CpeOntAssetRecord | null>(null);

  const { data: ontsPage, isLoading, isFetching, refetch } = useQuery<{ content?: CpeOntAssetRecord[] }>({
    queryKey: ["warehouse-onts", statusFilter],
    queryFn: () =>
      apiClient<{ content?: CpeOntAssetRecord[] }>(
        `/api/v1/warehouse/onts?status=${encodeURIComponent(statusFilter)}&size=100`
      ),
    staleTime: 15 * 1000,
  });

  const { data: itemsPage } = useQuery<{ content?: WarehouseItemRecord[] }>({
    queryKey: ["warehouse-items-for-ont"],
    queryFn: () => apiClient<{ content?: WarehouseItemRecord[] }>("/api/v1/warehouse/items?category=ONT_CPE&size=100"),
    staleTime: 30 * 1000,
  });

  const { data: subsPage } = useQuery<{ content?: SubscriberContractOption[] }>({
    queryKey: ["warehouse-contracts-for-ont"],
    queryFn: () => apiClient<{ content?: SubscriberContractOption[] }>("/api/v1/bss/subscriptions?size=100"),
    staleTime: 30 * 1000,
  });

  const { data: summary } = useQuery<{
    totalOntAssets: number;
    inWarehouseOnts: number;
    assignedTechOnts: number;
    installedOnts: number;
  }>({
    queryKey: ["warehouse-summary"],
    queryFn: () => apiClient("/api/v1/warehouse/summary"),
    staleTime: 20 * 1000,
  });

  const onts = React.useMemo(() => {
    const raw = ontsPage?.content || [];
    const q = searchQuery.trim().toLowerCase();
    return raw.filter((o) => {
      if (projectFilter !== "ALL" && o.projectId !== projectFilter) return false;
      if (!q) return true;
      return [o.serialNumber, o.macAddress || "", o.itemSku || "", o.vendor, o.model, o.customerName || "", o.assignedTechnician || "", o.status]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [ontsPage, searchQuery, projectFilter]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["warehouse-onts"] });
    void queryClient.invalidateQueries({ queryKey: ["warehouse-summary"] });
    void queryClient.invalidateQueries({ queryKey: ["warehouse-items"] });
    void queryClient.invalidateQueries({ queryKey: ["warehouse-movements"] });
  };

  const registerMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editingOnt
        ? apiClient<CpeOntAssetRecord>(`/api/v1/warehouse/onts/${editingOnt.id}`, { method: "PUT", body: JSON.stringify(payload) })
        : apiClient<CpeOntAssetRecord>("/api/v1/warehouse/onts", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      toast.success(editingOnt ? t("inventory.wh_toast_ont_updated") : t("inventory.wh_toast_ont_created"));
      setRegisterOpen(false);
      setEditingOnt(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const transitionMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Record<string, unknown> }) =>
      apiClient<CpeOntAssetRecord>(`/api/v1/warehouse/onts/${id}/transition`, { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      toast.success(t("inventory.wh_toast_ont_transitioned"));
      setTransitionTarget(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient<void>(`/api/v1/warehouse/onts/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success(t("inventory.wh_toast_ont_deleted"));
      setDeleteTarget(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const columns = React.useMemo<ColumnDef<CpeOntAssetRecord>[]>(() => [
    {
      accessorKey: "serialNumber",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.wh_col_serial")} />,
      cell: ({ row }) => (
        <div>
          <div className="text-xs font-mono font-medium text-foreground">{row.original.serialNumber}</div>
          <div className="text-[11px] font-mono text-muted-foreground">{row.original.macAddress || "—"}</div>
        </div>
      ),
    },
    {
      accessorKey: "model",
      header: t("inventory.wh_col_model"),
      cell: ({ row }) => (
        <div className="text-xs">
          <span className="font-mono font-medium">{row.original.vendor}</span> · {row.original.model}
          {row.original.itemSku && <div className="text-[11px] font-mono text-muted-foreground">SKU: {row.original.itemSku}</div>}
        </div>
      ),
    },
    {
      accessorKey: "customerName",
      header: t("inventory.wh_col_custody"),
      cell: ({ row }) => (
        <div className="text-xs">
          {row.original.customerName ? (
            <>
              <div className="font-medium text-foreground">{row.original.customerName}</div>
              <div className="text-[11px] font-mono text-muted-foreground">{row.original.contractNumber}</div>
              {row.original.assignedTechnician && (
                <div className="text-[10px] text-muted-foreground mt-0.5">
                  {t("inventory.wh_custody_installer", { name: row.original.assignedTechnician })}
                </div>
              )}
            </>
          ) : row.original.assignedTechnician ? (
            <div className="text-muted-foreground">
              {t("inventory.wh_custody_installer", { name: row.original.assignedTechnician })}
            </div>
          ) : (
            <div className="text-muted-foreground">{row.original.warehouseLocation || t("inventory.wh_location_unassigned")}</div>
          )}
        </div>
      ),
    },
    {
      accessorKey: "warrantyUntil",
      header: t("inventory.wh_col_warranty"),
      cell: ({ row }) => {
        const wState = getWarrantyBadgeState(row.original.warrantyUntil);
        return (
          <div className="space-y-0.5">
            <div className="text-[11px] font-mono text-muted-foreground">
              {row.original.purchaseDate || "—"} → {row.original.warrantyUntil || "—"}
            </div>
            {wState && (
              <Badge
                variant={wState === "expired" ? "destructive" : wState === "expiring" ? "secondary" : "outline"}
                className="text-[10px] font-medium font-mono"
              >
                {wState === "expired"
                  ? t("inventory.wh_warranty_expired")
                  : wState === "expiring"
                    ? t("inventory.wh_warranty_expiring")
                    : t("inventory.wh_warranty_active")}
              </Badge>
            )}
          </div>
        );
      },
    },
    {
      accessorKey: "status",
      header: t("inventory.outage_col_status"),
      cell: ({ row }) => (
        <Badge
          variant={row.original.status === "RMA" || row.original.status === "RETIRED" ? "destructive" : row.original.status === "INSTALLED_SUBSCRIBER" ? "secondary" : "outline"}
          className="text-[10px] font-medium font-mono"
        >
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: () => <div className="text-right">{t("common.actions")}</div>,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1">
          {row.original.status === "INSTALLED_SUBSCRIBER" && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => void navigate({ to: "/network/tr069", search: { sn: row.original.serialNumber } as never })}
              className="h-6 px-2 text-[11px] gap-1"
            >
              <Wifi className="size-3" />
              {t("inventory.wh_btn_tr069")}
            </Button>
          )}
          {canManage && (
            <>
              <Button size="xs" variant="outline" onClick={() => setTransitionTarget(row.original)} className="h-6 px-2 text-[11px] gap-1">
                <ArrowLeftRight className="size-3" />
                {t("inventory.wh_btn_transition")}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => { setEditingOnt(row.original); setRegisterOpen(true); }}
                title={t("inventory.wh_btn_edit_ont")}
                className="h-6 px-2"
              >
                <Pencil className="size-3" />
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setDeleteTarget(row.original)} className="h-6 px-2 text-destructive hover:text-destructive">
                <Trash2 className="size-3" />
              </Button>
            </>
          )}
        </div>
      ),
    },
  ], [t, canManage, navigate]);

  const activeContracts = React.useMemo(
    () => (subsPage?.content || []).filter((s) => s.status !== "TERMINATED"),
    [subsPage]
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Cpu className="size-5" />}
        title={t("inventory.wh_ont_title")}
        description={t("inventory.wh_ont_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("inventory.wh_kpi_ont_total"), count: summary?.totalOntAssets ?? onts.length },
          { label: t("inventory.wh_kpi_ont_installed"), count: summary?.installedOnts ?? 0, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard title={t("inventory.wh_kpi_ont_total")} value={String(summary?.totalOntAssets ?? onts.length)} description={t("inventory.wh_kpi_skus_sub")} icon={<Cpu className="size-4" />} />
            <RichKpiCard title={t("inventory.wh_kpi_ont_wh")} value={String(summary?.inWarehouseOnts ?? 0)} description="IN_WAREHOUSE" icon={<Package className="size-4" />} />
            <RichKpiCard title={t("inventory.wh_kpi_ont_tech")} value={String(summary?.assignedTechOnts ?? 0)} description="ASSIGNED_TECH" icon={<Wrench className="size-4" />} />
            <RichKpiCard title={t("inventory.wh_kpi_ont_installed")} value={String(summary?.installedOnts ?? 0)} description="INSTALLED_SUBSCRIBER" icon={<UserCheck className="size-4" />} />
          </EnterpriseKpiGrid>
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
              <div className="flex flex-wrap items-center gap-1.5">
                <Select value={projectFilter} onValueChange={setProjectFilter}>
                  <SelectTrigger className="h-7 w-[150px] text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL" className="text-xs">{t("billing.sc_filter_all_projects")}</SelectItem>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id} className="text-xs">{p.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="h-7 w-44 text-xs font-mono"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {STATUS_FILTERS.map((s) => <SelectItem key={s} value={s} className="text-xs font-mono">{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            }
            primaryAction={
              canManage ? (
                <Button size="sm" onClick={() => { setEditingOnt(null); setRegisterOpen(true); }} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                  <Plus className="size-3.5" />
                  {t("inventory.wh_btn_register_ont")}
                </Button>
              ) : undefined
            }
          />
        }
      >
        <DataTable columns={columns} data={onts} isLoading={isLoading} density="compact" containerClassName="border-0 rounded-none shadow-none bg-transparent" />
      </EnterpriseCommandCenterShell>

      <RegisterOntModal
        open={registerOpen}
        onOpenChange={(o) => { setRegisterOpen(o); if (!o) setEditingOnt(null); }}
        editing={editingOnt}
        skuItems={itemsPage?.content || []}
        isSubmitting={registerMutation.isPending}
        onSubmit={(payload) => registerMutation.mutate(payload)}
      />
      <OntLifecycleModal
        ont={transitionTarget}
        onClose={() => setTransitionTarget(null)}
        contracts={activeContracts}
        isSubmitting={transitionMutation.isPending}
        onSubmit={(id, payload) => transitionMutation.mutate({ id, payload })}
      />
      <DeleteOntDialog
        ont={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        isSubmitting={deleteMutation.isPending}
        onConfirm={(id) => deleteMutation.mutate(id)}
      />
    </>
  );
}
