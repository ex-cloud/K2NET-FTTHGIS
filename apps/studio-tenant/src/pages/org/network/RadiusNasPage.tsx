import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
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
} from "@k2net/ui";
import { Activity, Edit3, Lock, Plus, Radio, RefreshCw, Router, Server, Terminal, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { useProjects } from "../../../hooks/useProjects";
import { useTenantSubscription } from "../../../hooks/useTenantSubscription";
import {
  DeleteNasDialog,
  MikrotikScriptModal,
  NasFormModal,
  type RadiusNasRecord,
} from "./RadiusModals";

interface RadiusSummary {
  totalNas: number;
  activeNas: number;
  maxNasQuota: number;
  activeSessions: number;
  syncedPppoeAccounts: number;
  hasRadiusFeature: boolean;
  radiusServerIp: string;
}

function buildRadiusNasColumns(opts: {
  t: ReturnType<typeof useTranslation>["t"];
  canManage: boolean;
  unlocked: boolean;
  isScriptPending: boolean;
  onOpenScript: (id: string) => void;
  onEdit: (nas: RadiusNasRecord) => void;
  onDelete: (nas: RadiusNasRecord) => void;
}): ColumnDef<RadiusNasRecord>[] {
  return [
    {
      accessorKey: "name",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("inventory.radius_nas_col_router")} />,
      cell: ({ row }) => (
        <div>
          <div className="text-xs font-medium text-foreground font-mono">{row.original.name}</div>
          <div className="text-[11px] text-muted-foreground">{row.original.projectName || "—"}</div>
        </div>
      ),
    },
    {
      accessorKey: "vendor",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("inventory.radius_nas_col_vendor")} />,
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <Badge variant="outline" className="text-[10px] font-mono">{row.original.vendor}</Badge>
          <div className="text-[10px] font-mono text-muted-foreground">{row.original.nasIdentifier || "—"}</div>
        </div>
      ),
    },
    {
      accessorKey: "wireguardIp",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("inventory.radius_nas_col_wg")} />,
      cell: ({ row }) => (
        <div className="font-mono text-xs">
          <div className="text-foreground">WG: {row.original.wireguardIp}</div>
          {row.original.nasIp && <div className="text-[10px] text-muted-foreground">NAS: {row.original.nasIp}</div>}
        </div>
      ),
    },
    {
      accessorKey: "coaPort",
      header: () => <span>{opts.t("inventory.radius_nas_col_ports")}</span>,
      cell: ({ row }) => (
        <span className="font-mono text-[11px] text-muted-foreground">
          {row.original.authPort} / {row.original.acctPort} / {row.original.coaPort}
        </span>
      ),
    },
    {
      accessorKey: "isActive",
      header: () => <span>{opts.t("common.status")}</span>,
      cell: ({ row }) => (
        <Badge variant={row.original.isActive ? "secondary" : "outline"} className="text-[10px] font-mono">
          {row.original.isActive ? opts.t("common.active") : opts.t("common.disabled")}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: () => <div className="text-right">{opts.t("common.actions")}</div>,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1">
          {opts.canManage && opts.unlocked && (
            <>
              <Button
                size="xs"
                variant="outline"
                disabled={opts.isScriptPending}
                onClick={() => opts.onOpenScript(row.original.id)}
                className="h-6 px-2 text-[11px] gap-1"
              >
                <Terminal className="size-3" />
                {opts.t("inventory.radius_nas_script_btn")}
              </Button>
              <Button size="xs" variant="ghost" onClick={() => opts.onEdit(row.original)} aria-label={opts.t("common.edit")}>
                <Edit3 className="size-3" />
              </Button>
              <Button size="xs" variant="ghost" className="text-destructive" onClick={() => opts.onDelete(row.original)} aria-label={opts.t("common.delete")}>
                <Trash2 className="size-3" />
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];
}

function RadiusNasKpiGrid({
  t,
  isLoading,
  summary,
  fallbackCount,
}: {
  t: ReturnType<typeof useTranslation>["t"];
  isLoading: boolean;
  summary: RadiusSummary | undefined;
  fallbackCount: number;
}) {
  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("inventory.radius_nas_kpi_total")}
        value={isLoading ? "..." : summary ? `${summary.totalNas} / ${summary.maxNasQuota}` : String(fallbackCount)}
        description={t("inventory.radius_nas_kpi_total_sub", {
          active: summary?.activeNas ?? 0,
          used: summary?.totalNas ?? 0,
          max: summary?.maxNasQuota ?? 0,
        })}
        icon={<Router className="size-3.5" />}
      />
      <RichKpiCard
        title={t("inventory.radius_nas_kpi_sessions")}
        value={isLoading ? "..." : summary?.activeSessions ?? 0}
        description={t("inventory.radius_nas_kpi_sessions_sub")}
        icon={<Activity className="size-3.5" />}
      />
      <RichKpiCard
        title={t("inventory.radius_nas_kpi_accounts")}
        value={isLoading ? "..." : summary?.syncedPppoeAccounts ?? 0}
        description={t("inventory.radius_nas_kpi_accounts_sub")}
        icon={<Users className="size-3.5" />}
      />
      <RichKpiCard
        title={t("inventory.radius_nas_kpi_server")}
        value={isLoading ? "..." : summary?.radiusServerIp || "—"}
        description={t("inventory.radius_nas_kpi_server_sub")}
        icon={<Server className="size-3.5" />}
      />
    </EnterpriseKpiGrid>
  );
}

export function RadiusNasPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const { canAccessRadiusAaa } = useTenantSubscription();
  const canManage = canAccess("radius.manage") || canAccess("network.manage");

  const [searchQuery, setSearchQuery] = React.useState("");
  const [projectFilter, setProjectFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<RadiusNasRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<RadiusNasRecord | null>(null);
  const [scriptData, setScriptData] = React.useState<{
    nasName: string;
    wireguardIp: string;
    wireguardPublicKey?: string;
    routerOsV7Script: string;
  } | null>(null);

  const { projects = [] } = useProjects();

  const { data: nasList = [], isLoading, isFetching, refetch } = useQuery<RadiusNasRecord[]>({
    queryKey: ["radius-nas-list", projectFilter],
    queryFn: () => {
      const qs = projectFilter !== "ALL" ? `?projectId=${encodeURIComponent(projectFilter)}` : "";
      return apiClient<RadiusNasRecord[]>(`/api/v1/radius/nas${qs}`);
    },
    staleTime: 20 * 1000,
  });

  const { data: summary } = useQuery<RadiusSummary>({
    queryKey: ["radius-summary", projectFilter],
    queryFn: () => {
      const qs = projectFilter !== "ALL" ? `?projectId=${encodeURIComponent(projectFilter)}` : "";
      return apiClient<RadiusSummary>(`/api/v1/radius/summary${qs}`);
    },
    staleTime: 20 * 1000,
  });

  const unlocked = Boolean(summary?.hasRadiusFeature || canAccessRadiusAaa);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["radius-nas-list"] });
    void queryClient.invalidateQueries({ queryKey: ["radius-summary"] });
  };

  const saveMutation = useMutation({
    mutationFn: ({ payload, editId }: { payload: Record<string, unknown>; editId?: string }) =>
      apiClient<RadiusNasRecord>(editId ? `/api/v1/radius/nas/${editId}` : "/api/v1/radius/nas", {
        method: editId ? "PUT" : "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (_, vars) => {
      setModalOpen(false);
      setEditing(null);
      toast.success(vars.editId ? t("inventory.radius_nas_updated") : t("inventory.radius_nas_created"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient(`/api/v1/radius/nas/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeleteTarget(null);
      toast.success(t("inventory.radius_nas_deleted"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const scriptMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient<{ nasName: string; wireguardIp: string; wireguardPublicKey?: string; routerOsV7Script: string }>(
        `/api/v1/radius/nas/${id}/mikrotik-script`
      ),
    onSuccess: (res) => setScriptData(res),
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const syncMutation = useMutation({
    mutationFn: () => apiClient<{ syncedAccounts: number }>("/api/v1/radius/sync-all", { method: "POST" }),
    onSuccess: (res) => {
      toast.success(t("inventory.radius_nas_sync_done", { synced: res.syncedAccounts }));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const filtered = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return nasList;
    return nasList.filter(
      (n) =>
        n.name.toLowerCase().includes(q) ||
        n.wireguardIp.toLowerCase().includes(q) ||
        (n.nasIp || "").toLowerCase().includes(q) ||
        n.vendor.toLowerCase().includes(q)
    );
  }, [nasList, searchQuery]);

  const columns = React.useMemo(
    () =>
      buildRadiusNasColumns({
        t,
        canManage,
        unlocked,
        isScriptPending: scriptMutation.isPending,
        onOpenScript: (id) => scriptMutation.mutate(id),
        onEdit: (nas) => {
          setEditing(nas);
          setModalOpen(true);
        },
        onDelete: (nas) => setDeleteTarget(nas),
      }),
    [canManage, scriptMutation, t, unlocked]
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Radio className="size-5" />}
        title={t("inventory.radius_nas_title")}
        description={t("inventory.radius_nas_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("inventory.radius_nas_kpi_total"), count: summary?.totalNas ?? nasList.length },
          { label: t("inventory.radius_nas_kpi_sessions"), count: summary?.activeSessions ?? 0, variant: "muted" },
        ]}
        kpiGrid={<RadiusNasKpiGrid t={t} isLoading={isLoading} summary={summary} fallbackCount={nasList.length} />}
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
              <Select value={projectFilter} onValueChange={setProjectFilter}>
                <SelectTrigger className="h-7 w-[170px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL" className="text-xs">{t("billing.bss_all_projects")}</SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs">{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            }
            primaryAction={
              canManage && unlocked ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={syncMutation.isPending}
                    onClick={() => syncMutation.mutate()}
                    className="h-7 px-2.5 text-xs font-medium gap-1.5"
                  >
                    <RefreshCw className="size-3.5" />
                    {t("inventory.radius_nas_sync_btn")}
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditing(null);
                      setModalOpen(true);
                    }}
                    className="h-7 px-2.5 text-xs font-medium gap-1.5"
                  >
                    <Plus className="size-3.5" />
                    {t("inventory.radius_nas_add_btn")}
                  </Button>
                </div>
              ) : undefined
            }
          />
        }
      >
        {!unlocked ? (
          <Card className="p-8 border-border/60 bg-card flex flex-col items-center text-center gap-3">
            <Lock className="size-8 text-muted-foreground" />
            <div className="space-y-1 max-w-md">
              <h3 className="text-sm font-semibold text-foreground">{t("inventory.radius_locked_title")}</h3>
              <p className="text-xs text-muted-foreground">{t("inventory.radius_locked_desc")}</p>
            </div>
            <Button size="sm" onClick={() => void navigate({ to: "/billing/marketplace" })} className="h-7 px-2.5 text-xs font-medium">
              {t("nav.billing_marketplace")}
            </Button>
          </Card>
        ) : (
          <DataTable
            columns={columns}
            data={filtered}
            isLoading={isLoading}
            density="compact"
            showPagination={filtered.length > 15}
            pageSize={15}
            containerClassName="border-0 rounded-none shadow-none bg-transparent"
            emptyState={{
              icon: <Router className="size-6 text-muted-foreground" />,
              title: t("common.no_results"),
              description: t("inventory.radius_nas_subtitle"),
            }}
          />
        )}
      </EnterpriseCommandCenterShell>

      <NasFormModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        editing={editing}
        projects={projects}
        isSubmitting={saveMutation.isPending}
        onSubmit={(payload, editId) => saveMutation.mutate({ payload, editId })}
      />
      <MikrotikScriptModal scriptData={scriptData} onClose={() => setScriptData(null)} />
      <DeleteNasDialog
        nas={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        isSubmitting={deleteMutation.isPending}
        onConfirm={(id) => deleteMutation.mutate(id)}
      />
    </>
  );
}
