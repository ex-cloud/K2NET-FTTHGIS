import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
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
  Input,
  Label,
  RichKpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@k2net/ui";
import { AlertTriangle, Globe, Layers, Loader2, Percent, Plus, Server, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { useProjects } from "../../../hooks/useProjects";

interface IpamPoolRecord {
  id: string;
  projectId?: string | null;
  projectName?: string | null;
  name: string;
  cidr: string;
  gatewayIp?: string | null;
  poolType: string;
  vlanId?: number | null;
  dnsPrimary?: string | null;
  totalUsableIps: number;
  allocatedCount: number;
  utilizationPercent: number;
  isActive: boolean;
}

interface IpamAllocRecord {
  id: string;
  poolId: string;
  poolName: string;
  poolCidr: string;
  ipAddress: string;
  status: string;
  assignedToType: string;
  assignedLabel?: string | null;
  notes?: string | null;
}

function CreatePoolModal({
  open,
  onOpenChange,
  projects,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  projects: { id: string; name: string }[];
  isSubmitting: boolean;
  onSubmit: (payload: Record<string, unknown>) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = React.useState("");
  const [projectId, setProjectId] = React.useState("GLOBAL");
  const [cidr, setCidr] = React.useState("");
  const [gatewayIp, setGatewayIp] = React.useState("");
  const [poolType, setPoolType] = React.useState("PPPOE_DYNAMIC");
  const [vlanId, setVlanId] = React.useState("");
  const [dnsPrimary, setDnsPrimary] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    setName("");
    setProjectId(projects[0]?.id || "GLOBAL");
    setCidr("");
    setGatewayIp("");
    setPoolType("PPPOE_DYNAMIC");
    setVlanId("");
    setDnsPrimary("");
  }, [open, projects]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !cidr.trim()) return;
    onSubmit({
      name: name.trim(),
      projectId: projectId !== "GLOBAL" ? projectId : null,
      cidr: cidr.trim(),
      gatewayIp: gatewayIp.trim() || null,
      poolType,
      vlanId: vlanId.trim() ? Number.parseInt(vlanId, 10) : null,
      dnsPrimary: dnsPrimary.trim() || null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{t("inventory.ipam_add_pool_btn")}</DialogTitle>
            <DialogDescription className="text-xs">{t("inventory.ipam_subtitle")}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.asset_name")}</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="PPPoE-POP-DAGO" className="h-8 text-xs font-mono" required />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.ipam_field_cidr")}</Label>
              <Input value={cidr} onChange={(e) => setCidr(e.target.value)} placeholder="10.50.0.0/22" className="h-8 text-xs font-mono" required />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.ipam_field_pool_type")}</Label>
              <Select value={poolType} onValueChange={setPoolType}>
                <SelectTrigger className="h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="PPPOE_DYNAMIC" className="text-xs font-mono">PPPOE_DYNAMIC</SelectItem>
                  <SelectItem value="STATIC_DEDICATED" className="text-xs font-mono">STATIC_DEDICATED</SelectItem>
                  <SelectItem value="MANAGEMENT" className="text-xs font-mono">MANAGEMENT</SelectItem>
                  <SelectItem value="INFRA_LOOPBACK" className="text-xs font-mono">INFRA_LOOPBACK</SelectItem>
                  <SelectItem value="CGNAT" className="text-xs font-mono">CGNAT</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.radius_nas_field_project")}</Label>
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="GLOBAL" className="text-xs">{t("billing.bss_all_projects")}</SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs">{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.ipam_field_gateway")}</Label>
              <Input value={gatewayIp} onChange={(e) => setGatewayIp(e.target.value)} placeholder="10.50.0.1" className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.vlan_field_id")}</Label>
              <Input type="number" min={1} max={4094} value={vlanId} onChange={(e) => setVlanId(e.target.value)} placeholder="210" className="h-8 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.ipam_field_dns")}</Label>
              <Input value={dnsPrimary} onChange={(e) => setDnsPrimary(e.target.value)} placeholder="1.1.1.1" className="h-8 text-xs font-mono" />
            </div>
          </div>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="submit" size="sm" disabled={isSubmitting || !name.trim() || !cidr.trim()} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AllocateIpModal({
  open,
  onOpenChange,
  pools,
  isSubmitting,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  pools: IpamPoolRecord[];
  isSubmitting: boolean;
  onSubmit: (payload: Record<string, unknown>) => void;
}) {
  const { t } = useTranslation();
  const [poolId, setPoolId] = React.useState("");
  const [ipAddress, setIpAddress] = React.useState("");
  const [assignedToType, setAssignedToType] = React.useState("SUBSCRIBER");
  const [assignedLabel, setAssignedLabel] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    setPoolId(pools[0]?.id || "");
    setIpAddress("");
    setAssignedToType("SUBSCRIBER");
    setAssignedLabel("");
  }, [open, pools]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!poolId || !ipAddress.trim()) return;
    onSubmit({
      poolId,
      ipAddress: ipAddress.trim(),
      assignedToType,
      assignedLabel: assignedLabel.trim() || null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md border-border bg-card">
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">{t("inventory.ipam_alloc_ip_btn")}</DialogTitle>
            <DialogDescription className="text-xs">{t("inventory.ipam_subtitle")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.ipam_field_pool")}</Label>
            <Select value={poolId} onValueChange={setPoolId}>
              <SelectTrigger className="h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
              <SelectContent>
                {pools.map((p) => (
                  <SelectItem key={p.id} value={p.id} className="text-xs font-mono">{p.name} ({p.cidr})</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.ipam_field_ip")}</Label>
              <Input value={ipAddress} onChange={(e) => setIpAddress(e.target.value)} placeholder="10.50.0.10" className="h-8 text-xs font-mono" required />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.ipam_field_target_type")}</Label>
              <Select value={assignedToType} onValueChange={setAssignedToType}>
                <SelectTrigger className="h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="SUBSCRIBER" className="text-xs font-mono">SUBSCRIBER</SelectItem>
                  <SelectItem value="OLT" className="text-xs font-mono">OLT</SelectItem>
                  <SelectItem value="ROUTER" className="text-xs font-mono">ROUTER</SelectItem>
                  <SelectItem value="NAS" className="text-xs font-mono">NAS</SelectItem>
                  <SelectItem value="SERVER" className="text-xs font-mono">SERVER</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">{t("inventory.ipam_field_target_label")}</Label>
            <Input value={assignedLabel} onChange={(e) => setAssignedLabel(e.target.value)} placeholder="CUST-0001 / OLT-DAGO-01" className="h-8 text-xs" />
          </div>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="submit" size="sm" disabled={isSubmitting || !poolId || !ipAddress.trim()} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function IpamPoolsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canManage = canAccess("ipam.manage") || canAccess("network.manage");
  const { projects = [] } = useProjects();

  const [tab, setTab] = React.useState<"pools" | "allocs">("pools");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [projectFilter, setProjectFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [poolModalOpen, setPoolModalOpen] = React.useState(false);
  const [allocModalOpen, setAllocModalOpen] = React.useState(false);
  const [deletePoolTarget, setDeletePoolTarget] = React.useState<IpamPoolRecord | null>(null);
  const [releaseAllocTarget, setReleaseAllocTarget] = React.useState<IpamAllocRecord | null>(null);

  const { data: pools = [], isLoading, isFetching, refetch } = useQuery<IpamPoolRecord[]>({
    queryKey: ["ipam-pools", projectFilter],
    queryFn: () => {
      const qs = projectFilter !== "ALL" ? `?projectId=${encodeURIComponent(projectFilter)}` : "";
      return apiClient<IpamPoolRecord[]>(`/api/v1/network/ipam/pools${qs}`);
    },
    staleTime: 20 * 1000,
  });

  const { data: allocs = [] } = useQuery<IpamAllocRecord[]>({
    queryKey: ["ipam-allocations"],
    queryFn: () => apiClient<IpamAllocRecord[]>("/api/v1/network/ipam/allocations"),
    staleTime: 20 * 1000,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["ipam-pools"] });
    void queryClient.invalidateQueries({ queryKey: ["ipam-allocations"] });
  };

  const createPoolMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiClient("/api/v1/network/ipam/pools", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      setPoolModalOpen(false);
      toast.success(t("inventory.ipam_pool_created"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const deletePoolMutation = useMutation({
    mutationFn: (id: string) => apiClient(`/api/v1/network/ipam/pools/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeletePoolTarget(null);
      toast.success(t("inventory.ipam_pool_deleted"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const allocMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiClient("/api/v1/network/ipam/allocations", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      setAllocModalOpen(false);
      toast.success(t("inventory.ipam_alloc_created"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const releaseMutation = useMutation({
    mutationFn: (id: string) => apiClient(`/api/v1/network/ipam/allocations/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setReleaseAllocTarget(null);
      toast.success(t("inventory.ipam_alloc_released"));
      invalidateAll();
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const totalUsable = pools.reduce((acc, p) => acc + (p.totalUsableIps || 0), 0);
  const totalAllocated = pools.reduce((acc, p) => acc + (p.allocatedCount || 0), 0);
  const avgUtil = totalUsable > 0 ? ((totalAllocated / totalUsable) * 100).toFixed(1) : "0";

  const filteredPools = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return pools;
    return pools.filter((p) => p.name.toLowerCase().includes(q) || p.cidr.toLowerCase().includes(q) || p.poolType.toLowerCase().includes(q));
  }, [pools, searchQuery]);

  const filteredAllocs = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allocs;
    return allocs.filter((a) => a.ipAddress.toLowerCase().includes(q) || (a.assignedLabel || "").toLowerCase().includes(q) || a.poolName.toLowerCase().includes(q));
  }, [allocs, searchQuery]);

  const poolColumns = React.useMemo<ColumnDef<IpamPoolRecord>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.ipam_pool_col_name")} />,
        cell: ({ row }) => (
          <div>
            <div className="text-xs font-medium text-foreground font-mono">{row.original.name}</div>
            <div className="text-[11px] text-muted-foreground">{row.original.projectName || t("billing.bss_all_projects")}</div>
          </div>
        ),
      },
      {
        accessorKey: "cidr",
        header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.ipam_pool_col_cidr")} />,
        cell: ({ row }) => (
          <div className="font-mono text-xs">
            <div className="text-foreground">{row.original.cidr}</div>
            {row.original.gatewayIp && <div className="text-[10px] text-muted-foreground">GW: {row.original.gatewayIp}</div>}
          </div>
        ),
      },
      {
        accessorKey: "poolType",
        header: () => <span>{t("inventory.ipam_pool_col_type")}</span>,
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <Badge variant="outline" className="text-[10px] font-mono">{row.original.poolType}</Badge>
            {row.original.vlanId && <Badge variant="secondary" className="text-[10px] font-mono">VLAN {row.original.vlanId}</Badge>}
          </div>
        ),
      },
      {
        accessorKey: "utilizationPercent",
        header: () => <span>{t("inventory.ipam_pool_col_util")}</span>,
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground">
            {row.original.allocatedCount} / {row.original.totalUsableIps} ({row.original.utilizationPercent}%)
          </span>
        ),
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) =>
          canManage ? (
            <div className="flex justify-end">
              <Button size="xs" variant="ghost" className="text-destructive" onClick={() => setDeletePoolTarget(row.original)} aria-label={t("common.delete")}>
                <Trash2 className="size-3" />
              </Button>
            </div>
          ) : null,
      },
    ],
    [canManage, t]
  );

  const allocColumns = React.useMemo<ColumnDef<IpamAllocRecord>[]>(
    () => [
      {
        accessorKey: "ipAddress",
        header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.ipam_alloc_col_ip")} />,
        cell: ({ row }) => (
          <div className="font-mono text-xs">
            <div className="font-medium text-foreground">{row.original.ipAddress}</div>
            <div className="text-[10px] text-muted-foreground">{row.original.poolName} ({row.original.poolCidr})</div>
          </div>
        ),
      },
      {
        accessorKey: "assignedLabel",
        header: () => <span>{t("inventory.ipam_alloc_col_target")}</span>,
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <Badge variant="outline" className="text-[10px] font-mono">{row.original.assignedToType}</Badge>
            <span className="text-xs text-foreground">{row.original.assignedLabel || "—"}</span>
          </div>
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
        cell: ({ row }) =>
          canManage ? (
            <div className="flex justify-end">
              <Button size="xs" variant="outline" className="h-6 px-2 text-[11px] text-destructive border-destructive/40" onClick={() => setReleaseAllocTarget(row.original)}>
                {t("inventory.ipam_release_btn")}
              </Button>
            </div>
          ) : null,
      },
    ],
    [canManage, t]
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Globe className="size-5" />}
        title={t("inventory.ipam_title")}
        description={t("inventory.ipam_subtitle")}
        compactView={compactView}
        metaChips={[
          { label: t("inventory.ipam_kpi_pools"), count: pools.length },
          { label: t("inventory.ipam_kpi_allocated"), count: allocs.length, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard title={t("inventory.ipam_kpi_pools")} value={pools.length} description={t("inventory.ipam_kpi_pools_sub")} icon={<Globe className="size-3.5" />} />
            <RichKpiCard title={t("inventory.ipam_kpi_usable")} value={totalUsable.toLocaleString()} description={t("inventory.ipam_kpi_usable_sub")} icon={<Layers className="size-3.5" />} />
            <RichKpiCard title={t("inventory.ipam_kpi_allocated")} value={totalAllocated} description={t("inventory.ipam_kpi_allocated_sub")} icon={<Server className="size-3.5" />} />
            <RichKpiCard title={t("inventory.ipam_kpi_util")} value={`${avgUtil}%`} description={t("inventory.ipam_kpi_util_sub")} icon={<Percent className="size-3.5" />} />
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
              <div className="flex items-center gap-2">
                <Tabs value={tab} onValueChange={(v) => setTab(v as "pools" | "allocs")}>
                  <TabsList className="h-7">
                    <TabsTrigger value="pools" className="text-xs h-6 px-2.5">{t("inventory.ipam_tab_pools")}</TabsTrigger>
                    <TabsTrigger value="allocs" className="text-xs h-6 px-2.5">{t("inventory.ipam_tab_allocs")}</TabsTrigger>
                  </TabsList>
                </Tabs>
                <Select value={projectFilter} onValueChange={setProjectFilter}>
                  <SelectTrigger className="h-7 w-[150px] text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL" className="text-xs">{t("billing.bss_all_projects")}</SelectItem>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id} className="text-xs">{p.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            }
            primaryAction={
              canManage ? (
                <div className="flex items-center gap-1.5">
                  {pools.length > 0 && (
                    <Button size="sm" variant="outline" onClick={() => setAllocModalOpen(true)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                      <Plus className="size-3.5" />
                      {t("inventory.ipam_alloc_ip_btn")}
                    </Button>
                  )}
                  <Button size="sm" onClick={() => setPoolModalOpen(true)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                    <Plus className="size-3.5" />
                    {t("inventory.ipam_add_pool_btn")}
                  </Button>
                </div>
              ) : undefined
            }
          />
        }
      >
        {tab === "pools" ? (
          <DataTable columns={poolColumns} data={filteredPools} isLoading={isLoading} density="compact" showPagination={filteredPools.length > 15} pageSize={15} containerClassName="border-0 rounded-none shadow-none bg-transparent" />
        ) : (
          <DataTable columns={allocColumns} data={filteredAllocs} isLoading={isLoading} density="compact" showPagination={filteredAllocs.length > 15} pageSize={15} containerClassName="border-0 rounded-none shadow-none bg-transparent" />
        )}
      </EnterpriseCommandCenterShell>

      <CreatePoolModal open={poolModalOpen} onOpenChange={setPoolModalOpen} projects={projects} isSubmitting={createPoolMutation.isPending} onSubmit={(p) => createPoolMutation.mutate(p)} />
      <AllocateIpModal open={allocModalOpen} onOpenChange={setAllocModalOpen} pools={pools} isSubmitting={allocMutation.isPending} onSubmit={(p) => allocMutation.mutate(p)} />

      <Dialog open={Boolean(deletePoolTarget)} onOpenChange={(o) => !o && setDeletePoolTarget(null)}>
        <DialogContent className="sm:max-w-md border-border bg-card">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle className="size-4 text-destructive" />
              {t("inventory.ipam_delete_pool_title")}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {t("inventory.ipam_delete_pool_desc", { name: deletePoolTarget?.name || "", cidr: deletePoolTarget?.cidr || "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setDeletePoolTarget(null)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="button" size="sm" variant="destructive" disabled={deletePoolMutation.isPending} onClick={() => deletePoolTarget && deletePoolMutation.mutate(deletePoolTarget.id)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {deletePoolMutation.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(releaseAllocTarget)} onOpenChange={(o) => !o && setReleaseAllocTarget(null)}>
        <DialogContent className="sm:max-w-md border-border bg-card">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle className="size-4 text-destructive" />
              {t("inventory.ipam_release_confirm_title")}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {t("inventory.ipam_release_confirm_desc", { ip: releaseAllocTarget?.ipAddress || "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setReleaseAllocTarget(null)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="button" size="sm" variant="destructive" disabled={releaseMutation.isPending} onClick={() => releaseAllocTarget && releaseMutation.mutate(releaseAllocTarget.id)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {releaseMutation.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {t("inventory.ipam_release_btn")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
