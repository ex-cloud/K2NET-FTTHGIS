import * as React from "react";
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
  Card,
  Input,
  Label,
  Checkbox,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ColumnDef,
} from "@k2net/ui";
import { Wifi, Cpu, Terminal, CheckCircle2, RefreshCw, RotateCcw, Plug, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { Tr069WifiModal, Tr069RebootConfirmDialog } from "./Tr069AcsModals";

interface AcsConfigRecord {
  hasTr069Entitlement: boolean;
  acsProvider: string;
  nbiBaseUrl?: string | null;
  cwmpAcsUrl?: string | null;
  hasApiKey: boolean;
  connReqUsername?: string | null;
  hasConnReqPassword: boolean;
  enabled: boolean;
  lastTestedAt?: string | null;
  lastTestStatus?: string | null;
  lastTestMessage?: string | null;
}

interface AcsCommandLogRecord {
  id: string;
  ontSerialNumber: string;
  commandType: string;
  status: string;
  requestSummary?: string | null;
  responseSummary?: string | null;
  actorName?: string | null;
  createdAt: string;
}

interface OntOption {
  id: string;
  serialNumber: string;
  model: string;
  customerName?: string | null;
  customerId?: string | null;
  subscriptionId?: string | null;
}

type TranslateFn = ReturnType<typeof useTranslation>["t"];

function buildAcsCommandColumns(t: TranslateFn): ColumnDef<AcsCommandLogRecord>[] {
  return [
    {
      accessorKey: "ontSerialNumber",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.acs_col_sn")} />,
      cell: ({ row }) => (
        <div>
          <div className="text-xs font-mono font-medium text-foreground">{row.original.ontSerialNumber}</div>
          <Badge variant="outline" className="text-[10px] font-medium font-mono mt-0.5">{row.original.commandType}</Badge>
        </div>
      ),
    },
    {
      accessorKey: "requestSummary",
      header: t("inventory.acs_col_request"),
      cell: ({ row }) => <div className="text-xs font-mono text-muted-foreground">{row.original.requestSummary || "—"}</div>,
    },
    {
      accessorKey: "status",
      header: t("inventory.acs_col_response"),
      cell: ({ row }) => (
        <div className="space-y-0.5 max-w-md">
          <Badge
            variant={row.original.status === "FAILED" ? "destructive" : row.original.status === "SUCCESS" || row.original.status === "QUEUED" ? "secondary" : "outline"}
            className="text-[10px] font-medium font-mono"
          >
            {row.original.status}
          </Badge>
          {row.original.responseSummary && <div className="text-[11px] text-muted-foreground">{row.original.responseSummary}</div>}
        </div>
      ),
    },
    {
      accessorKey: "createdAt",
      header: t("inventory.acs_col_actor"),
      cell: ({ row }) => (
        <div className="text-xs font-mono">
          <div className="text-foreground">{row.original.actorName || "—"}</div>
          <div className="text-[11px] text-muted-foreground">{new Date(row.original.createdAt).toLocaleString()}</div>
        </div>
      ),
    },
  ];
}

function Tr069ConfigPanel({
  t,
  config,
  canExecute,
  acsProvider,
  setAcsProvider,
  nbiBaseUrl,
  setNbiBaseUrl,
  cwmpAcsUrl,
  setCwmpAcsUrl,
  apiKey,
  setApiKey,
  connUser,
  setConnUser,
  connPass,
  setConnPass,
  enabled,
  setEnabled,
  isTesting,
  isSaving,
  onTest,
  onSave,
}: {
  t: TranslateFn;
  config?: AcsConfigRecord;
  canExecute: boolean;
  acsProvider: string;
  setAcsProvider: (v: string) => void;
  nbiBaseUrl: string;
  setNbiBaseUrl: (v: string) => void;
  cwmpAcsUrl: string;
  setCwmpAcsUrl: (v: string) => void;
  apiKey: string;
  setApiKey: (v: string) => void;
  connUser: string;
  setConnUser: (v: string) => void;
  connPass: string;
  setConnPass: (v: string) => void;
  enabled: boolean;
  setEnabled: (v: boolean) => void;
  isTesting: boolean;
  isSaving: boolean;
  onTest: () => void;
  onSave: () => void;
}) {
  return (
    <div className="p-4 max-w-2xl">
      <Card className="p-4 border-border bg-card space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.acs_field_provider")}</Label>
            <Select value={acsProvider} onValueChange={setAcsProvider}>
              <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="GENIEACS" className="text-xs font-mono">GENIEACS</SelectItem>
                <SelectItem value="GENERIC_CWMP" className="text-xs font-mono">GENERIC_CWMP</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.acs_field_nbi_url")}</Label>
            <Input value={nbiBaseUrl} onChange={(e) => setNbiBaseUrl(e.target.value)} placeholder="https://acs.isp.id:7557" className="h-8 text-xs font-mono" />
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">{t("inventory.acs_field_cwmp_url")}</Label>
          <Input value={cwmpAcsUrl} onChange={(e) => setCwmpAcsUrl(e.target.value)} placeholder="http://acs.isp.id:7547/" className="h-8 text-xs font-mono" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.acs_field_api_key")}</Label>
            <Input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={config?.hasApiKey ? "•••••••• (saved)" : ""} className="h-8 text-xs font-mono" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.acs_field_conn_user")}</Label>
            <Input value={connUser} onChange={(e) => setConnUser(e.target.value)} className="h-8 text-xs font-mono" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.acs_field_conn_pass")}</Label>
            <Input type="password" value={connPass} onChange={(e) => setConnPass(e.target.value)} placeholder={config?.hasConnReqPassword ? "•••••••• (saved)" : ""} className="h-8 text-xs font-mono" />
          </div>
        </div>
        <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
          <Checkbox checked={enabled} onCheckedChange={(v) => setEnabled(Boolean(v))} />
          <span>{t("inventory.acs_field_enabled")}</span>
        </label>
        {config?.lastTestMessage && (
          <div className="rounded-md border border-border/70 bg-muted/20 p-2.5 text-xs font-mono text-muted-foreground">
            [{config.lastTestStatus}] {config.lastTestMessage}
          </div>
        )}
        {canExecute && (
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
            <Button type="button" size="sm" variant="outline" disabled={isTesting || !nbiBaseUrl.trim()} onClick={onTest} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isTesting && <Loader2 className="size-3.5 animate-spin" />}
              {t("inventory.acs_btn_test_conn")}
            </Button>
            <Button type="button" size="sm" disabled={isSaving} onClick={onSave} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSaving && <Loader2 className="size-3.5 animate-spin" />}
              {t("inventory.acs_btn_save_config")}
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

export function Tr069AcsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canExecute = canAccess("cpe.acs.execute") || canAccess("olt.provision") || canAccess("network.manage");

  const [activeTab, setActiveTab] = React.useState<"commands" | "config">("commands");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [compactView, setCompactView] = React.useState(false);

  const [targetSn, setTargetSn] = React.useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("sn") || "";
  });
  const [wifiModalOpen, setWifiModalOpen] = React.useState(false);
  const [rebootModalOpen, setRebootModalOpen] = React.useState(false);

  // BYO GenieACS config form state
  const [acsProvider, setAcsProvider] = React.useState("GENIEACS");
  const [nbiBaseUrl, setNbiBaseUrl] = React.useState("");
  const [cwmpAcsUrl, setCwmpAcsUrl] = React.useState("");
  const [apiKey, setApiKey] = React.useState("");
  const [connUser, setConnUser] = React.useState("");
  const [connPass, setConnPass] = React.useState("");
  const [enabled, setEnabled] = React.useState(false);

  const { data: config } = useQuery<AcsConfigRecord>({
    queryKey: ["tr069-config"],
    queryFn: () => apiClient("/api/v1/network/tr069/config"),
    staleTime: 20 * 1000,
  });

  const { data: ontsPage } = useQuery<{ content?: OntOption[] }>({
    queryKey: ["tr069-ont-list"],
    queryFn: () => apiClient("/api/v1/warehouse/onts?size=100"),
    staleTime: 30 * 1000,
  });

  const { data: logsPage, isLoading, isFetching, refetch } = useQuery<{ content?: AcsCommandLogRecord[] }>({
    queryKey: ["tr069-logs"],
    queryFn: () => apiClient("/api/v1/network/tr069/commands?size=100"),
    staleTime: 15 * 1000,
  });

  React.useEffect(() => {
    if (!config) return;
    setAcsProvider(config.acsProvider || "GENIEACS");
    setNbiBaseUrl(config.nbiBaseUrl || "");
    setCwmpAcsUrl(config.cwmpAcsUrl || "");
    setConnUser(config.connReqUsername || "");
    setEnabled(Boolean(config.enabled));
  }, [config]);

  const onts = React.useMemo(() => ontsPage?.content || [], [ontsPage]);
  const logs = React.useMemo(() => {
    const raw = logsPage?.content || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((l) => [l.ontSerialNumber, l.commandType, l.status, l.responseSummary || "", l.actorName || ""].join(" ").toLowerCase().includes(q));
  }, [logsPage, searchQuery]);

  const saveConfigMutation = useMutation({
    mutationFn: () =>
      apiClient<AcsConfigRecord>("/api/v1/network/tr069/config", {
        method: "PUT",
        body: JSON.stringify({
          acsProvider,
          nbiBaseUrl: nbiBaseUrl.trim() || null,
          cwmpAcsUrl: cwmpAcsUrl.trim() || null,
          apiKey: apiKey.trim() || null,
          connReqUsername: connUser.trim() || null,
          connReqPassword: connPass.trim() || null,
          enabled,
        }),
      }),
    onSuccess: () => {
      toast.success(t("inventory.acs_toast_config_saved"));
      setApiKey("");
      setConnPass("");
      void queryClient.invalidateQueries({ queryKey: ["tr069-config"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const testConnMutation = useMutation({
    mutationFn: () => apiClient<AcsConfigRecord>("/api/v1/network/tr069/config/test", { method: "POST" }),
    onSuccess: (res) => {
      const st = (res.lastTestStatus || "").toUpperCase();
      if (st === "OK" || st === "CONNECTED" || st === "ONLINE") {
        toast.success(`${t("inventory.acs_toast_tested")} (${st})`);
      } else {
        toast.warning(`${t("inventory.acs_toast_tested")} (${st || "FAILED"})${res.lastTestMessage ? ` — ${res.lastTestMessage}` : ""}`);
      }
      void queryClient.invalidateQueries({ queryKey: ["tr069-config"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const execCommandMutation = useMutation({
    mutationFn: (payload: { commandType: string; wifiSsid?: string; wifiPassword?: string }) => {
      const matched = onts.find((o) => o.serialNumber.toUpperCase() === targetSn.trim().toUpperCase());
      return apiClient<AcsCommandLogRecord>("/api/v1/network/tr069/commands", {
        method: "POST",
        body: JSON.stringify({
          ontSerialNumber: targetSn.trim().toUpperCase(),
          customerId: matched?.customerId || null,
          subscriptionId: matched?.subscriptionId || null,
          ...payload,
        }),
      });
    },
    onSuccess: (res) => {
      toast.info(t("inventory.acs_toast_cmd_done", { status: res.status }));
      setWifiModalOpen(false);
      setRebootModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["tr069-logs"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const columns = React.useMemo(() => buildAcsCommandColumns(t), [t]);

  const successCount = logs.filter((l) => l.status === "SUCCESS" || l.status === "QUEUED").length;
  const bridgeStatus = config?.enabled ? (config.lastTestStatus || "ENABLED") : "UNCONFIGURED";

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Wifi className="size-5" />}
        title={t("inventory.acs_title")}
        description={t("inventory.acs_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("inventory.acs_kpi_bridge"), count: config?.enabled ? 1 : 0 },
          { label: t("inventory.acs_kpi_cmds"), count: logs.length, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard title={t("inventory.acs_kpi_bridge")} value={bridgeStatus} description={t("inventory.acs_kpi_bridge_sub")} icon={<Plug className="size-4" />} />
            <RichKpiCard title={t("inventory.acs_kpi_onts")} value={String(onts.length)} description={t("inventory.acs_kpi_onts_sub")} icon={<Cpu className="size-4" />} />
            <RichKpiCard title={t("inventory.acs_kpi_cmds")} value={String(logs.length)} description={t("inventory.acs_kpi_cmds_sub")} icon={<Terminal className="size-4" />} />
            <RichKpiCard title={t("inventory.acs_kpi_success")} value={String(successCount)} description={t("inventory.acs_kpi_success_sub")} icon={<CheckCircle2 className="size-4" />} />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={activeTab === "commands" ? searchQuery : undefined}
            onSearchChange={activeTab === "commands" ? setSearchQuery : undefined}
            searchPlaceholder={t("common.search")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((v) => !v)}
            onRefresh={() => void refetch()}
            isRefreshing={isFetching}
            filters={
              <div className="inline-flex items-center rounded-md border border-border bg-muted/40 p-0.5">
                {(["commands", "config"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    className={`h-6 rounded-sm px-2.5 text-xs font-medium transition-colors ${
                      activeTab === tab ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {tab === "commands" ? t("inventory.acs_tab_commands") : t("inventory.acs_tab_config")}
                  </button>
                ))}
              </div>
            }
          />
        }
      >
        {activeTab === "commands" ? (
          <div className="space-y-4">
            {canExecute && (
              <div className="p-4 border-b border-border/70 bg-muted/10 flex flex-wrap items-end gap-2.5">
                <div className="w-60 space-y-1">
                  <Label className="text-xs">{t("inventory.acs_field_sn")}</Label>
                  <Input value={targetSn} onChange={(e) => setTargetSn(e.target.value)} placeholder="HWTC77889900" className="h-8 text-xs font-mono" list="tr069-ont-serial-suggestions" />
                  <datalist id="tr069-ont-serial-suggestions">
                    {onts.map((o) => <option key={o.id} value={o.serialNumber}>{o.model}{o.customerName ? ` — ${o.customerName}` : ""}</option>)}
                  </datalist>
                </div>
                {onts.length > 0 && (
                  <div className="w-60 space-y-1">
                    <Label className="text-xs text-muted-foreground">{t("inventory.acs_pick_warehouse_ont")}</Label>
                    <Select value={onts.some((o) => o.serialNumber === targetSn) ? targetSn : ""} onValueChange={setTargetSn}>
                      <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue placeholder={t("inventory.acs_pick_warehouse_ont")} /></SelectTrigger>
                      <SelectContent>
                        {onts.map((o) => (
                          <SelectItem key={o.id} value={o.serialNumber} className="text-xs font-mono">
                            {o.serialNumber}{o.customerName ? ` — ${o.customerName}` : ` (${o.model})`}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <Button size="sm" variant="outline" disabled={!targetSn.trim() || execCommandMutation.isPending} onClick={() => execCommandMutation.mutate({ commandType: "DIAGNOSTIC_REFRESH" })} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                  <RefreshCw className="size-3.5" />
                  {t("inventory.acs_btn_diagnostics")}
                </Button>
                <Button size="sm" variant="outline" disabled={!targetSn.trim() || execCommandMutation.isPending} onClick={() => setWifiModalOpen(true)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                  <Wifi className="size-3.5" />
                  {t("inventory.acs_btn_wifi")}
                </Button>
                <Button size="sm" variant="destructive" disabled={!targetSn.trim() || execCommandMutation.isPending} onClick={() => setRebootModalOpen(true)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                  <RotateCcw className="size-3.5" />
                  {t("inventory.acs_btn_reboot")}
                </Button>
              </div>
            )}
            <DataTable columns={columns} data={logs} isLoading={isLoading} density="compact" containerClassName="border-0 rounded-none shadow-none bg-transparent" />
          </div>
        ) : (
          <Tr069ConfigPanel
            t={t}
            config={config}
            canExecute={canExecute}
            acsProvider={acsProvider}
            setAcsProvider={setAcsProvider}
            nbiBaseUrl={nbiBaseUrl}
            setNbiBaseUrl={setNbiBaseUrl}
            cwmpAcsUrl={cwmpAcsUrl}
            setCwmpAcsUrl={setCwmpAcsUrl}
            apiKey={apiKey}
            setApiKey={setApiKey}
            connUser={connUser}
            setConnUser={setConnUser}
            connPass={connPass}
            setConnPass={setConnPass}
            enabled={enabled}
            setEnabled={setEnabled}
            isTesting={testConnMutation.isPending}
            isSaving={saveConfigMutation.isPending}
            onTest={() => testConnMutation.mutate()}
            onSave={() => saveConfigMutation.mutate()}
          />
        )}
      </EnterpriseCommandCenterShell>

      <Tr069WifiModal
        open={wifiModalOpen}
        serialNumber={targetSn.trim().toUpperCase()}
        isSubmitting={execCommandMutation.isPending}
        onClose={() => setWifiModalOpen(false)}
        onConfirm={(wifiSsid, wifiPassword) => execCommandMutation.mutate({ commandType: "SET_WIFI", wifiSsid, wifiPassword })}
      />
      <Tr069RebootConfirmDialog
        open={rebootModalOpen}
        serialNumber={targetSn.trim().toUpperCase()}
        isSubmitting={execCommandMutation.isPending}
        onClose={() => setRebootModalOpen(false)}
        onConfirm={() => execCommandMutation.mutate({ commandType: "REBOOT_ONT" })}
      />
    </>
  );
}
