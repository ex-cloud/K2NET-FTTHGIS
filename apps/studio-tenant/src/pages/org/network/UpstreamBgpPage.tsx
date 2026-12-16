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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ColumnDef,
} from "@k2net/ui";
import { Globe, Activity, Gauge, Wallet, Plus, RefreshCw, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { UpstreamBgpFormModal, DeleteBgpPeerDialog, type UpstreamBgpPeerRecord } from "./UpstreamBgpModals";

const PEER_FILTERS = ["ALL", "IP_TRANSIT", "IX_PEERING", "PNI", "CDN_CACHE"] as const;

function formatIdr(v: number): string {
  return `IDR ${Math.round(v || 0).toLocaleString("en-US")}`;
}

export function UpstreamBgpPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canManage = canAccess("network.upstream.manage") || canAccess("network.manage");

  const [searchQuery, setSearchQuery] = React.useState("");
  const [peerTypeFilter, setPeerTypeFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<UpstreamBgpPeerRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<UpstreamBgpPeerRecord | null>(null);

  const { data: summary } = useQuery<{
    totalPeers: number;
    establishedPeers: number;
    totalCommittedCapacityMbps: number;
    totalMonthlyCostIdr: number;
  }>({
    queryKey: ["upstream-bgp-summary"],
    queryFn: () => apiClient("/api/v1/network/upstream/summary"),
    staleTime: 20 * 1000,
  });

  const { data: peersPage, isLoading, isFetching, refetch } = useQuery<{ content?: UpstreamBgpPeerRecord[] }>({
    queryKey: ["upstream-bgp-peers", peerTypeFilter],
    queryFn: () => apiClient(`/api/v1/network/upstream/peers?peerType=${encodeURIComponent(peerTypeFilter)}&size=100`),
    staleTime: 15 * 1000,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["upstream-bgp-summary"] });
    void queryClient.invalidateQueries({ queryKey: ["upstream-bgp-peers"] });
  };

  const saveMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editing
        ? apiClient<UpstreamBgpPeerRecord>(`/api/v1/network/upstream/peers/${editing.id}`, { method: "PUT", body: JSON.stringify(payload) })
        : apiClient<UpstreamBgpPeerRecord>("/api/v1/network/upstream/peers", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      toast.success(editing ? t("inventory.bgp_toast_updated") : t("inventory.bgp_toast_created"));
      setFormOpen(false);
      setEditing(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const probeMutation = useMutation({
    mutationFn: (id: string) => apiClient<UpstreamBgpPeerRecord>(`/api/v1/network/upstream/peers/${id}/probe`, { method: "POST" }),
    onSuccess: (res) => {
      if (res?.bgpState === "ESTABLISHED") {
        toast.success(t("inventory.bgp_toast_probed_established", { name: res.providerName, latency: res.latencyMs ?? 0 }));
      } else {
        toast.warning(t("inventory.bgp_toast_probed_down", {
          state: res?.bgpState || "DOWN",
          reason: res?.lastErrorMessage || "SNMP unreachable",
        }));
      }
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient<void>(`/api/v1/network/upstream/peers/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success(t("inventory.bgp_toast_deleted"));
      setDeleteTarget(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const peers = React.useMemo(() => {
    const raw = peersPage?.content || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((p) => [p.providerName, p.peerType, p.peerIp, String(p.remoteAsn), p.bgpState].join(" ").toLowerCase().includes(q));
  }, [peersPage, searchQuery]);

  const columns = React.useMemo<ColumnDef<UpstreamBgpPeerRecord>[]>(() => [
    {
      accessorKey: "providerName",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.bgp_col_provider")} />,
      cell: ({ row }) => (
        <div>
          <div className="text-xs font-medium text-foreground">{row.original.providerName}</div>
          <div className="flex items-center gap-1.5 mt-0.5">
            <Badge variant="outline" className="text-[10px] font-medium font-mono">{row.original.peerType}</Badge>
            <span className="text-[11px] font-mono text-muted-foreground">SLA ≥ {Number(row.original.slaTargetPercent).toFixed(2)}%</span>
          </div>
        </div>
      ),
    },
    {
      accessorKey: "peerIp",
      header: t("inventory.bgp_col_asn"),
      cell: ({ row }) => (
        <div className="text-xs font-mono">
          <div>AS{row.original.localAsn} ↔ AS{row.original.remoteAsn}</div>
          <div className="text-[11px] text-muted-foreground">
            Peer: {row.original.peerIp}{row.original.routerIp ? ` · Router: ${row.original.routerIp}` : ""}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "committedCapacityMbps",
      header: t("inventory.bgp_col_capacity"),
      cell: ({ row }) => (
        <div className="text-xs font-mono">
          <div>
            {row.original.committedCapacityMbps >= 1000
              ? `${(row.original.committedCapacityMbps / 1000).toFixed(1)} Gbps`
              : `${row.original.committedCapacityMbps} Mbps`}
            {row.original.burstCapacityMbps ? ` (Burst ${row.original.burstCapacityMbps}M)` : ""}
          </div>
          <div className="text-[11px] text-muted-foreground">{formatIdr(row.original.monthlyCostIdr)}/mo</div>
        </div>
      ),
    },
    {
      accessorKey: "bgpState",
      header: t("inventory.bgp_col_state"),
      cell: ({ row }) => (
        <div className="space-y-0.5 max-w-[210px]">
          <div className="flex items-center gap-1.5">
            <Badge
              variant={row.original.bgpState === "DOWN" || row.original.bgpState === "UNREACHABLE" ? "destructive" : row.original.bgpState === "ESTABLISHED" ? "secondary" : "outline"}
              className="text-[10px] font-medium font-mono"
            >
              {row.original.bgpState}
            </Badge>
            {row.original.latencyMs != null && <span className="text-[11px] font-mono text-muted-foreground">{row.original.latencyMs} ms</span>}
          </div>
          {row.original.lastErrorMessage && (
            <div className="text-[10px] text-destructive truncate" title={row.original.lastErrorMessage}>{row.original.lastErrorMessage}</div>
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
              <Button size="xs" variant="outline" disabled={probeMutation.isPending} onClick={() => probeMutation.mutate(row.original.id)} className="h-6 px-2 text-[11px] gap-1">
                <RefreshCw className="size-3" />
                {t("inventory.bgp_btn_probe")}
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
  ], [t, canManage, probeMutation]);

  const totalGbps = ((summary?.totalCommittedCapacityMbps ?? 0) / 1000).toFixed(1);

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Globe className="size-5" />}
        title={t("inventory.bgp_title")}
        description={t("inventory.bgp_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("inventory.bgp_kpi_peers"), count: summary?.totalPeers ?? peers.length },
          { label: t("inventory.bgp_kpi_established"), count: summary?.establishedPeers ?? 0, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard title={t("inventory.bgp_kpi_peers")} value={String(summary?.totalPeers ?? peers.length)} description={t("inventory.bgp_kpi_peers_sub")} icon={<Globe className="size-4" />} />
            <RichKpiCard title={t("inventory.bgp_kpi_established")} value={String(summary?.establishedPeers ?? 0)} description={t("inventory.bgp_kpi_established_sub")} icon={<Activity className="size-4" />} />
            <RichKpiCard title={t("inventory.bgp_kpi_capacity")} value={`${totalGbps} Gbps`} description={t("inventory.bgp_kpi_capacity_sub")} icon={<Gauge className="size-4" />} />
            <RichKpiCard title={t("inventory.bgp_kpi_cost")} value={formatIdr(summary?.totalMonthlyCostIdr ?? 0)} description={t("inventory.bgp_kpi_cost_sub")} icon={<Wallet className="size-4" />} />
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
              <Select value={peerTypeFilter} onValueChange={setPeerTypeFilter}>
                <SelectTrigger className="h-7 w-40 text-xs font-mono"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PEER_FILTERS.map((f) => <SelectItem key={f} value={f} className="text-xs font-mono">{f}</SelectItem>)}
                </SelectContent>
              </Select>
            }
            primaryAction={
              canManage ? (
                <Button size="sm" onClick={() => { setEditing(null); setFormOpen(true); }} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                  <Plus className="size-3.5" />
                  {t("inventory.bgp_btn_add")}
                </Button>
              ) : undefined
            }
          />
        }
      >
        <DataTable columns={columns} data={peers} isLoading={isLoading} density="compact" containerClassName="border-0 rounded-none shadow-none bg-transparent" />
      </EnterpriseCommandCenterShell>

      <UpstreamBgpFormModal open={formOpen} onOpenChange={(o) => { setFormOpen(o); if (!o) setEditing(null); }} editing={editing} isSubmitting={saveMutation.isPending} onSubmit={(p) => saveMutation.mutate(p)} />
      <DeleteBgpPeerDialog peer={deleteTarget} onClose={() => setDeleteTarget(null)} isSubmitting={deleteMutation.isPending} onConfirm={(id) => deleteMutation.mutate(id)} />
    </>
  );
}
