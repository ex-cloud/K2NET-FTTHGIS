import * as React from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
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
  useViewMode,
} from "@k2net/ui";
import { CheckCircle2, Gauge, MapPin, Pencil, Plug, Plus, Radio, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { networkApi } from "../../../lib/api/network";
import { usePermissions } from "../../../hooks/use-permissions";
import { AssetDialog } from "../../../components/inventory/AssetDialogs";
import {
  InventoryDeleteDialog,
  OdpCardsGrid,
  getInventoryStatusBadgeVariant,
  type OdpRecord,
} from "../../../components/inventory/InventorySharedParts";

type StatusFilter = "ALL" | "ACTIVE" | "PLANNING" | "MAINTENANCE" | "OFFLINE";

export function OdpListPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canManage = canAccess("network.manage");
  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [addModalOpen, setAddModalOpen] = React.useState(false);
  const [editTarget, setEditTarget] = React.useState<OdpRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<OdpRecord | null>(null);

  const [viewMode, setViewMode] = useViewMode({
    storageKey: "k2net:tenant:inv-odp:view",
    defaultMode: "table",
    allowedModes: ["table", "card"] as const,
  });

  const { data: odpData, isLoading, isFetching, refetch } = useQuery<
    { content: OdpRecord[] } | OdpRecord[]
  >({
    queryKey: ["project-odps", projectId],
    queryFn: async () => {
      const projParam = projectId ? `&projectId=${encodeURIComponent(projectId)}` : "";
      return apiClient<{ content: OdpRecord[] } | OdpRecord[]>(
        `/api/v1/network/odps?size=100${projParam}`
      );
    },
    staleTime: 30 * 1000,
  });

  const odpList = React.useMemo<OdpRecord[]>(() => {
    if (!odpData) return [];
    if (Array.isArray(odpData)) return odpData;
    return Array.isArray(odpData.content) ? odpData.content : [];
  }, [odpData]);

  const filteredOdps = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return odpList.filter((item) => {
      if (statusFilter !== "ALL" && (item.status || "").toUpperCase() !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (item.code || "").toLowerCase().includes(q) ||
        (item.odcCode || "").toLowerCase().includes(q) ||
        (item.odcName || "").toLowerCase().includes(q) ||
        (item.address || "").toLowerCase().includes(q) ||
        (item.lastNote || "").toLowerCase().includes(q)
      );
    });
  }, [odpList, searchQuery, statusFilter]);

  const stats = React.useMemo(() => {
    const total = odpList.length;
    const active = odpList.filter((o) => (o.status || "").toUpperCase() === "ACTIVE").length;
    const totalPorts = odpList.reduce((acc, o) => acc + (o.totalPort || 0), 0);
    const usedPorts = odpList.reduce((acc, o) => acc + (o.usedPort || 0), 0);
    const availablePorts = Math.max(0, totalPorts - usedPorts);
    const occupancyPct = totalPorts > 0 ? Math.round((usedPorts / totalPorts) * 100) : 0;
    return { total, active, totalPorts, usedPorts, availablePorts, occupancyPct };
  }, [odpList]);

  const deleteMutation = useMutation({
    mutationFn: async (item: OdpRecord) => {
      await networkApi.deleteAsset("ODP", item.id, "Removed from ODP Inventory", projectId);
      return item;
    },
    onSuccess: (item) => {
      toast.success(t("inventory.inv_asset_deleted", { code: item.code }));
      setDeleteTarget(null);
      queryClient.invalidateQueries({ queryKey: ["project-odps", projectId] });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error_occurred"));
    },
  });

  const handleViewMap = React.useCallback(
    (item: OdpRecord) => {
      if (!projectId) return;
      navigate({
        to: "/project/$projectId/infrastructure/topology",
        params: { projectId },
        search: { focus: item.code } as Record<string, string>,
      });
    },
    [navigate, projectId]
  );

  const columns = React.useMemo<ColumnDef<OdpRecord>[]>(
    () => [
      {
        accessorKey: "code",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.odp_code")} />
        ),
        cell: ({ row }) => (
          <div className="min-w-0">
            <span className="font-mono text-xs font-semibold text-foreground block truncate">
              {row.original.code}
            </span>
            <span className="text-[11px] text-muted-foreground block truncate">
              {row.original.address || row.original.lastNote || "—"}
            </span>
          </div>
        ),
      },
      {
        accessorKey: "odcCode",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.parent_odc")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground">
            {row.original.odcCode || row.original.odcName || t("inventory.inv_unassigned")}
          </span>
        ),
      },
      {
        accessorKey: "totalPort",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.port_capacity")} />
        ),
        cell: ({ row }) => {
          const total = row.original.totalPort || 0;
          const used = row.original.usedPort || 0;
          const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
          return (
            <div className="space-y-0.5">
              <span className="font-mono text-xs font-medium text-foreground block">
                {used} / {total} {t("inventory.inv_odp_ports_unit")}
              </span>
              <span className="text-[10px] font-mono text-muted-foreground">{pct}%</span>
            </div>
          );
        },
      },
      {
        id: "ratio",
        header: () => <span>{t("inventory.splitter_ratio")}</span>,
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground">
            {row.original.totalPort ? `1:${row.original.totalPort}` : "—"}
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
            {row.original.status || "PLANNING"}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => handleViewMap(row.original)}
              className="gap-1"
            >
              <MapPin className="size-3" />
              {t("inventory.view_on_map")}
            </Button>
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
    [canManage, handleViewMap, t]
  );

  const addButton = canManage ? (
    <Button size="sm" onClick={() => setAddModalOpen(true)} className="gap-1.5">
      <Plus className="size-3.5" />
      <span>{t("inventory.add_odp")}</span>
    </Button>
  ) : undefined;

  const hasActiveFilters = Boolean(searchQuery.trim()) || statusFilter !== "ALL";

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Radio className="size-5" />}
        title={t("inventory.odp_title")}
        description={t("inventory.odp_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("inventory.core_status_active"), count: stats.active },
          { label: t("inventory.inv_odp_kpi_total"), count: stats.total, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("inventory.inv_odp_kpi_total")}
              value={isLoading ? "..." : stats.total}
              description={t("inventory.inv_odp_kpi_total_sub")}
              icon={<Radio className="size-3.5" />}
            />
            <RichKpiCard
              title={t("inventory.inv_odp_kpi_active")}
              value={isLoading ? "..." : stats.active}
              description={t("inventory.inv_odp_kpi_active_sub")}
              icon={<CheckCircle2 className="size-3.5" />}
            />
            <RichKpiCard
              title={t("inventory.inv_odp_kpi_occupancy")}
              value={isLoading ? "..." : `${stats.occupancyPct}%`}
              description={t("inventory.inv_odp_kpi_occupancy_sub")}
              icon={<Gauge className="size-3.5" />}
            />
            <RichKpiCard
              title={t("inventory.inv_odp_kpi_available")}
              value={isLoading ? "..." : stats.availablePorts}
              description={t("inventory.inv_odp_kpi_available_sub")}
              icon={<Plug className="size-3.5" />}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("inventory.inv_odp_search_placeholder")}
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
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            viewModes={["table", "card"] as const}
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
        {viewMode === "card" ? (
          <OdpCardsGrid
            items={filteredOdps}
            isLoading={isLoading}
            canManage={canManage}
            onViewMap={handleViewMap}
            onDelete={setDeleteTarget}
            emptyAction={addButton}
          />
        ) : (
          <DataTable
            columns={columns}
            data={filteredOdps}
            isLoading={isLoading}
            density="compact"
            showPagination={filteredOdps.length > 15}
            pageSize={15}
            containerClassName="border-0 rounded-none shadow-none bg-transparent"
            emptyState={{
              icon: <Radio className="size-6 text-muted-foreground/60" />,
              title: t("common.no_results"),
              description: t("inventory.odp_subtitle"),
              action: addButton,
            }}
          />
        )}
      </EnterpriseCommandCenterShell>

      <AssetDialog
        type="ODP"
        open={addModalOpen}
        onOpenChange={(open) => {
          setAddModalOpen(open);
          if (!open) setEditTarget(null);
        }}
        projectId={projectId}
        editRecord={editTarget}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ["project-odps", projectId] });
          queryClient.invalidateQueries({ queryKey: ["project-odcs", projectId] });
        }}
      />

      <InventoryDeleteDialog
        assetType="ODP"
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
