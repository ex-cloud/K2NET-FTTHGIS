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
} from "@k2net/ui";
import {
  Box,
  CheckCircle2,
  GitMerge,
  Layers,
  Pencil,
  Plus,
  Spline,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { ConfirmDeleteOspDialog, type NetworkPoleRecord } from "./PoleModals";
import { ClosureFormModal, type JointClosureRecord } from "./ClosureModals";

export function ClosuresListPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";
  const { canAccess } = usePermissions();
  const canManage = canAccess("network.osp.manage") || canAccess("network.manage");

  const [searchQuery, setSearchQuery] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingClosure, setEditingClosure] = React.useState<JointClosureRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<JointClosureRecord | null>(null);

  const { data: closuresPage, isLoading, isFetching, refetch } = useQuery<{ content?: JointClosureRecord[] }>({
    queryKey: ["project-closures", projectId],
    enabled: Boolean(projectId),
    queryFn: () =>
      apiClient<{ content?: JointClosureRecord[] }>(
        `/api/v1/network/closures?size=200&projectId=${encodeURIComponent(projectId)}`
      ),
    staleTime: 20 * 1000,
  });

  const { data: polesPage } = useQuery<{ content?: NetworkPoleRecord[] }>({
    queryKey: ["project-poles", projectId],
    enabled: Boolean(projectId),
    queryFn: () =>
      apiClient<{ content?: NetworkPoleRecord[] }>(
        `/api/v1/network/poles?size=200&projectId=${encodeURIComponent(projectId)}`
      ),
    staleTime: 60 * 1000,
  });

  const closures = React.useMemo(() => closuresPage?.content || [], [closuresPage]);
  const poles = React.useMemo(() => polesPage?.content || [], [polesPage]);

  const saveMutation = useMutation({
    mutationFn: ({ payload, editId }: { payload: Record<string, unknown>; editId?: string }) =>
      editId
        ? apiClient(`/api/v1/network/closures/${editId}`, { method: "PUT", body: JSON.stringify(payload) })
        : apiClient("/api/v1/network/closures", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: (_, vars) => {
      setModalOpen(false);
      setEditingClosure(null);
      toast.success(vars.editId ? t("inventory.closures_updated") : t("inventory.closures_created"));
      void queryClient.invalidateQueries({ queryKey: ["project-closures", projectId] });
      void queryClient.invalidateQueries({ queryKey: ["project-poles", projectId] });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient(`/api/v1/network/closures/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeleteTarget(null);
      toast.success(t("inventory.closures_deleted"));
      void queryClient.invalidateQueries({ queryKey: ["project-closures", projectId] });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const filtered = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return closures.filter((c) => {
      const matchesQ =
        !q || c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || (c.poleCode || "").toLowerCase().includes(q);
      const matchesType = typeFilter === "ALL" || c.closureType === typeFilter;
      return matchesQ && matchesType;
    });
  }, [closures, searchQuery, typeFilter]);

  const totalTrays = React.useMemo(() => closures.reduce((acc, c) => acc + (c.trayCapacity || 0), 0), [closures]);
  const totalCores = React.useMemo(() => closures.reduce((acc, c) => acc + (c.coreCapacity || 0), 0), [closures]);
  const activeCount = React.useMemo(() => closures.filter((c) => c.status === "ACTIVE").length, [closures]);

  const columns = React.useMemo<ColumnDef<JointClosureRecord>[]>(
    () => [
      {
        accessorKey: "code",
        header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.asset_code")} />,
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-semibold text-foreground">{row.original.code}</div>
            <div className="text-[11px] text-muted-foreground">{row.original.name}</div>
          </div>
        ),
      },
      {
        accessorKey: "closureType",
        header: () => <span>{t("inventory.closures_type")}</span>,
        cell: ({ row }) => <Badge variant="outline" className="text-[10px] font-mono">{row.original.closureType}</Badge>,
      },
      {
        accessorKey: "poleCode",
        header: () => <span>{t("inventory.poles_tab_poles")}</span>,
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground">
            {row.original.poleCode || t("inventory.none_unassigned")}
          </span>
        ),
      },
      {
        id: "capacity",
        header: () => <span>{t("inventory.closures_cores")}</span>,
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground">
            {row.original.trayCapacity}T · {row.original.coreCapacity}c · {row.original.spliceCount ?? 0} splices
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: () => <span>{t("common.status")}</span>,
        cell: ({ row }) => <Badge variant="secondary" className="text-[10px] font-mono">{row.original.status}</Badge>,
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1">
            <Button
              size="xs"
              variant="outline"
              onClick={() => void navigate({ to: "/project/$projectId/infrastructure/splicing", params: { projectId } })}
              className="h-6 px-2 text-[11px] gap-1"
            >
              <GitMerge className="size-3" />
              {t("inventory.closures_open_matrix")}
            </Button>
            {canManage && (
              <>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setEditingClosure(row.original);
                    setModalOpen(true);
                  }}
                >
                  <Pencil className="size-3" />
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  className="text-destructive"
                  onClick={() => setDeleteTarget(row.original)}
                >
                  <Trash2 className="size-3" />
                </Button>
              </>
            )}
          </div>
        ),
      },
    ],
    [canManage, navigate, projectId, t]
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Box className="size-5" />}
        title={t("inventory.closures_title")}
        description={t("inventory.closures_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("inventory.closures_kpi_total"), count: closures.length },
          { label: t("inventory.closures_kpi_active"), count: activeCount, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("inventory.closures_kpi_total")}
              value={isLoading ? "..." : closures.length}
              description={t("inventory.closures_kpi_total_sub")}
              icon={<Box className="size-3.5" />}
            />
            <RichKpiCard
              title={t("inventory.closures_kpi_active")}
              value={isLoading ? "..." : activeCount}
              description={t("inventory.closures_kpi_active_sub")}
              icon={<CheckCircle2 className="size-3.5" />}
            />
            <RichKpiCard
              title={t("inventory.closures_kpi_trays")}
              value={isLoading ? "..." : totalTrays}
              description={t("inventory.closures_kpi_trays_sub")}
              icon={<Layers className="size-3.5" />}
            />
            <RichKpiCard
              title={t("inventory.closures_kpi_cores")}
              value={isLoading ? "..." : totalCores}
              description={t("inventory.closures_kpi_cores_sub")}
              icon={<Spline className="size-3.5" />}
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
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger className="h-7 w-[140px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL" className="text-xs">{t("common.all")}</SelectItem>
                  <SelectItem value="DOME" className="text-xs">DOME</SelectItem>
                  <SelectItem value="INLINE" className="text-xs">INLINE</SelectItem>
                  <SelectItem value="NAP" className="text-xs">NAP</SelectItem>
                  <SelectItem value="SPLICE_BOX" className="text-xs">SPLICE_BOX</SelectItem>
                </SelectContent>
              </Select>
            }
            primaryAction={
              canManage ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingClosure(null);
                    setModalOpen(true);
                  }}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5"
                >
                  <Plus className="size-3.5" />
                  {t("inventory.closures_add_btn")}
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
            icon: <Box className="size-6 text-muted-foreground" />,
            title: t("common.no_results"),
            description: t("inventory.closures_subtitle"),
          }}
        />
      </EnterpriseCommandCenterShell>

      <ClosureFormModal
        open={modalOpen}
        onOpenChange={(o) => {
          setModalOpen(o);
          if (!o) setEditingClosure(null);
        }}
        projectId={projectId}
        poles={poles}
        editingClosure={editingClosure}
        isSubmitting={saveMutation.isPending}
        onSubmit={(payload, editId) => saveMutation.mutate({ payload, editId })}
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
