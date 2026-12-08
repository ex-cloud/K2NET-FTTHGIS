import * as React from "react";
import { useParams } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Plus,
  Server,
  Trash2,
} from "lucide-react";
import {
  Badge,
  Button,
  DataTable,
  DataTableColumnHeader,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { useTranslation } from "@k2net/i18n";
import { usePermissions } from "../../../hooks/use-permissions";
import { OltTelemetryModal } from "../../../components/inventory/OltTelemetryModal";
import {
  AddOltModal,
  type CreateOltPayload,
} from "../../../components/inventory/AddOltModal";
import {
  OltCardsGrid,
  type OltItem,
} from "../../../components/inventory/OltCardsGrid";

type StatusFilter = "ALL" | "ACTIVE" | "MAINTENANCE" | "OFFLINE";

export function OltListPage() {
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
  const [selectedTelemetryOlt, setSelectedTelemetryOlt] =
    React.useState<OltItem | null>(null);
  const [oltToDelete, setOltToDelete] = React.useState<OltItem | null>(null);

  const [viewMode, setViewMode] = useViewMode({
    storageKey: "k2net:tenant:core-olt:view",
    defaultMode: "table",
    allowedModes: ["table", "card"] as const,
  });

  const queryKey = ["project-olts", projectId];

  const {
    data: oltData,
    isLoading,
    isFetching,
    refetch,
  } = useQuery<{ content: OltItem[] } | OltItem[]>({
    queryKey,
    queryFn: async () => {
      try {
        const projParam = projectId
          ? `&projectId=${encodeURIComponent(projectId)}`
          : "";
        return await apiClient<{ content: OltItem[] } | OltItem[]>(
          `/api/v1/network/olts?size=100${projParam}`
        );
      } catch (err) {
        console.warn("Failed to fetch OLTs:", err);
        return [];
      }
    },
    staleTime: 30 * 1000,
  });

  const createMutation = useMutation({
    mutationFn: (payload: CreateOltPayload) =>
      apiClient<OltItem>("/api/v1/network/olts", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      setAddModalOpen(false);
      toast.success(t("inventory.core_olt_created"));
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error"));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient<void>(
        `/api/v1/network/olts/${id}?reason=${encodeURIComponent("Removed from OLT Registry")}`,
        { method: "DELETE" }
      ),
    onSuccess: () => {
      setOltToDelete(null);
      toast.success(t("inventory.core_olt_deleted"));
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (err: unknown) => {
      toast.error((err as Error)?.message || t("common.error"));
    },
  });

  const olts = React.useMemo<OltItem[]>(() => {
    if (!oltData) return [];
    if (Array.isArray(oltData)) return oltData;
    if (Array.isArray(oltData.content)) return oltData.content;
    return [];
  }, [oltData]);

  const stats = React.useMemo(() => {
    let online = 0;
    let attention = 0;
    let totalPon = 0;
    for (const o of olts) {
      const s = (o.status || "ACTIVE").toUpperCase();
      if (s === "ACTIVE" || s === "ONLINE") online += 1;
      else attention += 1;
      totalPon += o.ponPortsTotal ?? 16;
    }
    return { online, attention, totalPon };
  }, [olts]);

  const filteredOlts = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return olts.filter((olt) => {
      const st = (olt.status || "ACTIVE").toUpperCase();
      if (statusFilter === "ACTIVE" && st !== "ACTIVE" && st !== "ONLINE") return false;
      if (statusFilter === "MAINTENANCE" && st !== "MAINTENANCE") return false;
      if (statusFilter === "OFFLINE" && st !== "OFFLINE" && st !== "DOWN") return false;
      if (!q) return true;
      return (
        (olt.name || "").toLowerCase().includes(q) ||
        (olt.code || "").toLowerCase().includes(q) ||
        (olt.ipAddress || "").toLowerCase().includes(q) ||
        (olt.brand || "").toLowerCase().includes(q) ||
        (olt.model || "").toLowerCase().includes(q)
      );
    });
  }, [olts, searchQuery, statusFilter]);

  const hasActiveFilters = Boolean(searchQuery.trim()) || statusFilter !== "ALL";

  const columns = React.useMemo<ColumnDef<OltItem>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.olt_name")} />
        ),
        cell: ({ row }) => (
          <div className="min-w-0 max-w-[260px]">
            <div className="font-semibold text-xs text-foreground truncate">
              {row.original.name || row.original.code}
            </div>
            <div className="text-[11px] font-mono text-muted-foreground truncate">
              {row.original.code}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "brand",
        header: t("inventory.vendor"),
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground">
            {row.original.brand || row.original.model || "GPON / EPON"}
          </span>
        ),
      },
      {
        accessorKey: "ipAddress",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("inventory.ip_address")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground">
            {row.original.ipAddress || "—"}
          </span>
        ),
      },
      {
        accessorKey: "ponPortsTotal",
        header: t("inventory.pon_ports"),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground">
            {row.original.ponPortsUsed ?? 0} / {row.original.ponPortsTotal ?? 16}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("common.status")} />
        ),
        cell: ({ row }) => {
          const st = (row.original.status || "ACTIVE").toUpperCase();
          const healthy = st === "ACTIVE" || st === "ONLINE";
          return (
            <Badge
              variant="outline"
              className={
                healthy
                  ? "text-[10px] font-mono h-5 px-1.5 bg-primary/10 text-primary border-primary/20"
                  : "text-[10px] font-mono h-5 px-1.5 bg-muted/40 text-muted-foreground border-border"
              }
            >
              {st}
            </Badge>
          );
        },
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setSelectedTelemetryOlt(row.original)}
              className="h-6 px-2 text-[11px] gap-1 cursor-pointer"
            >
              <Activity className="size-3" />
              <span>{t("inventory.btn_telemetry")}</span>
            </Button>
            {canManage && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setOltToDelete(row.original)}
                aria-label={t("common.delete")}
                className="h-6 px-2 text-[11px] text-destructive hover:bg-destructive/10 hover:text-destructive border-border cursor-pointer"
              >
                <Trash2 className="size-3" />
              </Button>
            )}
          </div>
        ),
      },
    ],
    [t, canManage]
  );

  const addOltButton = canManage ? (
    <Button
      size="sm"
      onClick={() => setAddModalOpen(true)}
      className="h-7 px-2.5 text-xs font-medium gap-1.5 shadow-xs cursor-pointer"
    >
      <Plus className="size-3.5" />
      <span>{t("inventory.add_olt")}</span>
    </Button>
  ) : undefined;

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Server className="h-5 w-5" />}
        title={t("inventory.olt_title")}
        description={t("inventory.olt_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("inventory.core_kpi_online_olts"), count: stats.online },
          { label: t("inventory.core_kpi_total_olts"), count: olts.length, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("inventory.core_kpi_total_olts")}
              icon={<Server className="size-3.5" />}
              value={isLoading ? "..." : olts.length}
              description={t("inventory.core_kpi_total_olts_sub")}
            />
            <RichKpiCard
              title={t("inventory.core_kpi_online_olts")}
              icon={<CheckCircle2 className="size-3.5" />}
              value={isLoading ? "..." : stats.online}
              description={t("inventory.core_kpi_online_olts_sub")}
            />
            <RichKpiCard
              title={t("inventory.core_kpi_pon_ports")}
              icon={<Cpu className="size-3.5" />}
              value={isLoading ? "..." : stats.totalPon}
              description={t("inventory.core_kpi_pon_ports_sub")}
            />
            <RichKpiCard
              title={t("inventory.core_kpi_attention")}
              icon={<AlertTriangle className="size-3.5" />}
              value={isLoading ? "..." : stats.attention}
              description={t("inventory.core_kpi_attention_sub")}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("inventory.core_olt_search_placeholder")}
            clearSearchLabel={t("common.clear_search")}
            hasActiveFilters={hasActiveFilters}
            onResetFilters={() => {
              setSearchQuery("");
              setStatusFilter("ALL");
            }}
            resetLabel={t("common.reset")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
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
                <SelectTrigger className="h-7 text-xs w-[140px] bg-card border-border/80">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-popover border-border text-foreground text-xs">
                  <SelectItem value="ALL">{t("inventory.core_all_statuses")}</SelectItem>
                  <SelectItem value="ACTIVE">{t("inventory.core_status_active")}</SelectItem>
                  <SelectItem value="MAINTENANCE">{t("inventory.core_status_maintenance")}</SelectItem>
                  <SelectItem value="OFFLINE">{t("inventory.core_status_offline")}</SelectItem>
                </SelectContent>
              </Select>
            }
            primaryAction={addOltButton}
          />
        }
      >
        {viewMode === "card" ? (
          <OltCardsGrid
            items={filteredOlts}
            isLoading={isLoading}
            canManage={canManage}
            emptyAction={addOltButton}
            onInspectTelemetry={setSelectedTelemetryOlt}
            onRequestDelete={setOltToDelete}
          />
        ) : (
          <DataTable
            columns={columns}
            data={filteredOlts}
            isLoading={isLoading}
            density="compact"
            showPagination={filteredOlts.length > 15}
            pageSize={15}
            containerClassName="border-0 rounded-none shadow-none bg-transparent"
            emptyState={{
              icon: <Server className="size-6 text-muted-foreground/60" />,
              title: t("common.no_results"),
              description: t("inventory.olt_subtitle"),
              action: addOltButton,
            }}
          />
        )}
      </EnterpriseCommandCenterShell>

      <AddOltModal
        open={addModalOpen}
        onOpenChange={setAddModalOpen}
        projectId={projectId}
        isSubmitting={createMutation.isPending}
        onSubmit={(payload) => createMutation.mutate(payload)}
      />

      <OltTelemetryModal
        open={Boolean(selectedTelemetryOlt)}
        onOpenChange={(open) => {
          if (!open) setSelectedTelemetryOlt(null);
        }}
        olt={
          selectedTelemetryOlt
            ? {
                id: selectedTelemetryOlt.id,
                code: selectedTelemetryOlt.code,
                name: selectedTelemetryOlt.name || selectedTelemetryOlt.code,
                ipAddress: selectedTelemetryOlt.ipAddress,
              }
            : null
        }
      />

      <Dialog
        open={Boolean(oltToDelete)}
        onOpenChange={(open) => {
          if (!open) setOltToDelete(null);
        }}
      >
        <DialogContent className="sm:max-w-md border-border bg-card">
          <DialogHeader>
            <DialogTitle>{t("inventory.core_olt_delete_title")}</DialogTitle>
            <DialogDescription>
              {oltToDelete
                ? t("inventory.core_olt_delete_desc", {
                    name: oltToDelete.name || oltToDelete.code,
                    code: oltToDelete.code,
                  })
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOltToDelete(null)}
              className="h-7 px-2.5 text-xs cursor-pointer"
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (oltToDelete) deleteMutation.mutate(oltToDelete.id);
              }}
              className="h-7 px-2.5 text-xs cursor-pointer"
            >
              {deleteMutation.isPending ? t("common.processing") : t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
