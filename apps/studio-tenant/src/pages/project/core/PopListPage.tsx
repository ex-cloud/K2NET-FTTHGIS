import * as React from "react";
import { useParams } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  Card,
  DataTable,
  DataTableColumnHeader,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  RichKpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useViewMode,
} from "@k2net/ui";
import {
  Building2,
  CheckCircle2,
  HardDrive,
  Layers,
  Pencil,
  Plus,
  Trash2,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { getInventoryStatusBadgeVariant } from "../../../components/inventory/InventorySharedParts";
import { PopFormModal, type NetworkPopRecord, type PopPayload } from "./PopFormModal";

function PopCardsGrid({
  items,
  canManage,
  onEdit,
  onDelete,
}: {
  items: NetworkPopRecord[];
  canManage: boolean;
  onEdit: (pop: NetworkPopRecord) => void;
  onDelete: (pop: NetworkPopRecord) => void;
}) {
  const { t } = useTranslation();
  if (items.length === 0) {
    return (
      <div className="p-6">
        <EmptyState
          icon={<Building2 className="size-6 text-muted-foreground" />}
          title={t("common.no_results")}
          description={t("inventory.pop_subtitle")}
        />
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 p-4">
      {items.map((pop) => (
        <Card
          key={pop.id}
          className="p-4 border-border/80 bg-card flex flex-col justify-between space-y-3"
        >
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="font-mono text-xs font-semibold text-foreground block truncate">
                  {pop.code}
                </span>
                <span className="text-xs text-muted-foreground block truncate">{pop.name}</span>
              </div>
              <Badge
                variant={getInventoryStatusBadgeVariant(pop.status)}
                className="text-[10px] font-mono uppercase"
              >
                {pop.status}
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px] text-muted-foreground pt-1">
              <span>
                {t("inventory.pop_col_type")}:{" "}
                <strong className="text-foreground font-mono">{pop.siteType}</strong>
              </span>
              <span>
                {t("inventory.pop_col_racks_odf")}:{" "}
                <strong className="text-foreground font-mono">
                  {pop.rackCount ?? 1}R / {pop.odfPortCapacity ?? 144}P
                </strong>
              </span>
              <span className="col-span-2 truncate flex items-center gap-1">
                <Zap className="size-3 shrink-0" />
                {pop.powerSource || "—"}
              </span>
            </div>
          </div>
          {canManage && (
            <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-border/50">
              <Button size="sm" variant="outline" onClick={() => onEdit(pop)} className="h-7 px-2.5 text-xs gap-1">
                <Pencil className="size-3.5" />
                {t("inventory.action_edit")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => onDelete(pop)} className="h-7 px-2 text-xs text-destructive">
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}

export function PopListPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canManage = canAccess("network.pop.manage") || canAccess("network.manage");
  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";

  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingPop, setEditingPop] = React.useState<NetworkPopRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<NetworkPopRecord | null>(null);

  const [viewMode, setViewMode] = useViewMode({
    storageKey: "k2net:tenant:core-pops:view",
    defaultMode: "table",
    allowedModes: ["table", "card"] as const,
  });

  const queryKey = ["project-pops", projectId];

  const { data: rawData, isLoading, isFetching, refetch } = useQuery<
    { content: NetworkPopRecord[] } | NetworkPopRecord[]
  >({
    queryKey,
    enabled: Boolean(projectId),
    queryFn: () =>
      apiClient<{ content: NetworkPopRecord[] } | NetworkPopRecord[]>(
        `/api/v1/network/pops?size=100&projectId=${encodeURIComponent(projectId)}`
      ),
    staleTime: 30 * 1000,
  });

  const { data: iotSummary } = useQuery<{
    popHealthByAssetId?: Record<string, { status: string; acPowerPresent?: boolean | null; dcVoltageV?: number | null; lastAlarmMessage?: string | null }>;
  }>({
    queryKey: ["iot-summary", projectId],
    enabled: Boolean(projectId),
    queryFn: () => apiClient(`/api/v1/iot/summary?projectId=${encodeURIComponent(projectId)}`),
    staleTime: 30 * 1000,
  });

  const popHealthMap = React.useMemo(() => iotSummary?.popHealthByAssetId || {}, [iotSummary]);

  const pops = React.useMemo<NetworkPopRecord[]>(() => {
    if (!rawData) return [];
    if (Array.isArray(rawData)) return rawData;
    return Array.isArray(rawData.content) ? rawData.content : [];
  }, [rawData]);

  const saveMutation = useMutation({
    mutationFn: ({ payload, editId }: { payload: PopPayload; editId?: string }) =>
      editId
        ? apiClient<NetworkPopRecord>(`/api/v1/network/pops/${editId}`, {
            method: "PUT",
            body: JSON.stringify(payload),
          })
        : apiClient<NetworkPopRecord>("/api/v1/network/pops", {
            method: "POST",
            body: JSON.stringify(payload),
          }),
    onSuccess: (_, vars) => {
      setModalOpen(false);
      setEditingPop(null);
      toast.success(vars.editId ? t("inventory.pop_updated") : t("inventory.pop_created"));
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient<void>(`/api/v1/network/pops/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeleteTarget(null);
      toast.success(t("inventory.pop_deleted"));
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return pops.filter((p) => {
      if (statusFilter !== "ALL" && p.status.toUpperCase() !== statusFilter) return false;
      if (!q) return true;
      return (
        p.code.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        (p.address || "").toLowerCase().includes(q)
      );
    });
  }, [pops, search, statusFilter]);

  const stats = React.useMemo(() => {
    const active = pops.filter((p) => p.status.toUpperCase() === "ACTIVE").length;
    const totalOdf = pops.reduce((sum, p) => sum + (p.odfPortCapacity || 0), 0);
    const totalOlts = pops.reduce((sum, p) => sum + (p.oltCount || 0), 0);
    return { total: pops.length, active, totalOdf, totalOlts };
  }, [pops]);

  const columns = React.useMemo<ColumnDef<NetworkPopRecord>[]>(
    () => [
      {
        accessorKey: "code",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.pop_col_site")} />
        ),
        cell: ({ row }) => (
          <div className="min-w-0">
            <span className="font-mono text-xs font-semibold text-foreground block truncate">
              {row.original.code}
            </span>
            <span className="text-[11px] text-muted-foreground block truncate">
              {row.original.name}
            </span>
          </div>
        ),
      },
      {
        accessorKey: "siteType",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.pop_col_type")} />
        ),
        cell: ({ row }) => (
          <Badge variant="outline" className="text-[10px] font-mono">
            {row.original.siteType}
          </Badge>
        ),
      },
      {
        accessorKey: "odfPortCapacity",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.pop_col_racks_odf")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground">
            {t("inventory.pop_racks_odf_summary", {
              racks: row.original.rackCount ?? 1,
              odf: row.original.odfPortCapacity ?? 144,
            })}
          </span>
        ),
      },
      {
        accessorKey: "powerSource",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.pop_col_power")} />
        ),
        cell: ({ row }) => {
          const health = popHealthMap[row.original.id];
          return (
            <div className="space-y-0.5">
              <div className="text-xs text-muted-foreground">{row.original.powerSource || "—"}</div>
              {health && (
                <Badge
                  variant={health.status === "ALARM" || health.status === "OFFLINE" ? "destructive" : "outline"}
                  className="text-[10px] font-medium font-mono"
                  title={health.lastAlarmMessage || undefined}
                >
                  {health.status}
                  {health.dcVoltageV != null ? ` · ${health.dcVoltageV}V` : ""}
                </Badge>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "oltCount",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.pop_col_olts")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium text-foreground">
            {row.original.oltCount ?? 0}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("common.status")} />
        ),
        cell: ({ row }) => (
          <Badge
            variant={getInventoryStatusBadgeVariant(row.original.status)}
            className="text-[10px] font-mono uppercase"
          >
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) =>
          canManage ? (
            <div className="flex items-center justify-end gap-1">
              <Button
                size="xs"
                variant="outline"
                onClick={() => {
                  setEditingPop(row.original);
                  setModalOpen(true);
                }}
              >
                <Pencil className="size-3 mr-1" />
                {t("inventory.action_edit")}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                className="text-destructive"
                onClick={() => setDeleteTarget(row.original)}
              >
                <Trash2 className="size-3" />
              </Button>
            </div>
          ) : null,
      },
    ],
    [canManage, t, popHealthMap]
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Building2 className="size-5" />}
        title={t("inventory.pop_title")}
        description={t("inventory.pop_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("inventory.pop_kpi_active"), count: stats.active },
          { label: t("inventory.pop_kpi_total"), count: stats.total, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("inventory.pop_kpi_total")}
              value={isLoading ? "..." : stats.total}
              description={t("inventory.pop_kpi_total_sub")}
              icon={<Building2 className="size-3.5" />}
            />
            <RichKpiCard
              title={t("inventory.pop_kpi_active")}
              value={isLoading ? "..." : stats.active}
              description={t("inventory.pop_kpi_active_sub")}
              icon={<CheckCircle2 className="size-3.5" />}
            />
            <RichKpiCard
              title={t("inventory.pop_kpi_odf")}
              value={isLoading ? "..." : stats.totalOdf}
              description={t("inventory.pop_kpi_odf_sub")}
              icon={<Layers className="size-3.5" />}
            />
            <RichKpiCard
              title={t("inventory.pop_kpi_olts")}
              value={isLoading ? "..." : stats.totalOlts}
              description={t("inventory.pop_kpi_olts_sub")}
              icon={<HardDrive className="size-3.5" />}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder={t("inventory.pop_search_placeholder")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
            viewModes={["table", "card"]}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            onRefresh={() => void refetch()}
            isRefreshing={isFetching}
            filters={
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-7 w-[140px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL" className="text-xs">{t("common.all")}</SelectItem>
                  <SelectItem value="ACTIVE" className="text-xs">ACTIVE</SelectItem>
                  <SelectItem value="PLANNING" className="text-xs">PLANNING</SelectItem>
                  <SelectItem value="MAINTENANCE" className="text-xs">MAINTENANCE</SelectItem>
                  <SelectItem value="OFFLINE" className="text-xs">OFFLINE</SelectItem>
                </SelectContent>
              </Select>
            }
            primaryAction={
              canManage ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingPop(null);
                    setModalOpen(true);
                  }}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5"
                >
                  <Plus className="size-3.5" />
                  {t("inventory.pop_add_btn")}
                </Button>
              ) : undefined
            }
          />
        }
      >
        {viewMode === "table" ? (
          <DataTable
            columns={columns}
            data={filtered}
            isLoading={isLoading}
            density="compact"
            containerClassName="border-0 rounded-none shadow-none bg-transparent"
          />
        ) : (
          <PopCardsGrid
            items={filtered}
            canManage={canManage}
            onEdit={(p) => {
              setEditingPop(p);
              setModalOpen(true);
            }}
            onDelete={setDeleteTarget}
          />
        )}
      </EnterpriseCommandCenterShell>

      <PopFormModal
        open={modalOpen}
        onOpenChange={(o) => {
          setModalOpen(o);
          if (!o) setEditingPop(null);
        }}
        projectId={projectId}
        editingPop={editingPop}
        isSubmitting={saveMutation.isPending}
        onSubmit={(payload, editId) => saveMutation.mutate({ payload, editId })}
      />

      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}>
        <DialogContent className="sm:max-w-md border-border bg-card">
          <DialogHeader>
            <DialogTitle>{t("inventory.inv_delete_title", { type: "POP" })}</DialogTitle>
            <DialogDescription>
              {deleteTarget
                ? t("inventory.inv_delete_desc", {
                    type: "POP",
                    name: deleteTarget.name,
                    code: deleteTarget.code,
                  })
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setDeleteTarget(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
            >
              {t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
