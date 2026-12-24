import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
  Input,
  type ColumnDef,
} from "@k2net/ui";
import {
  AlertTriangle,
  Check,
  Copy,
  Cpu,
  KeyRound,
  Play,
  RefreshCw,
  ShieldAlert,
  Terminal,
} from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import {
  formatEdgeTimestamp,
  getEdgeStatusBadgeClass,
  type CreateEdgeJobPayload,
  type DeployBundle,
  type EdgeAgentRecord,
  type EdgeJobRecord,
  type EnrollAgentPayload,
} from "./edge-agent-types";

interface ProjectOption {
  id: string;
  name: string;
}

export function EnrollEdgeAgentModal({
  open,
  onOpenChange,
  projects,
  onSubmit,
  submitting,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  projects: ProjectOption[];
  onSubmit: (payload: EnrollAgentPayload) => Promise<void>;
  submitting: boolean;
}) {
  const { t } = useTranslation();
  const [name, setName] = React.useState("");
  const [agentCode, setAgentCode] = React.useState("");
  const [projectId, setProjectId] = React.useState("");
  const [deploymentMode, setDeploymentMode] = React.useState("HYBRID");
  const [allowedLocalCidrs, setAllowedLocalCidrs] = React.useState("10.0.0.0/8,172.16.0.0/12,192.168.0.0/16");
  const [notes, setNotes] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setName("");
      setAgentCode("");
      setProjectId("");
      setDeploymentMode("HYBRID");
      setAllowedLocalCidrs("10.0.0.0/8,172.16.0.0/12,192.168.0.0/16");
      setNotes("");
    }
  }, [open]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onSubmit({
      name: name.trim(),
      agentCode: agentCode.trim() || undefined,
      projectId: projectId || null,
      deploymentMode,
      allowedLocalCidrs: allowedLocalCidrs.trim() || "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16",
      notes: notes.trim() || undefined,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-card border-border text-foreground">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-2">
            <Cpu className="size-4 text-primary" />
            {t("gis.edge_enroll_title")}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {t("gis.edge_enroll_desc")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-medium text-foreground">{t("gis.edge_field_name")}</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("gis.edge_field_name_ph")}
                required
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="font-medium text-foreground">{t("gis.edge_field_code")}</label>
              <Input
                value={agentCode}
                onChange={(e) => setAgentCode(e.target.value.toUpperCase().replace(/\s+/g, "-"))}
                placeholder="POP-DAGO-EDGE-01"
                className="h-8 font-mono text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-medium text-foreground">{t("gis.edge_field_project")}</label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full h-8 rounded-md border border-border bg-card px-2.5 text-xs text-foreground"
              >
                <option value="">{t("gis.edge_field_project_all")}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-medium text-foreground">{t("gis.edge_field_mode")}</label>
              <select
                value={deploymentMode}
                onChange={(e) => setDeploymentMode(e.target.value)}
                className="w-full h-8 rounded-md border border-border bg-card px-2.5 text-xs text-foreground"
              >
                <option value="HYBRID">{t("gis.edge_mode_hybrid")}</option>
                <option value="HTTPS_POLL">{t("gis.edge_mode_https")}</option>
                <option value="WIREGUARD_TUNNEL">{t("gis.edge_mode_wireguard")}</option>
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-medium text-foreground">{t("gis.edge_field_cidrs")}</label>
            <Input
              value={allowedLocalCidrs}
              onChange={(e) => setAllowedLocalCidrs(e.target.value)}
              className="h-8 font-mono text-xs"
            />
            <p className="text-[11px] text-muted-foreground">{t("gis.edge_field_cidrs_hint")}</p>
          </div>

          <div className="space-y-1">
            <label className="font-medium text-foreground">{t("gis.edge_field_notes")}</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("gis.edge_field_notes_ph")}
              className="w-full rounded-md border border-border bg-muted/20 px-2.5 py-1.5 text-xs text-foreground"
            />
          </div>

          <DialogFooter className="pt-2 border-t border-border gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={submitting || !name.trim()}>
              {t("gis.edge_btn_enroll")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type BundleTab = "docker" | "systemd" | "wireguard" | "curl";

export function EdgeDeployBundleModal({
  open,
  onOpenChange,
  bundle,
  oneTimeToken,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  bundle: DeployBundle | null;
  oneTimeToken: string | null;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = React.useState<BundleTab>("docker");
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast.success(t("gis.edge_copied"));
    setTimeout(() => setCopiedKey(null), 1800);
  };

  if (!bundle) return null;

  const contentMap: Record<BundleTab, string> = {
    docker: bundle.dockerComposeYaml,
    systemd: bundle.systemdInstallerScript,
    wireguard: bundle.wireguardConf,
    curl: bundle.curlHeartbeatCommand,
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl bg-card border-border text-foreground">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-2">
            <Terminal className="size-4 text-primary" />
            {t("gis.edge_bundle_title", { code: bundle.agentCode })}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground font-mono">
            WireGuard IP: {bundle.wireguardIp}/32 · API: {bundle.apiBaseUrl}
          </DialogDescription>
        </DialogHeader>

        {oneTimeToken && (
          <div className="rounded-md border border-primary/40 bg-primary/5 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground flex items-center gap-1.5">
                <KeyRound className="size-3.5 text-primary" />
                {t("gis.edge_onetime_token_title")}
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => copyText("token", oneTimeToken)}
                className="gap-1"
              >
                {copiedKey === "token" ? <Check className="size-3" /> : <Copy className="size-3" />}
                {t("gis.edge_btn_copy")}
              </Button>
            </div>
            <code className="block break-all rounded bg-background/80 border border-border px-2.5 py-1.5 font-mono text-[11px] text-foreground">
              {oneTimeToken}
            </code>
            <p className="text-[11px] text-muted-foreground">{t("gis.edge_onetime_token_warn")}</p>
          </div>
        )}

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-md border border-border bg-muted/30 p-0.5 gap-0.5">
              {(
                [
                  ["docker", "Docker Compose"],
                  ["systemd", "Linux Systemd"],
                  ["wireguard", "WireGuard wg0.conf"],
                  ["curl", "cURL Heartbeat"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                    tab === id
                      ? "bg-card text-foreground border border-border"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => copyText(tab, contentMap[tab])}
              className="gap-1.5"
            >
              {copiedKey === tab ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              {t("gis.edge_btn_copy")}
            </Button>
          </div>

          <pre className="max-h-72 overflow-auto rounded-md border border-border bg-background p-3 font-mono text-[11px] text-foreground whitespace-pre-wrap">
            {contentMap[tab]}
          </pre>
        </div>

        <DialogFooter className="pt-2 border-t border-border">
          <Button type="button" size="sm" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function formatJobJsonPretty(raw?: string | null): string {
  if (!raw) return "";
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export function EdgeJobsModal({
  open,
  onOpenChange,
  agent,
  canManage,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  agent: EdgeAgentRecord | null;
  canManage: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [jobType, setJobType] = React.useState("HOST_DIAGNOSTIC");
  const [targetHost, setTargetHost] = React.useState("");
  const [targetPort, setTargetPort] = React.useState("161");
  const [payloadJson, setPayloadJson] = React.useState("{}");
  const [selectedJob, setSelectedJob] = React.useState<EdgeJobRecord | null>(null);

  React.useEffect(() => {
    if (!open) setSelectedJob(null);
  }, [open]);

  const { data: jobs = [], isLoading, refetch, isFetching } = useQuery<EdgeJobRecord[]>({
    queryKey: ["edge-agent-jobs", agent?.id],
    queryFn: () => apiClient<EdgeJobRecord[]>(`/api/v1/network/edge-agents/${agent?.id}/jobs`),
    enabled: open && Boolean(agent?.id),
    refetchInterval: open ? 8000 : false,
  });

  const dispatchMutation = useMutation({
    mutationFn: (payload: CreateEdgeJobPayload) =>
      apiClient<EdgeJobRecord>(`/api/v1/network/edge-agents/${agent?.id}/jobs`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast.success(t("gis.edge_job_queued_toast"));
      queryClient.invalidateQueries({ queryKey: ["edge-agent-jobs", agent?.id] });
      queryClient.invalidateQueries({ queryKey: ["edge-agent-summary"] });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : t("gis.edge_job_failed_toast"));
    },
  });

  const columns = React.useMemo<ColumnDef<EdgeJobRecord>[]>(
    () => [
      {
        accessorKey: "jobType",
        header: ({ column }) => <DataTableColumnHeader column={column} title={t("gis.edge_job_col_type")} />,
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <div className="font-mono text-xs font-medium text-foreground">{row.original.jobType}</div>
            <div className="font-mono text-[11px] text-muted-foreground">
              {row.original.targetHost
                ? `${row.original.targetHost}${row.original.targetPort ? `:${row.original.targetPort}` : ""}`
                : "local-host"}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => <DataTableColumnHeader column={column} title={t("common.status")} />,
        cell: ({ row }) => (
          <Badge variant="outline" className={`text-[10px] font-mono ${getEdgeStatusBadgeClass(row.original.status)}`}>
            {row.original.status}
          </Badge>
        ),
      },
      {
        accessorKey: "latencyMs",
        header: ({ column }) => <DataTableColumnHeader column={column} title={t("gis.edge_job_col_latency")} />,
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground">
            {row.original.latencyMs !== null ? `${row.original.latencyMs} ms` : "—"}
          </span>
        ),
      },
      {
        accessorKey: "resultJson",
        header: ({ column }) => <DataTableColumnHeader column={column} title={t("gis.edge_job_col_output")} />,
        cell: ({ row }) => {
          const item = row.original;
          const preview = item.errorMessage || item.resultJson || formatEdgeTimestamp(item.createdAt);
          const hasDetail = Boolean(item.errorMessage || item.resultJson);
          return hasDetail ? (
            <button
              type="button"
              onClick={() => setSelectedJob(item)}
              className="block max-w-[300px] truncate text-left font-mono text-[11px] text-primary hover:underline cursor-pointer"
            >
              {preview}
            </button>
          ) : (
            <span className="block font-mono text-[11px] text-muted-foreground">{preview}</span>
          );
        },
      },
    ],
    [t]
  );

  if (!agent) return null;

  const handleDispatch = (e: React.FormEvent) => {
    e.preventDefault();
    const isHostDiag = jobType === "HOST_DIAGNOSTIC";
    dispatchMutation.mutate({
      jobType,
      targetHost: isHostDiag ? undefined : targetHost.trim(),
      targetPort: isHostDiag ? undefined : Number(targetPort) || undefined,
      payloadJson: isHostDiag ? "{}" : payloadJson.trim() || "{}",
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl bg-card border-border text-foreground">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-2">
            <Play className="size-4 text-primary" />
            {t("gis.edge_jobs_title", { name: agent.name })}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground font-mono">
            {agent.agentCode} · {t("gis.edge_allowed_cidrs_label")}: {agent.allowedLocalCidrs}
          </DialogDescription>
        </DialogHeader>

        {canManage && agent.effectiveStatus !== "REVOKED" && (
          <form onSubmit={handleDispatch} className="rounded-md border border-border bg-muted/20 p-3 space-y-2.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className={`space-y-1 ${jobType === "HOST_DIAGNOSTIC" ? "sm:col-span-6" : "sm:col-span-5"}`}>
                <label className="font-medium text-foreground">{t("gis.edge_job_col_type")}</label>
                <select
                  value={jobType}
                  onChange={(e) => {
                    const next = e.target.value;
                    setJobType(next);
                    if (next === "SNMP_OLT_POLL") setTargetPort("161");
                    else if (next === "RADIUS_COA_BRIDGE") setTargetPort("3799");
                    else if (next === "TCP_REACHABILITY_CHECK") setTargetPort("22");
                  }}
                  className="w-full h-8 rounded-md border border-border bg-card px-2.5 text-xs font-mono text-foreground"
                >
                  <option value="HOST_DIAGNOSTIC">HOST_DIAGNOSTIC</option>
                  <option value="TCP_REACHABILITY_CHECK">TCP_REACHABILITY_CHECK</option>
                  <option value="SNMP_OLT_POLL">SNMP_OLT_POLL</option>
                  <option value="RADIUS_COA_BRIDGE">RADIUS_COA_BRIDGE</option>
                </select>
              </div>
              {jobType !== "HOST_DIAGNOSTIC" && (
                <>
                  <div className="space-y-1 sm:col-span-5">
                    <label className="font-medium text-foreground">{t("gis.edge_job_target_host")}</label>
                    <Input
                      value={targetHost}
                      onChange={(e) => setTargetHost(e.target.value)}
                      placeholder="10.x.x.x / 192.168.x.x"
                      required
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <label className="font-medium text-foreground">{t("gis.edge_job_target_port")}</label>
                    <Input
                      type="number"
                      min={1}
                      max={65535}
                      value={targetPort}
                      onChange={(e) => setTargetPort(e.target.value)}
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                </>
              )}
            </div>
            {jobType !== "HOST_DIAGNOSTIC" && (
              <div className="space-y-1">
                <label className="font-medium text-foreground">{t("gis.edge_job_payload")}</label>
                <Input
                  value={payloadJson}
                  onChange={(e) => setPayloadJson(e.target.value)}
                  className="h-8 font-mono text-xs"
                />
              </div>
            )}
            <div className="flex items-center justify-end gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => refetch()} disabled={isFetching}>
                <RefreshCw className={`size-3.5 mr-1 ${isFetching ? "animate-spin" : ""}`} />
                {t("common.refresh")}
              </Button>
              <Button type="submit" size="sm" disabled={dispatchMutation.isPending}>
                <Play className="size-3.5 mr-1" />
                {t("gis.edge_btn_dispatch_job")}
              </Button>
            </div>
          </form>
        )}

        <div className="max-h-72 overflow-y-auto">
          <DataTable
            columns={columns}
            data={jobs}
            isLoading={isLoading}
            density="compact"
            emptyState={{
              icon: <Play className="size-6 mx-auto text-muted-foreground/60 mb-2" />,
              title: t("gis.edge_jobs_empty"),
            }}
          />
        </div>

        {selectedJob && (
          <div className="rounded-md border border-border bg-background p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono font-medium text-foreground">
                {selectedJob.jobType} · {selectedJob.status}
              </span>
              <Button type="button" size="xs" variant="ghost" onClick={() => setSelectedJob(null)}>
                {t("common.close")}
              </Button>
            </div>
            <pre className="max-h-40 overflow-auto font-mono text-[11px] text-muted-foreground whitespace-pre-wrap">
              {selectedJob.errorMessage || formatJobJsonPretty(selectedJob.resultJson)}
            </pre>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function EdgeConfirmActionDialog({
  open,
  onOpenChange,
  actionType,
  agent,
  onConfirm,
  pending,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  actionType: "rotate" | "revoke" | "delete" | null;
  agent: EdgeAgentRecord | null;
  onConfirm: () => Promise<void>;
  pending: boolean;
}) {
  const { t } = useTranslation();
  if (!actionType || !agent) return null;

  const isDestructive = actionType === "revoke" || actionType === "delete";
  const titleKey =
    actionType === "rotate"
      ? "gis.edge_confirm_rotate_title"
      : actionType === "revoke"
      ? "gis.edge_confirm_revoke_title"
      : "gis.edge_confirm_delete_title";
  const descKey =
    actionType === "rotate"
      ? "gis.edge_confirm_rotate_desc"
      : actionType === "revoke"
      ? "gis.edge_confirm_revoke_desc"
      : "gis.edge_confirm_delete_desc";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-card border-border text-foreground">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-2">
            {isDestructive ? (
              <ShieldAlert className="size-4 text-destructive" />
            ) : (
              <AlertTriangle className="size-4 text-primary" />
            )}
            {t(titleKey)}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {t(descKey, { name: agent.name, code: agent.agentCode })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="pt-2 border-t border-border gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={isDestructive ? "destructive" : "default"}
            disabled={pending}
            onClick={onConfirm}
          >
            {t("common.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
