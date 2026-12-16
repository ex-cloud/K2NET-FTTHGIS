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
import { Package, AlertTriangle, Wallet, Cpu, Plus, ArrowUpDown, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import {
  WarehouseItemModal,
  StockAdjustModal,
  DeleteWarehouseItemDialog,
  type WarehouseItemRecord,
} from "./WarehouseModals";

interface WarehouseSummary {
  totalSkus: number;
  lowStockSkus: number;
  totalStockValuationIdr: number;
  totalOntAssets: number;
  inWarehouseOnts: number;
  installedOnts: number;
}

const CATEGORIES = ["ALL", "ONT_CPE", "SPLITTER", "ODP_BOX", "DROP_CABLE", "PATCHCORD", "CONNECTOR", "POLE", "CLOSURE", "OTHER"] as const;

function formatIdr(amount: number): string {
  return `IDR ${Math.round(amount || 0).toLocaleString("en-US")}`;
}

export function WarehouseInventoryPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canManage = canAccess("warehouse.manage") || canAccess("inventory.edit");

  const [searchQuery, setSearchQuery] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<WarehouseItemRecord | null>(null);
  const [adjustTarget, setAdjustTarget] = React.useState<WarehouseItemRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<WarehouseItemRecord | null>(null);

  const { data: summary } = useQuery<WarehouseSummary>({
    queryKey: ["warehouse-summary"],
    queryFn: () => apiClient<WarehouseSummary>("/api/v1/warehouse/summary"),
    staleTime: 20 * 1000,
  });

  const { data: itemsPage, isLoading, isFetching, refetch } = useQuery<{ content?: WarehouseItemRecord[] }>({
    queryKey: ["warehouse-items", categoryFilter],
    queryFn: () =>
      apiClient<{ content?: WarehouseItemRecord[] }>(
        `/api/v1/warehouse/items?category=${encodeURIComponent(categoryFilter)}&size=100`
      ),
    staleTime: 15 * 1000,
  });

  const items = React.useMemo(() => {
    const raw = itemsPage?.content || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((i) => [i.sku, i.name, i.category, i.warehouseLocation || ""].join(" ").toLowerCase().includes(q));
  }, [itemsPage, searchQuery]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["warehouse-items"] });
    void queryClient.invalidateQueries({ queryKey: ["warehouse-summary"] });
    void queryClient.invalidateQueries({ queryKey: ["warehouse-movements"] });
  };

  const saveMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editing
        ? apiClient<WarehouseItemRecord>(`/api/v1/warehouse/items/${editing.id}`, { method: "PUT", body: JSON.stringify(payload) })
        : apiClient<WarehouseItemRecord>("/api/v1/warehouse/items", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      toast.success(editing ? t("inventory.wh_toast_item_updated") : t("inventory.wh_toast_item_created"));
      setModalOpen(false);
      setEditing(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const adjustMutation = useMutation({
    mutationFn: ({ id, delta, refCode, notes }: { id: string; delta: number; refCode: string; notes: string }) =>
      apiClient<WarehouseItemRecord>(`/api/v1/warehouse/items/${id}/adjust-stock`, {
        method: "POST",
        body: JSON.stringify({ quantityDelta: delta, referenceCode: refCode, notes }),
      }),
    onSuccess: () => {
      toast.success(t("inventory.wh_toast_stock_adjusted"));
      setAdjustTarget(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient<void>(`/api/v1/warehouse/items/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success(t("inventory.wh_toast_item_deleted"));
      setDeleteTarget(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const columns = React.useMemo<ColumnDef<WarehouseItemRecord>[]>(() => [
    {
      accessorKey: "sku",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.wh_col_sku")} />,
      cell: ({ row }) => (
        <div>
          <div className="text-xs font-medium text-foreground">{row.original.name}</div>
          <div className="text-[11px] font-mono text-muted-foreground">{row.original.sku}</div>
        </div>
      ),
    },
    {
      accessorKey: "category",
      header: t("inventory.wh_col_category"),
      cell: ({ row }) => (
        <div>
          <Badge variant="outline" className="text-[10px] font-medium font-mono">{row.original.category}</Badge>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            {row.original.warehouseLocation || row.original.projectName || t("inventory.wh_location_unassigned")}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "quantityOnHand",
      header: t("inventory.wh_col_qty"),
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-mono font-medium">
            {row.original.quantityOnHand} {row.original.unit}
          </span>
          <span className="text-[11px] font-mono text-muted-foreground">/ min {row.original.minStockThreshold}</span>
          {row.original.lowStock && <Badge variant="destructive" className="text-[10px] font-medium">LOW</Badge>}
        </div>
      ),
    },
    {
      accessorKey: "totalValuationIdr",
      header: t("inventory.wh_col_cost"),
      cell: ({ row }) => (
        <div className="text-xs font-mono">
          <div>{formatIdr(row.original.totalValuationIdr)}</div>
          <div className="text-[11px] text-muted-foreground">@ {formatIdr(row.original.unitCostIdr)}</div>
        </div>
      ),
    },
    {
      id: "actions",
      header: () => <div className="text-right">{t("common.actions")}</div>,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1">
          {row.original.category === "ONT_CPE" && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => void navigate({ to: "/warehouse/ont-serials", search: { sku: row.original.sku } as never })}
              className="h-6 px-2 text-[11px] gap-1"
            >
              <Cpu className="size-3" />
              {t("inventory.wh_btn_view_serials")}
            </Button>
          )}
          {canManage && (
            <>
              <Button size="xs" variant="outline" onClick={() => setAdjustTarget(row.original)} className="h-6 px-2 text-[11px] gap-1">
                <ArrowUpDown className="size-3" />
                {t("inventory.wh_btn_adjust")}
              </Button>
              <Button size="xs" variant="ghost" onClick={() => { setEditing(row.original); setModalOpen(true); }} className="h-6 px-2">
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

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Package className="size-5" />}
        title={t("inventory.wh_inv_title")}
        description={t("inventory.wh_inv_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("inventory.wh_kpi_skus"), count: summary?.totalSkus ?? items.length },
          { label: t("inventory.wh_kpi_low_stock"), count: summary?.lowStockSkus ?? 0, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard title={t("inventory.wh_kpi_skus")} value={String(summary?.totalSkus ?? items.length)} description={t("inventory.wh_kpi_skus_sub")} icon={<Package className="size-4" />} />
            <RichKpiCard title={t("inventory.wh_kpi_low_stock")} value={String(summary?.lowStockSkus ?? 0)} description={t("inventory.wh_kpi_low_stock_sub")} icon={<AlertTriangle className="size-4" />} />
            <RichKpiCard title={t("inventory.wh_kpi_valuation")} value={formatIdr(summary?.totalStockValuationIdr ?? 0)} description={t("inventory.wh_kpi_valuation_sub")} icon={<Wallet className="size-4" />} />
            <RichKpiCard
              title={t("inventory.wh_kpi_onts")}
              value={String(summary?.totalOntAssets ?? 0)}
              description={t("inventory.wh_kpi_onts_sub", { inWh: summary?.inWarehouseOnts ?? 0, installed: summary?.installedOnts ?? 0 })}
              icon={<Cpu className="size-4" />}
            />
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
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger className="h-7 w-40 text-xs font-mono"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => <SelectItem key={c} value={c} className="text-xs font-mono">{c}</SelectItem>)}
                </SelectContent>
              </Select>
            }
            primaryAction={
              canManage ? (
                <Button size="sm" onClick={() => { setEditing(null); setModalOpen(true); }} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                  <Plus className="size-3.5" />
                  {t("inventory.wh_btn_add_item")}
                </Button>
              ) : undefined
            }
          />
        }
      >
        <DataTable columns={columns} data={items} isLoading={isLoading} density="compact" containerClassName="border-0 rounded-none shadow-none bg-transparent" />
      </EnterpriseCommandCenterShell>

      <WarehouseItemModal
        open={modalOpen}
        onOpenChange={(o) => { setModalOpen(o); if (!o) setEditing(null); }}
        editing={editing}
        isSubmitting={saveMutation.isPending}
        onSubmit={(payload) => saveMutation.mutate(payload)}
      />
      <StockAdjustModal
        item={adjustTarget}
        onClose={() => setAdjustTarget(null)}
        isSubmitting={adjustMutation.isPending}
        onSubmit={(id, delta, refCode, notes) => adjustMutation.mutate({ id, delta, refCode, notes })}
      />
      <DeleteWarehouseItemDialog
        item={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        isSubmitting={deleteMutation.isPending}
        onConfirm={(id) => deleteMutation.mutate(id)}
      />
    </>
  );
}
