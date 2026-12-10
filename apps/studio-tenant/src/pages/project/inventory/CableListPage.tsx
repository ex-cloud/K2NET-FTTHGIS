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
import { Cable, CheckCircle2, Cpu, Network, Pencil, Plus, Ruler, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { networkApi } from "../../../lib/api/network";
import { usePermissions } from "../../../hooks/use-permissions";
import { AssetDialog } from "../../../components/inventory/AssetDialogs";
import {
  InventoryDeleteDialog,
  getInventoryStatusBadgeVariant,
} from "../../../components/inventory/InventorySharedParts";

interface CableRecord {
  id: string;
  code: string;
  fiberCount?: number;
  lengthMeters?: number;
  status?: string;
  lastNote?: string;
  projectId?: string;
}

type StatusFilter = "ALL" | "ACTIVE" | "PLANNING" | "MAINTENANCE" | "OFFLINE";

export function CableListPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canManage = canAccess("network.manage");
  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [addModalOpen, setAddModalOpen] = React.useState(false);
  const [editTarget, setEditTarget] = React.useState<CableRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<CableRecord | null>(null);

  const { data: cableData, isLoading, isFetching, refetch } = useQuery<
    { content: CableRecord[] } | CableRecord[]
  >({
    queryKey: ["project-cables", projectId],
    queryFn: async () => {
      const projParam = projectId ? `&projectId=${encodeURIComponent(projectId)}` : "";
      return apiClient<{ content: CableRecord[] } | CableRecord[]>(
        `/api/v1/network/cables?size=100${projParam}`
      );
    },
    staleTime: 30 * 1000,
  });

  const cables = React.useMemo<CableRecord[]>(() => {
    if (!cableData) return [];
    if (Array.isArray(cableData)) return cableData;
    return Array.isArray(cableData.content) ? cableData.content : [];
  }, [cableData]);

  const filteredCables = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cables.filter((item) => {
      if (statusFilter !== "ALL" && (item.status || "").toUpperCase() !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (item.code || "").toLowerCase().includes(q) ||
        (item.lastNote || "").toLowerCase().includes(q)
      );
    });
  }, [cables, searchQuery, statusFilter]);

  const stats = React.useMemo(() => {
    const total = cables.length;
    const active = cables.filter((c) => (c.status || "").toUpperCase() === "ACTIVE").length;
    const totalMeters = cables.reduce((acc, c) => acc + (c.lengthMeters || 0), 0);
    const totalKm = (totalMeters / 1000).toFixed(2);
    const totalCores = cables.reduce((acc, c) => acc + (c.fiberCount || 0), 0);
    return { total, active, totalKm, totalCores };
  }, [cables]);

  const deleteMutation = useMutation({
    mutationFn: async (item: CableRecord) => {
      await networkApi.deleteAsset("CABLE", item.id, "Removed from Cable Inventory", projectId);
      return item;
    },
    onSuccess: (item) => {
      toast.success(t("inventory.inv_asset_deleted", { code: item.code }));
      setDeleteTarget(null);
      queryClient.invalidateQueries({ queryKey: ["project-cables", projectId] });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const columns = React.useMemo<ColumnDef<CableRecord>[]>(
    () => [
      {
        accessorKey: "code",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.cable_name")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-foreground">
            {row.original.code}
          </span>
        ),
      },
      {
        accessorKey: "fiberCount",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.core_count")} />
        ),
        cell: ({ row }) => (
          <Badge variant="outline" className="font-mono text-[10px]">
            {row.original.fiberCount || 0} {t("inventory.inv_odc_cores_unit")}
          </Badge>
        ),
      },
      {
        accessorKey: "lengthMeters",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.length_meters")} />
        ),
        cell: ({ row }) => {
          const meters = row.original.lengthMeters || 0;
          return (
            <span className="font-mono text-xs text-foreground">
              {Math.round(meters)} m{" "}
              <span className="text-muted-foreground">({(meters / 1000).toFixed(2)} km)</span>
            </span>
          );
        },
      },
      {
        accessorKey: "lastNote",
        header: () => <span>{t("inventory.inv_cable_notes")}</span>,
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground truncate max-w-[260px] block">
            {row.original.lastNote || "—"}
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
            {row.original.status || "ACTIVE"}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1">
            {canManage && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    setEditTarget(row.original);
                    setAddModalOpen(true);
                  }}
                  aria-label={t("inventory.action_edit")}
                >
                  <Pencil className="size-3" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => setDeleteTarget(row.original)}
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive border-border"
                  aria-label={t("common.delete")}
                >
                  <Trash2 className="size-3" />
                </Button>
              </>
            )}
          </div>
        ),
      },
    ],
    [canManage, t]
  );

  const addButton = canManage ? (
    <Button size="sm" onClick={() => setAddModalOpen(true)} className="gap-1.5">
      <Plus className="size-3.5" />
      <span>{t("inventory.add_cable")}</span>
    </Button>
  ) : undefined;

  const hasActiveFilters = Boolean(searchQuery.trim()) || statusFilter !== "ALL";

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Network className="size-5" />}
        title={t("inventory.cable_title")}
        description={t("inventory.cable_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("inventory.inv_cable_kpi_active"), count: stats.active },
          { label: t("inventory.inv_cable_kpi_total"), count: stats.total, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("inventory.inv_cable_kpi_total")}
              value={isLoading ? "..." : stats.total}
              description={t("inventory.inv_cable_kpi_total_sub")}
              icon={<Cable className="size-3.5" />}
            />
            <RichKpiCard
              title={t("inventory.inv_cable_kpi_active")}
              value={isLoading ? "..." : stats.active}
              description={t("inventory.inv_cable_kpi_active_sub")}
              icon={<CheckCircle2 className="size-3.5" />}
            />
            <RichKpiCard
              title={t("inventory.inv_cable_kpi_length")}
              value={isLoading ? "..." : `${stats.totalKm} km`}
              description={t("inventory.inv_cable_kpi_length_sub")}
              icon={<Ruler className="size-3.5" />}
            />
            <RichKpiCard
              title={t("inventory.inv_cable_kpi_cores")}
              value={isLoading ? "..." : stats.totalCores}
              description={t("inventory.inv_cable_kpi_cores_sub")}
              icon={<Cpu className="size-3.5" />}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("inventory.inv_cable_search_placeholder")}
            clearSearchLabel={t("common.clear_search")}
            hasActiveFilters={hasActiveFilters}
            onResetFilters={() => {
              setSearchQuery("");
              setStatusFilter("ALL");
            }}
            resetLabel={t("common.reset")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((prev) => !prev)}
            compactViewLabel={
              compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
            }
            onRefresh={() => void refetch()}
            isRefreshing={isFetching}
            refreshLabel={t("common.refresh")}
            filters={
              <Select
                value={statusFilter}
                onValueChange={(v) => setStatusFilter(v as StatusFilter)}
              >
                <SelectTrigger className="h-7 w-[140px] text-xs bg-card border-border/80">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-popover border-border text-foreground text-xs">
                  <SelectItem value="ALL">{t("inventory.core_all_statuses")}</SelectItem>
                  <SelectItem value="ACTIVE">{t("inventory.core_status_active")}</SelectItem>
                  <SelectItem value="PLANNING">{t("inventory.inv_status_planning")}</SelectItem>
                  <SelectItem value="MAINTENANCE">
                    {t("inventory.core_status_maintenance")}
                  </SelectItem>
                  <SelectItem value="OFFLINE">{t("inventory.core_status_offline")}</SelectItem>
                </SelectContent>
              </Select>
            }
            primaryAction={addButton}
          />
        }
      >
        <DataTable
          columns={columns}
          data={filteredCables}
          isLoading={isLoading}
          density="compact"
          showPagination={filteredCables.length > 15}
          pageSize={15}
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
          emptyState={{
            icon: <Network className="size-6 text-muted-foreground/60" />,
            title: t("common.no_results"),
            description: t("inventory.cable_subtitle"),
            action: addButton,
          }}
        />
      </EnterpriseCommandCenterShell>

      <AssetDialog
        type="CABLE"
        open={addModalOpen}
        onOpenChange={(open) => {
          setAddModalOpen(open);
          if (!open) setEditTarget(null);
        }}
        projectId={projectId}
        editRecord={editTarget}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ["project-cables", projectId] });
        }}
      />

      <InventoryDeleteDialog
        assetType="CABLE"
        target={deleteTarget}
        isDeleting={deleteMutation.isPending}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget);
        }}
      />
    </>
  );
}
