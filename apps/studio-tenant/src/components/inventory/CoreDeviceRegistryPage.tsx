import * as React from "react";
import { useParams } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Globe,
  Plus,
  Router,
  Server,
  Trash2,
} from "lucide-react";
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiClient } from "../../lib/api-client";
import { useTranslation } from "@k2net/i18n";
import { usePermissions } from "../../hooks/use-permissions";
import {
  CORE_DEVICE_CONFIG,
  CoreDeviceCardGrid,
  CoreDeviceDeleteDialog,
  CoreDeviceFormDialog,
  isDeviceHealthy,
  resolveDeviceStatus,
  type CoreDeviceItem,
  type CoreDeviceKind,
} from "./CoreDeviceParts";

type TranslateFn = ReturnType<typeof useTranslation>["t"];

function buildCoreDeviceColumns(
  kind: CoreDeviceKind,
  t: TranslateFn,
  canManage: boolean,
  onRequestDelete: (item: CoreDeviceItem) => void
): ColumnDef<CoreDeviceItem>[] {
  const cfg = CORE_DEVICE_CONFIG[kind];
  return [
    {
      accessorKey: "name",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t(cfg.nameColKey)} />
      ),
      cell: ({ row }) => (
        <div className="min-w-0 max-w-[260px]">
          <div className="font-semibold text-xs text-foreground truncate">
            {row.original.name}
          </div>
          <div className="text-[11px] font-mono text-muted-foreground truncate">
            {row.original.code || "—"}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "ip",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("inventory.ip_address")} />
      ),
      cell: ({ row }) => (
        <span className="font-mono text-xs text-foreground">
          {row.original.ip || "—"}
        </span>
      ),
    },
    {
      id: "meta",
      header: t(cfg.metaColKey),
      cell: ({ row }) => (
        <Badge
          variant="outline"
          className="font-mono text-[10px] h-5 px-1.5 border-border/80 bg-muted/30"
        >
          {kind === "router"
            ? row.original.role || cfg.defaultMeta
            : row.original.service || cfg.defaultMeta}
        </Badge>
      ),
    },
    {
      accessorKey: "status",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("common.status")} />
      ),
      cell: ({ row }) => {
        const st = resolveDeviceStatus(row.original, cfg.defaultStatus);
        return (
          <Badge
            variant="outline"
            className={
              isDeviceHealthy(st)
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
      cell: ({ row }) =>
        canManage ? (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => onRequestDelete(row.original)}
              aria-label={t("common.delete")}
              className="h-6 px-2 text-[11px] text-destructive hover:bg-destructive/10 hover:text-destructive border-border cursor-pointer"
            >
              <Trash2 className="size-3" />
            </Button>
          </div>
        ) : null,
    },
  ];
}

function computeDeviceStats(kind: CoreDeviceKind, devices: CoreDeviceItem[]) {
  const cfg = CORE_DEVICE_CONFIG[kind];
  let healthy = 0;
  let secondary = 0;
  let attention = 0;
  for (const d of devices) {
    const st = resolveDeviceStatus(d, cfg.defaultStatus);
    if (isDeviceHealthy(st)) healthy += 1;
    else attention += 1;
    if (kind === "router") {
      const r = (d.role || cfg.defaultMeta).toUpperCase();
      if (r.includes("CORE") || r.includes("BGP")) secondary += 1;
    } else if (d.ip) {
      secondary += 1;
    }
  }
  return { healthy, secondary, attention };
}

export function CoreDeviceRegistryPage({ kind }: { kind: CoreDeviceKind }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canManage = canAccess("network.manage");
  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";

  const cfg = CORE_DEVICE_CONFIG[kind];
  const endpoint = cfg.endpoint;
  const queryKey = ["project-core-devices", endpoint, projectId];

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [deviceToDelete, setDeviceToDelete] = React.useState<CoreDeviceItem | null>(null);

  const [viewMode, setViewMode] = useViewMode({
    storageKey: cfg.storageKey,
    defaultMode: "table",
    allowedModes: ["table", "card"] as const,
  });

  const { data: rawData, isLoading, isFetching, refetch } = useQuery<
    { content: CoreDeviceItem[] } | CoreDeviceItem[]
  >({
    queryKey,
    queryFn: async () => {
      const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
      return apiClient<{ content: CoreDeviceItem[] } | CoreDeviceItem[]>(`${endpoint}${qs}`);
    },
    staleTime: 30 * 1000,
  });

  const devices = React.useMemo<CoreDeviceItem[]>(() => {
    if (!rawData) return [];
    if (Array.isArray(rawData)) return rawData;
    return Array.isArray(rawData.content) ? rawData.content : [];
  }, [rawData]);

  const createMutation = useMutation({
    mutationFn: (values: { code: string; name: string; ip: string; meta: string }) =>
      apiClient<CoreDeviceItem>(endpoint, {
        method: "POST",
        body: JSON.stringify({
          projectId,
          code: values.code || undefined,
          name: values.name,
          ip: values.ip || undefined,
          role: kind === "router" ? values.meta || cfg.defaultMeta : undefined,
          service: kind === "server" ? values.meta || cfg.defaultMeta : undefined,
          status: cfg.defaultStatus,
        }),
      }),
    onSuccess: () => {
      setCreateOpen(false);
      toast.success(t(cfg.createdToastKey));
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error")),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient<void>(`${endpoint}/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeviceToDelete(null);
      toast.success(t(cfg.deletedToastKey));
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error")),
  });

  const stats = React.useMemo(() => computeDeviceStats(kind, devices), [kind, devices]);

  const filtered = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return devices.filter((d) => {
      const st = resolveDeviceStatus(d, cfg.defaultStatus);
      if (statusFilter !== "ALL" && st !== statusFilter) return false;
      if (!q) return true;
      return (
        (d.name || "").toLowerCase().includes(q) ||
        (d.code || "").toLowerCase().includes(q) ||
        (d.ip || "").toLowerCase().includes(q) ||
        (d.role || "").toLowerCase().includes(q) ||
        (d.service || "").toLowerCase().includes(q)
      );
    });
  }, [devices, searchQuery, statusFilter, cfg.defaultStatus]);

  const columns = React.useMemo(
    () => buildCoreDeviceColumns(kind, t, canManage, setDeviceToDelete),
    [kind, t, canManage]
  );

  const Icon = kind === "router" ? Router : Server;
  const SecondaryIcon = kind === "router" ? Cpu : Globe;
  const hasActiveFilters = Boolean(searchQuery.trim()) || statusFilter !== "ALL";
  const addButton = canManage ? (
    <Button
      size="sm"
      onClick={() => setCreateOpen(true)}
      className="h-7 px-2.5 text-xs font-medium gap-1.5 shadow-xs cursor-pointer"
    >
      <Plus className="size-3.5" />
      <span>{t(cfg.addBtnKey)}</span>
    </Button>
  ) : undefined;

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Icon className="h-5 w-5" />}
        title={t(cfg.titleKey)}
        description={t(cfg.subtitleKey)}
        compactView={compactView}
        metaChips={[
          { label: t(cfg.kpiHealthyKey), count: stats.healthy },
          { label: t(cfg.kpiTotalKey), count: devices.length, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t(cfg.kpiTotalKey)}
              icon={<Icon className="size-3.5" />}
              value={isLoading ? "..." : devices.length}
              description={t(cfg.kpiTotalSubKey)}
            />
            <RichKpiCard
              title={t(cfg.kpiHealthyKey)}
              icon={<CheckCircle2 className="size-3.5" />}
              value={isLoading ? "..." : stats.healthy}
              description={t(cfg.kpiHealthySubKey)}
            />
            <RichKpiCard
              title={t(cfg.kpiSecondaryKey)}
              icon={<SecondaryIcon className="size-3.5" />}
              value={isLoading ? "..." : stats.secondary}
              description={t(cfg.kpiSecondarySubKey)}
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
            searchPlaceholder={t(cfg.searchPlaceholderKey)}
            clearSearchLabel={t("common.clear_search")}
            hasActiveFilters={hasActiveFilters}
            onResetFilters={() => {
              setSearchQuery("");
              setStatusFilter("ALL");
            }}
            resetLabel={t("common.reset")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
            compactViewLabel={compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            viewModes={["table", "card"] as const}
            onRefresh={() => void refetch()}
            isRefreshing={isFetching}
            refreshLabel={t("common.refresh")}
            filters={
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-7 text-xs w-[140px] bg-card border-border/80">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-popover border-border text-foreground text-xs">
                  <SelectItem value="ALL">{t("inventory.core_all_statuses")}</SelectItem>
                  <SelectItem value={cfg.defaultStatus}>{t(cfg.statusPrimaryKey)}</SelectItem>
                  <SelectItem value="MAINTENANCE">{t("inventory.core_status_maintenance")}</SelectItem>
                  <SelectItem value="OFFLINE">{t("inventory.core_status_offline")}</SelectItem>
                </SelectContent>
              </Select>
            }
            primaryAction={addButton}
          />
        }
      >
        {viewMode === "card" ? (
          <CoreDeviceCardGrid
            kind={kind}
            items={filtered}
            isLoading={isLoading}
            canManage={canManage}
            emptyAction={addButton}
            onRequestDelete={setDeviceToDelete}
          />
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
              icon: <Icon className="size-6 text-muted-foreground/60" />,
              title: t("common.no_results"),
              description: t(cfg.subtitleKey),
              action: addButton,
            }}
          />
        )}
      </EnterpriseCommandCenterShell>

      <CoreDeviceFormDialog
        kind={kind}
        open={createOpen}
        onOpenChange={setCreateOpen}
        isSubmitting={createMutation.isPending}
        onSubmit={(values) => createMutation.mutate(values)}
      />

      <CoreDeviceDeleteDialog
        kind={kind}
        device={deviceToDelete}
        onClose={() => setDeviceToDelete(null)}
        isPending={deleteMutation.isPending}
        onConfirm={(id) => deleteMutation.mutate(id)}
      />
    </>
  );
}
