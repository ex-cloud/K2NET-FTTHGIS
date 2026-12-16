import * as React from "react";
import { useParams } from "@tanstack/react-router";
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
  type ColumnDef,
} from "@k2net/ui";
import { Cpu, Zap, AlertTriangle, WifiOff, Plus, RefreshCw, Activity, KeyRound, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import {
  IotDeviceFormModal,
  IotOneTimeTokenDialog,
  IotRecordReadingModal,
  IotConfirmDialog,
  type IotDeviceRecord,
  type IotReadingRecord,
} from "./IotTelemetryModals";

export function IotTelemetryPage() {
  const { projectId } = useParams({ strict: false }) as { projectId: string };
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canManage = canAccess("iot.manage") || canAccess("network.manage");

  const [activeTab, setActiveTab] = React.useState<"devices" | "readings">("devices");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [compactView, setCompactView] = React.useState(false);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<IotDeviceRecord | null>(null);
  const [tokenInfo, setTokenInfo] = React.useState<{ deviceCode: string; token: string } | null>(null);
  const [readingTarget, setReadingTarget] = React.useState<IotDeviceRecord | null>(null);
  const [rotateTarget, setRotateTarget] = React.useState<IotDeviceRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<IotDeviceRecord | null>(null);

  const { data: summary } = useQuery<{ totalDevices: number; onlineDevices: number; alarmDevices: number; offlineDevices: number }>({
    queryKey: ["iot-summary", projectId],
    queryFn: () => apiClient(`/api/v1/iot/summary?projectId=${encodeURIComponent(projectId)}`),
    staleTime: 15 * 1000,
  });

  const { data: devicesPage, isLoading: loadingDevices, isFetching, refetch: refetchDevices } = useQuery<{ content?: IotDeviceRecord[] }>({
    queryKey: ["iot-devices", projectId],
    queryFn: () => apiClient(`/api/v1/iot/devices?projectId=${encodeURIComponent(projectId)}&size=100`),
    staleTime: 15 * 1000,
  });

  const { data: readingsPage, isLoading: loadingReadings, refetch: refetchReadings } = useQuery<{ content?: IotReadingRecord[] }>({
    queryKey: ["iot-readings", projectId],
    queryFn: () => apiClient(`/api/v1/iot/readings?projectId=${encodeURIComponent(projectId)}&size=100`),
    staleTime: 15 * 1000,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["iot-summary", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["iot-devices", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["iot-readings", projectId] });
  };

  const saveMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editing
        ? apiClient<IotDeviceRecord>(`/api/v1/iot/devices/${editing.id}`, { method: "PUT", body: JSON.stringify(payload) })
        : apiClient<IotDeviceRecord>("/api/v1/iot/devices", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: (res) => {
      toast.success(editing ? t("inventory.iot_toast_updated") : t("inventory.iot_toast_created"));
      setFormOpen(false);
      setEditing(null);
      if (res?.oneTimeIngestToken) {
        setTokenInfo({ deviceCode: res.deviceCode, token: res.oneTimeIngestToken });
      }
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const pollMutation = useMutation({
    mutationFn: (id: string) => apiClient<IotDeviceRecord>(`/api/v1/iot/devices/${id}/poll`, { method: "POST" }),
    onSuccess: () => {
      toast.success(t("inventory.iot_toast_polled"));
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const recordReadingMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Record<string, unknown> }) =>
      apiClient<IotDeviceRecord>(`/api/v1/iot/devices/${id}/readings`, { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      toast.success(t("inventory.iot_toast_reading_saved"));
      setReadingTarget(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const rotateMutation = useMutation({
    mutationFn: (id: string) => apiClient<IotDeviceRecord>(`/api/v1/iot/devices/${id}/rotate-token`, { method: "POST" }),
    onSuccess: (res) => {
      toast.success(t("inventory.iot_toast_rotated"));
      setRotateTarget(null);
      if (res?.oneTimeIngestToken) setTokenInfo({ deviceCode: res.deviceCode, token: res.oneTimeIngestToken });
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient<void>(`/api/v1/iot/devices/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success(t("inventory.iot_toast_deleted"));
      setDeleteTarget(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const devices = React.useMemo(() => {
    const raw = devicesPage?.content || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((d) => [d.deviceCode, d.name, d.assetCode, d.assetType, d.status, d.lastAlarmMessage || ""].join(" ").toLowerCase().includes(q));
  }, [devicesPage, searchQuery]);

  const readings = React.useMemo(() => {
    const raw = readingsPage?.content || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((r) => [r.deviceCode, r.assetCode, r.source, r.severity, r.alertMessage || ""].join(" ").toLowerCase().includes(q));
  }, [readingsPage, searchQuery]);

  const deviceColumns = React.useMemo<ColumnDef<IotDeviceRecord>[]>(() => [
    {
      accessorKey: "deviceCode",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.iot_col_device")} />,
      cell: ({ row }) => (
        <div>
          <div className="text-xs font-medium text-foreground">{row.original.name}</div>
          <div className="text-[11px] font-mono text-muted-foreground">
            {row.original.deviceCode} · {row.original.assetType}: {row.original.assetCode}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "dcVoltageV",
      header: t("inventory.iot_col_power"),
      cell: ({ row }) => (
        <div className="text-[11px] font-mono space-y-0.5">
          <div>
            PLN: {row.original.acPowerPresent == null ? "—" : row.original.acPowerPresent ? "AC OK" : "AC FAIL"} · DC:{" "}
            {row.original.dcVoltageV != null ? `${row.original.dcVoltageV}V` : "—"}
          </div>
          <div className="text-muted-foreground">
            Batt: {row.original.batterySocPct != null ? `${row.original.batterySocPct}%` : "—"}
            {row.original.gensetRunning ? " · GENSET ON" : ""}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "temperatureC",
      header: t("inventory.iot_col_env"),
      cell: ({ row }) => (
        <div className="text-[11px] font-mono space-y-0.5">
          <div>Temp: {row.original.temperatureC != null ? `${row.original.temperatureC}°C` : "—"}</div>
          <div className="text-muted-foreground">
            Door: {row.original.doorOpen ? "OPEN" : "CLOSED"} · Flood: {row.original.waterFloodDetected ? "ALERT" : "DRY"}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: t("inventory.outage_col_status"),
      cell: ({ row }) => (
        <div className="space-y-0.5 max-w-[200px]">
          <Badge variant={row.original.status === "ALARM" || row.original.status === "OFFLINE" ? "destructive" : "outline"} className="text-[10px] font-medium font-mono">
            {row.original.status}
          </Badge>
          {row.original.lastAlarmMessage && (
            <div className="text-[10px] text-destructive truncate" title={row.original.lastAlarmMessage}>
              {row.original.lastAlarmMessage}
            </div>
          )}
        </div>
      ),
    },
    {
      id: "actions",
      header: () => <div className="text-right">{t("common.actions")}</div>,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1">
          {canManage && (
            <>
              <Button size="xs" variant="outline" onClick={() => setReadingTarget(row.original)} className="h-6 px-2 text-[11px] gap-1">
                <Activity className="size-3" />
                {t("inventory.iot_btn_push_reading")}
              </Button>
              {row.original.snmpHost && (
                <Button size="xs" variant="outline" disabled={pollMutation.isPending} onClick={() => pollMutation.mutate(row.original.id)} className="h-6 px-2 text-[11px] gap-1">
                  <RefreshCw className="size-3" />
                  {t("inventory.iot_btn_poll_snmp")}
                </Button>
              )}
              <Button size="xs" variant="ghost" onClick={() => setRotateTarget(row.original)} title={t("inventory.iot_btn_rotate_token")} className="h-6 px-2">
                <KeyRound className="size-3" />
              </Button>
              <Button size="xs" variant="ghost" onClick={() => { setEditing(row.original); setFormOpen(true); }} className="h-6 px-2">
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
  ], [t, canManage, pollMutation]);

  const readingColumns = React.useMemo<ColumnDef<IotReadingRecord>[]>(() => [
    {
      accessorKey: "recordedAt",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.iot_col_reading_time")} />,
      cell: ({ row }) => (
        <div className="text-xs font-mono">
          <div>{new Date(row.original.recordedAt).toLocaleString()}</div>
          <div className="text-[11px] text-muted-foreground">{row.original.deviceCode} · {row.original.source}</div>
        </div>
      ),
    },
    {
      accessorKey: "dcVoltageV",
      header: t("inventory.iot_col_reading_metrics"),
      cell: ({ row }) => (
        <div className="text-[11px] font-mono text-muted-foreground">
          PLN: {row.original.acPowerPresent == null ? "—" : row.original.acPowerPresent ? "OK" : "FAIL"} · DC: {row.original.dcVoltageV ?? "—"}V · Batt: {row.original.batterySocPct ?? "—"}% · Temp: {row.original.temperatureC ?? "—"}°C
        </div>
      ),
    },
    {
      accessorKey: "severity",
      header: t("inventory.iot_col_reading_alert"),
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <Badge variant={row.original.severity === "CRITICAL" ? "destructive" : row.original.severity === "WARNING" ? "secondary" : "outline"} className="text-[10px] font-medium font-mono">
            {row.original.severity}
          </Badge>
          {row.original.alertMessage && <div className="text-[11px] text-muted-foreground">{row.original.alertMessage}</div>}
        </div>
      ),
    },
  ], [t]);

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Zap className="size-5" />}
        title={t("inventory.iot_title")}
        description={t("inventory.iot_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("inventory.iot_kpi_total"), count: summary?.totalDevices ?? devices.length },
          { label: t("inventory.iot_kpi_alarms"), count: summary?.alarmDevices ?? 0, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard title={t("inventory.iot_kpi_total")} value={String(summary?.totalDevices ?? devices.length)} description={t("inventory.iot_kpi_total_sub")} icon={<Cpu className="size-4" />} />
            <RichKpiCard title={t("inventory.iot_kpi_online")} value={String(summary?.onlineDevices ?? 0)} description={t("inventory.iot_kpi_online_sub")} icon={<Zap className="size-4" />} />
            <RichKpiCard title={t("inventory.iot_kpi_alarms")} value={String(summary?.alarmDevices ?? 0)} description={t("inventory.iot_kpi_alarms_sub")} icon={<AlertTriangle className="size-4" />} />
            <RichKpiCard title={t("inventory.iot_kpi_offline")} value={String(summary?.offlineDevices ?? 0)} description={t("inventory.iot_kpi_offline_sub")} icon={<WifiOff className="size-4" />} />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t("common.search")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
            onRefresh={() => { void refetchDevices(); void refetchReadings(); }}
            isRefreshing={isFetching}
            filters={
              <div className="inline-flex items-center rounded-md border border-border bg-muted/40 p-0.5">
                {(["devices", "readings"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    className={`h-6 rounded-sm px-2.5 text-xs font-medium transition-colors ${
                      activeTab === tab ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {tab === "devices" ? t("inventory.iot_tab_devices") : t("inventory.iot_tab_readings")}
                  </button>
                ))}
              </div>
            }
            primaryAction={
              canManage ? (
                <Button size="sm" onClick={() => { setEditing(null); setFormOpen(true); }} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                  <Plus className="size-3.5" />
                  {t("inventory.iot_btn_register")}
                </Button>
              ) : undefined
            }
          />
        }
      >
        {activeTab === "devices" ? (
          <DataTable columns={deviceColumns} data={devices} isLoading={loadingDevices} density="compact" containerClassName="border-0 rounded-none shadow-none bg-transparent" />
        ) : (
          <DataTable columns={readingColumns} data={readings} isLoading={loadingReadings} density="compact" containerClassName="border-0 rounded-none shadow-none bg-transparent" />
        )}
      </EnterpriseCommandCenterShell>

      <IotDeviceFormModal open={formOpen} onOpenChange={(o) => { setFormOpen(o); if (!o) setEditing(null); }} projectId={projectId} editing={editing} isSubmitting={saveMutation.isPending} onSubmit={(p) => saveMutation.mutate(p)} />
      <IotOneTimeTokenDialog tokenInfo={tokenInfo} onClose={() => setTokenInfo(null)} />
      <IotRecordReadingModal device={readingTarget} onClose={() => setReadingTarget(null)} isSubmitting={recordReadingMutation.isPending} onSubmit={(id, payload) => recordReadingMutation.mutate({ id, payload })} />
      <IotConfirmDialog
        open={Boolean(rotateTarget)}
        title={t("inventory.iot_rotate_title")}
        description={t("inventory.iot_rotate_desc", { code: rotateTarget?.deviceCode || "" })}
        confirmLabel={t("inventory.iot_btn_rotate_token")}
        isSubmitting={rotateMutation.isPending}
        onClose={() => setRotateTarget(null)}
        onConfirm={() => rotateTarget && rotateMutation.mutate(rotateTarget.id)}
      />
      <IotConfirmDialog
        open={Boolean(deleteTarget)}
        title={t("inventory.iot_delete_title")}
        description={t("inventory.iot_delete_desc", { code: deleteTarget?.deviceCode || "", name: deleteTarget?.name || "" })}
        destructive
        confirmLabel={t("common.delete")}
        isSubmitting={deleteMutation.isPending}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      />
    </>
  );
}
