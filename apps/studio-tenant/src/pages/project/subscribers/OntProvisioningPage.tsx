import * as React from "react";
import { useParams } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  Checkbox,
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
  Input,
  Label,
  RichKpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { Activity, AlertTriangle, CheckCircle2, Copy, Cpu, HardDrive, Loader2, Plus, RotateCw, Terminal } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import type { SubscriberSubscriptionRecord } from "../../org/bss/BssModals";

interface OltOption {
  id: string;
  name?: string;
  code: string;
  vendor?: string;
  ipAddress?: string;
}

interface OltPonPortOption {
  id: string;
  portIndex: string;
  vlanTag?: number | null;
}

interface ProjectVlanOption {
  id: string;
  vlanId: number;
  name: string;
  purpose: string;
}

interface OntJobRecord {
  id: string;
  oltId: string;
  oltName?: string;
  oltVendor?: string;
  ontSerial: string;
  ponPortLabel?: string;
  ontIndex?: number;
  vlanId?: number;
  contractNumber?: string;
  customerCode?: string;
  customerName?: string;
  actionType: string;
  status: string;
  rxPowerDbm?: number | null;
  txPowerDbm?: number | null;
  distanceMeters?: number | null;
  cliScript?: string | null;
  gatewayResponse?: string | null;
  executedBy?: string | null;
}

function OntProvisionFormModal({
  open,
  onOpenChange,
  projectId,
  olts,
  subscriptions,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  projectId: string;
  olts: OltOption[];
  subscriptions: SubscriberSubscriptionRecord[];
  isSubmitting: boolean;
  onSubmit: (payload: Record<string, unknown>) => void;
}) {
  const { t } = useTranslation();
  const [oltId, setOltId] = React.useState("");
  const [ponPortId, setPonPortId] = React.useState("MANUAL");
  const [subscriptionId, setSubscriptionId] = React.useState("NONE");
  const [ontSerial, setOntSerial] = React.useState("");
  const [ponPortLabel, setPonPortLabel] = React.useState("");
  const [ontIndex, setOntIndex] = React.useState("");
  const [vlanId, setVlanId] = React.useState("");
  const [lineProfile, setLineProfile] = React.useState("");
  const [serviceProfile, setServiceProfile] = React.useState("");
  const [dryRun, setDryRun] = React.useState(true);

  const { data: oltPonPorts = [] } = useQuery<OltPonPortOption[]>({
    queryKey: ["olt-pon-ports-for-ont", oltId],
    enabled: Boolean(oltId && open),
    queryFn: () => apiClient<OltPonPortOption[]>(`/api/v1/network/olts/${encodeURIComponent(oltId)}/pon-ports`).catch(() => []),
    staleTime: 20 * 1000,
  });

  const { data: popVlans = [] } = useQuery<ProjectVlanOption[]>({
    queryKey: ["project-vlans-for-ont", projectId],
    enabled: Boolean(projectId && open),
    queryFn: () => apiClient<ProjectVlanOption[]>(`/api/v1/network/vlans?projectId=${encodeURIComponent(projectId)}`).catch(() => []),
    staleTime: 20 * 1000,
  });

  React.useEffect(() => {
    if (!open) return;
    setOltId(olts[0]?.id || "");
    setPonPortId("MANUAL");
    setSubscriptionId("NONE");
    setOntSerial("");
    setPonPortLabel("");
    setOntIndex("");
    setVlanId("");
    setLineProfile("");
    setServiceProfile("");
    setDryRun(true);
  }, [open, olts]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!oltId || !ontSerial.trim() || !ponPortLabel.trim() || !vlanId.trim()) return;
    onSubmit({
      oltId,
      ponPortId: ponPortId !== "MANUAL" ? ponPortId : null,
      subscriptionId: subscriptionId !== "NONE" ? subscriptionId : null,
      ontSerial: ontSerial.trim().toUpperCase(),
      ponPortLabel: ponPortLabel.trim(),
      ontIndex: Number.parseInt(ontIndex, 10) || 1,
      vlanId: Number.parseInt(vlanId, 10),
      lineProfile: lineProfile.trim() || undefined,
      serviceProfile: serviceProfile.trim() || undefined,
      dryRun,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg border-border bg-card max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{t("inventory.ont_prov_btn")}</DialogTitle>
            <DialogDescription className="text-xs">{t("inventory.ont_prov_subtitle")}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.ont_field_olt")}</Label>
              <Select value={oltId} onValueChange={setOltId}>
                <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue className="truncate" /></SelectTrigger>
                <SelectContent>
                  {olts.map((o) => (
                    <SelectItem key={o.id} value={o.id} className="text-xs font-mono">{o.name || o.code} ({o.vendor || "—"})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.ont_field_serial")}</Label>
              <Input value={ontSerial} onChange={(e) => setOntSerial(e.target.value)} placeholder="HWTC11223344" className="h-8 text-xs font-mono" required />
            </div>
          </div>
          <div className="space-y-1 min-w-0">
            <Label className="text-xs">{t("inventory.ont_field_sub")}</Label>
            <Select
              value={subscriptionId}
              onValueChange={(v) => {
                setSubscriptionId(v);
                const sub = subscriptions.find((s) => s.id === v);
                if (sub?.ontSerialNumber) setOntSerial(sub.ontSerialNumber);
                if (sub?.vlanId) setVlanId(String(sub.vlanId));
              }}
            >
              <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue className="truncate" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="NONE" className="text-xs">—</SelectItem>
                {subscriptions.map((s) => (
                  <SelectItem key={s.id} value={s.id} className="text-xs font-mono">{s.customerName || s.customerCode} — {s.contractNumber}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {oltPonPorts.length > 0 && (
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.ont_field_pon_select")}</Label>
              <Select
                value={ponPortId}
                onValueChange={(v) => {
                  setPonPortId(v);
                  const p = oltPonPorts.find((x) => x.id === v);
                  if (p) {
                    setPonPortLabel(p.portIndex);
                    if (p.vlanTag) setVlanId(String(p.vlanTag));
                  }
                }}
              >
                <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue className="truncate" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="MANUAL" className="text-xs">—</SelectItem>
                  {oltPonPorts.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs font-mono">
                      PON {p.portIndex}{p.vlanTag ? ` · VLAN ${p.vlanTag}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {popVlans.length > 0 && (
            <div className="space-y-1 min-w-0">
              <Label className="text-xs">{t("inventory.ont_field_vlan_select")}</Label>
              <Select value={vlanId} onValueChange={setVlanId}>
                <SelectTrigger className="w-full h-8 text-xs font-mono"><SelectValue className="truncate" placeholder="210" /></SelectTrigger>
                <SelectContent>
                  {popVlans.map((v) => (
                    <SelectItem key={v.id} value={String(v.vlanId)} className="text-xs font-mono">
                      VLAN {v.vlanId} — {v.name} ({v.purpose})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.ont_field_pon_port")}</Label>
              <Input value={ponPortLabel} onChange={(e) => setPonPortLabel(e.target.value)} placeholder="0/1/1" className="h-8 text-xs font-mono" required />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.ont_field_ont_idx")}</Label>
              <Input type="number" min={0} max={127} value={ontIndex} onChange={(e) => setOntIndex(e.target.value)} placeholder="1" className="h-8 text-xs font-mono" required />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.ont_field_vlan")}</Label>
              <Input type="number" min={1} max={4094} value={vlanId} onChange={(e) => setVlanId(e.target.value)} placeholder="210" className="h-8 text-xs font-mono" required />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.ont_field_line_profile")}</Label>
              <Input value={lineProfile} onChange={(e) => setLineProfile(e.target.value)} placeholder="LINE-30M" className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.ont_field_srv_profile")}</Label>
              <Input value={serviceProfile} onChange={(e) => setServiceProfile(e.target.value)} placeholder="SRV-30M" className="h-8 text-xs font-mono" />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
            <Checkbox checked={dryRun} onCheckedChange={(v) => setDryRun(Boolean(v))} />
            <span>{t("inventory.ont_field_dry_run")}</span>
          </label>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="submit" size="sm" disabled={isSubmitting || !oltId || !ontSerial.trim() || !ponPortLabel.trim() || !vlanId.trim()} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("inventory.ont_prov_btn")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function OntProvisioningPage() {
  const { projectId } = useParams({ strict: false }) as { projectId: string };
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canProvision = canAccess("olt.provision") || canAccess("network.manage");
  const canReboot = canAccess("olt.reboot") || canAccess("network.manage");

  const [searchQuery, setSearchQuery] = React.useState("");
  const [compactView, setCompactView] = React.useState(false);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [cliPreview, setCliPreview] = React.useState<OntJobRecord | null>(null);
  const [rebootTarget, setRebootTarget] = React.useState<OntJobRecord | null>(null);

  const { data: olts = [] } = useQuery<OltOption[]>({
    queryKey: ["project-olts-for-ont", projectId],
    queryFn: async () => {
      const res = await apiClient<OltOption[] | { content?: OltOption[] }>(`/api/v1/network/olts?projectId=${encodeURIComponent(projectId)}`);
      return Array.isArray(res) ? res : res?.content || [];
    },
    staleTime: 30 * 1000,
  });

  const { data: subsPage } = useQuery<{ content?: SubscriberSubscriptionRecord[] }>({
    queryKey: ["project-subs-for-ont", projectId],
    queryFn: () => apiClient<{ content?: SubscriberSubscriptionRecord[] }>(`/api/v1/bss/subscriptions?projectId=${encodeURIComponent(projectId)}&size=100`),
    staleTime: 30 * 1000,
  });

  const { data: jobsPage, isLoading, isFetching, refetch } = useQuery<{ content?: OntJobRecord[] }>({
    queryKey: ["ont-provisioning-jobs", projectId],
    queryFn: () => apiClient<{ content?: OntJobRecord[] }>(`/api/v1/network/ont/jobs?projectId=${encodeURIComponent(projectId)}&size=50`),
    staleTime: 15 * 1000,
  });

  const jobs = React.useMemo(() => jobsPage?.content || [], [jobsPage]);
  const subscriptions = React.useMemo(() => subsPage?.content || [], [subsPage]);

  const provisionMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiClient<OntJobRecord>("/api/v1/network/ont/provision", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: (res) => {
      setModalOpen(false);
      setCliPreview(res);
      toast.success(`${res.status}: ${res.gatewayResponse || res.ontSerial}`);
      void queryClient.invalidateQueries({ queryKey: ["ont-provisioning-jobs"] });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const signalMutation = useMutation({
    mutationFn: (job: OntJobRecord) =>
      apiClient<OntJobRecord>("/api/v1/network/ont/signal", {
        method: "POST",
        body: JSON.stringify({ oltId: job.oltId, ontSerial: job.ontSerial }),
      }),
    onSuccess: (res) => {
      toast.info(`${res.status}: ${res.gatewayResponse || ""}`);
      void queryClient.invalidateQueries({ queryKey: ["ont-provisioning-jobs"] });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const rebootMutation = useMutation({
    mutationFn: (job: OntJobRecord) =>
      apiClient<OntJobRecord>("/api/v1/network/ont/reboot", {
        method: "POST",
        body: JSON.stringify({ oltId: job.oltId, ontSerial: job.ontSerial }),
      }),
    onSuccess: (res) => {
      setRebootTarget(null);
      toast.info(`${res.status}: ${res.gatewayResponse || ""}`);
      void queryClient.invalidateQueries({ queryKey: ["ont-provisioning-jobs"] });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const filtered = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return jobs;
    return jobs.filter(
      (j) =>
        j.ontSerial.toLowerCase().includes(q) ||
        (j.oltName || "").toLowerCase().includes(q) ||
        (j.customerName || "").toLowerCase().includes(q)
    );
  }, [jobs, searchQuery]);

  const columns = React.useMemo<ColumnDef<OntJobRecord>[]>(
    () => [
      {
        accessorKey: "ontSerial",
        header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.ont_job_col_serial")} />,
        cell: ({ row }) => (
          <div className="font-mono text-xs">
            <div className="font-medium text-foreground">{row.original.ontSerial}</div>
            <div className="text-[10px] text-muted-foreground">{row.original.customerName || row.original.contractNumber || "—"}</div>
          </div>
        ),
      },
      {
        accessorKey: "oltName",
        header: () => <span>{t("inventory.ont_job_col_olt")}</span>,
        cell: ({ row }) => (
          <div className="font-mono text-xs">
            <div className="text-foreground">{row.original.oltName || "—"} ({row.original.oltVendor || "—"})</div>
            <div className="text-[10px] text-muted-foreground">PON {row.original.ponPortLabel || "—"}:{row.original.ontIndex ?? "—"}</div>
          </div>
        ),
      },
      {
        accessorKey: "actionType",
        header: () => <span>{t("inventory.ont_job_col_action")}</span>,
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <Badge variant="outline" className="text-[10px] font-mono">{row.original.actionType}</Badge>
            {row.original.vlanId && <Badge variant="secondary" className="text-[10px] font-mono">VLAN {row.original.vlanId}</Badge>}
          </div>
        ),
      },
      {
        accessorKey: "rxPowerDbm",
        header: () => <span>{t("inventory.ont_job_col_optical")}</span>,
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-muted-foreground">
            {row.original.rxPowerDbm != null ? `RX ${row.original.rxPowerDbm} dBm` : "—"}
            {row.original.distanceMeters != null ? ` · ${row.original.distanceMeters}m` : ""}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: () => <span>{t("inventory.ont_job_col_status")}</span>,
        cell: ({ row }) => {
          const st = row.original.status;
          const variant = st === "SUCCESS" || st === "DRY_RUN_GENERATED" ? "secondary" : "destructive";
          return <Badge variant={variant} className="text-[10px] font-mono">{st}</Badge>;
        },
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1">
            {row.original.cliScript && (
              <Button size="xs" variant="outline" onClick={() => setCliPreview(row.original)} className="h-6 px-2 text-[11px] gap-1">
                <Terminal className="size-3" />
                {t("inventory.ont_cli_btn")}
              </Button>
            )}
            <Button size="xs" variant="ghost" disabled={signalMutation.isPending} onClick={() => signalMutation.mutate(row.original)} title={t("inventory.ont_signal_btn")}>
              <Activity className="size-3" />
            </Button>
            {canReboot && (
              <Button size="xs" variant="ghost" className="text-destructive" onClick={() => setRebootTarget(row.original)} title={t("inventory.ont_reboot_btn")}>
                <RotateCw className="size-3" />
              </Button>
            )}
          </div>
        ),
      },
    ],
    [canReboot, signalMutation, t]
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Cpu className="size-5" />}
        title={t("inventory.ont_prov_title")}
        description={t("inventory.ont_prov_subtitle")}
        compactView={compactView}
        metaChips={[{ label: t("inventory.ont_kpi_jobs"), count: jobs.length }]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard title={t("inventory.ont_kpi_jobs")} value={jobs.length} description={t("inventory.ont_kpi_jobs_sub")} icon={<Cpu className="size-3.5" />} />
            <RichKpiCard title={t("inventory.ont_kpi_success")} value={jobs.filter((j) => j.status === "SUCCESS" || j.status === "DRY_RUN_GENERATED").length} description={t("inventory.ont_kpi_success_sub")} icon={<CheckCircle2 className="size-3.5" />} />
            <RichKpiCard title={t("inventory.ont_kpi_unreachable")} value={jobs.filter((j) => j.status === "UNREACHABLE" || j.status === "FAILED").length} description={t("inventory.ont_kpi_unreachable_sub")} icon={<AlertTriangle className="size-3.5" />} />
            <RichKpiCard title={t("inventory.ont_kpi_olts")} value={olts.length} description={t("inventory.ont_kpi_olts_sub")} icon={<HardDrive className="size-3.5" />} />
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
            primaryAction={
              canProvision ? (
                <Button size="sm" onClick={() => setModalOpen(true)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                  <Plus className="size-3.5" />
                  {t("inventory.ont_prov_btn")}
                </Button>
              ) : undefined
            }
          />
        }
      >
        <DataTable columns={columns} data={filtered} isLoading={isLoading} density="compact" showPagination={filtered.length > 15} pageSize={15} containerClassName="border-0 rounded-none shadow-none bg-transparent" />
      </EnterpriseCommandCenterShell>

      <OntProvisionFormModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        projectId={projectId}
        olts={olts}
        subscriptions={subscriptions}
        isSubmitting={provisionMutation.isPending}
        onSubmit={(payload) => provisionMutation.mutate(payload)}
      />

      <Dialog open={Boolean(cliPreview)} onOpenChange={(o) => !o && setCliPreview(null)}>
        <DialogContent className="sm:max-w-2xl border-border bg-card flex flex-col max-h-[85vh] overflow-hidden">
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-2 text-sm font-semibold pr-6">
              <Terminal className="size-4 text-muted-foreground shrink-0" />
              <span className="truncate">{t("inventory.ont_cli_title")} — {cliPreview?.oltName} ({cliPreview?.oltVendor})</span>
            </DialogTitle>
            <DialogDescription className="text-xs">{cliPreview?.gatewayResponse}</DialogDescription>
          </DialogHeader>
          <div className="min-w-0 flex-1 overflow-y-auto">
            <pre className="w-full max-w-full rounded-md border border-border bg-muted/40 p-3 text-[11px] font-mono overflow-x-auto whitespace-pre text-foreground">
              {cliPreview?.cliScript || ""}
            </pre>
          </div>
          <DialogFooter className="gap-2 pt-2 shrink-0 border-t border-border/60">
            <Button type="button" size="sm" variant="outline" onClick={() => setCliPreview(null)} className="h-7 px-2.5 text-xs font-medium">{t("common.close")}</Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (cliPreview?.cliScript) {
                  void navigator.clipboard.writeText(cliPreview.cliScript);
                  toast.success(t("inventory.ont_cli_copied"));
                }
              }}
              className="h-7 px-2.5 text-xs font-medium gap-1.5"
            >
              <Copy className="size-3.5" />
              {t("common.copy")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(rebootTarget)} onOpenChange={(o) => !o && setRebootTarget(null)}>
        <DialogContent className="sm:max-w-md border-border bg-card">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle className="size-4 text-destructive" />
              {t("inventory.ont_reboot_confirm_title")}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {t("inventory.ont_reboot_confirm_desc", { serial: rebootTarget?.ontSerial || "", olt: rebootTarget?.oltName || "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setRebootTarget(null)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="button" size="sm" variant="destructive" disabled={rebootMutation.isPending} onClick={() => rebootTarget && rebootMutation.mutate(rebootTarget)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {rebootMutation.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {t("inventory.ont_reboot_btn")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
