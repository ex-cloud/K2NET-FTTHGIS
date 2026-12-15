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
  Textarea,
} from "@k2net/ui";
import { AlertTriangle, Building2, Loader2, Network, Plus, Shield, Trash2, Wifi } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { useProjects } from "../../../hooks/useProjects";

interface NetworkVlanRecord {
  id: string;
  projectId: string;
  projectName?: string;
  vlanId: number;
  name: string;
  purpose: string;
  subnetCidr?: string | null;
  isActive: boolean;
  description?: string | null;
}

export function VlanRegistryPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const canManage = canAccess("ipam.manage") || canAccess("network.manage");
  const { projects = [] } = useProjects();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [projectFilter, setProjectFilter] = React.useState("ALL");
  const [purposeFilter, setPurposeFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<NetworkVlanRecord | null>(null);

  const [projectId, setProjectId] = React.useState("");
  const [vlanId, setVlanId] = React.useState("");
  const [name, setName] = React.useState("");
  const [purpose, setPurpose] = React.useState("PPPOE");
  const [subnetCidr, setSubnetCidr] = React.useState("");
  const [description, setDescription] = React.useState("");

  React.useEffect(() => {
    if (!modalOpen) return;
    setProjectId(projects[0]?.id || "");
    setVlanId("");
    setName("");
    setPurpose("PPPOE");
    setSubnetCidr("");
    setDescription("");
  }, [modalOpen, projects]);

  const { data: vlans = [], isLoading, isFetching, refetch } = useQuery<NetworkVlanRecord[]>({
    queryKey: ["network-vlans", projectFilter],
    queryFn: () => {
      const qs = projectFilter !== "ALL" ? `?projectId=${encodeURIComponent(projectFilter)}` : "";
      return apiClient<NetworkVlanRecord[]>(`/api/v1/network/vlans${qs}`);
    },
    staleTime: 20 * 1000,
  });

  const createMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiClient("/api/v1/network/vlans", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      setModalOpen(false);
      toast.success(t("inventory.vlan_created"));
      void queryClient.invalidateQueries({ queryKey: ["network-vlans"] });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient(`/api/v1/network/vlans/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeleteTarget(null);
      toast.success(t("inventory.vlan_deleted"));
      void queryClient.invalidateQueries({ queryKey: ["network-vlans"] });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const filtered = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vlans.filter((v) => {
      const matchP = purposeFilter === "ALL" || v.purpose === purposeFilter;
      const matchQ = !q || String(v.vlanId).includes(q) || v.name.toLowerCase().includes(q) || (v.subnetCidr || "").toLowerCase().includes(q);
      return matchP && matchQ;
    });
  }, [vlans, searchQuery, purposeFilter]);

  const columns = React.useMemo<ColumnDef<NetworkVlanRecord>[]>(
    () => [
      {
        accessorKey: "vlanId",
        header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.vlan_col_id")} />,
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="font-mono text-[11px]">VLAN {row.original.vlanId}</Badge>
            <span className="text-xs font-medium text-foreground">{row.original.name}</span>
          </div>
        ),
      },
      {
        accessorKey: "projectName",
        header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.vlan_col_pop")} />,
        cell: ({ row }) => <span className="text-xs text-muted-foreground">{row.original.projectName || "—"}</span>,
      },
      {
        accessorKey: "purpose",
        header: () => <span>{t("inventory.vlan_col_purpose")}</span>,
        cell: ({ row }) => <Badge variant="outline" className="text-[10px] font-mono">{row.original.purpose}</Badge>,
      },
      {
        accessorKey: "subnetCidr",
        header: () => <span>{t("inventory.vlan_col_subnet")}</span>,
        cell: ({ row }) => <span className="font-mono text-xs text-muted-foreground">{row.original.subnetCidr || "—"}</span>,
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) =>
          canManage ? (
            <div className="flex justify-end">
              <Button size="xs" variant="ghost" className="text-destructive" onClick={() => setDeleteTarget(row.original)} aria-label={t("common.delete")}>
                <Trash2 className="size-3" />
              </Button>
            </div>
          ) : null,
      },
    ],
    [canManage, t]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId || !name.trim()) return;
    createMutation.mutate({
      projectId,
      vlanId: Number.parseInt(vlanId, 10),
      name: name.trim(),
      purpose,
      subnetCidr: subnetCidr.trim() || null,
      description: description.trim() || null,
    });
  };

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Network className="size-5" />}
        title={t("inventory.vlan_title")}
        description={t("inventory.vlan_subtitle")}
        compactView={compactView}
        metaChips={[{ label: t("inventory.vlan_kpi_total"), count: vlans.length }]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard title={t("inventory.vlan_kpi_total")} value={vlans.length} description={t("inventory.vlan_kpi_total_sub")} icon={<Network className="size-3.5" />} />
            <RichKpiCard title={t("inventory.vlan_kpi_pppoe")} value={vlans.filter((v) => v.purpose === "PPPOE").length} description={t("inventory.vlan_kpi_pppoe_sub")} icon={<Wifi className="size-3.5" />} />
            <RichKpiCard title={t("inventory.vlan_kpi_mgmt")} value={vlans.filter((v) => v.purpose === "MGMT_OLT").length} description={t("inventory.vlan_kpi_mgmt_sub")} icon={<Shield className="size-3.5" />} />
            <RichKpiCard title={t("inventory.vlan_kpi_corp")} value={vlans.filter((v) => v.purpose === "CORPORATE").length} description={t("inventory.vlan_kpi_corp_sub")} icon={<Building2 className="size-3.5" />} />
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
                <Select value={projectFilter} onValueChange={setProjectFilter}>
                  <SelectTrigger className="h-7 w-[150px] text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL" className="text-xs">{t("billing.bss_all_projects")}</SelectItem>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id} className="text-xs">{p.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={purposeFilter} onValueChange={setPurposeFilter}>
                  <SelectTrigger className="h-7 w-[130px] text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL" className="text-xs">{t("common.all")}</SelectItem>
                    <SelectItem value="PPPOE" className="text-xs font-mono">PPPOE</SelectItem>
                    <SelectItem value="MGMT_OLT" className="text-xs font-mono">MGMT_OLT</SelectItem>
                    <SelectItem value="CORPORATE" className="text-xs font-mono">CORPORATE</SelectItem>
                    <SelectItem value="ISOLIR" className="text-xs font-mono">ISOLIR</SelectItem>
                    <SelectItem value="VOIP" className="text-xs font-mono">VOIP</SelectItem>
                    <SelectItem value="TRANSIT" className="text-xs font-mono">TRANSIT</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            }
            primaryAction={
              canManage ? (
                <Button size="sm" onClick={() => setModalOpen(true)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                  <Plus className="size-3.5" />
                  {t("inventory.vlan_add_btn")}
                </Button>
              ) : undefined
            }
          />
        }
      >
        <DataTable columns={columns} data={filtered} isLoading={isLoading} density="compact" showPagination={filtered.length > 15} pageSize={15} containerClassName="border-0 rounded-none shadow-none bg-transparent" />
      </EnterpriseCommandCenterShell>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-md border-border bg-card">
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <DialogHeader>
              <DialogTitle className="text-sm font-semibold">{t("inventory.vlan_add_btn")}</DialogTitle>
              <DialogDescription className="text-xs">{t("inventory.vlan_subtitle")}</DialogDescription>
            </DialogHeader>
            <div className="space-y-1">
              <Label className="text-xs">{t("inventory.vlan_col_pop")}</Label>
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs">{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">{t("inventory.vlan_field_id")}</Label>
                <Input type="number" min={1} max={4094} value={vlanId} onChange={(e) => setVlanId(e.target.value)} placeholder="210" className="h-8 text-xs font-mono" required />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{t("inventory.vlan_field_purpose")}</Label>
                <Select value={purpose} onValueChange={setPurpose}>
                  <SelectTrigger className="h-8 text-xs font-mono"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PPPOE" className="text-xs font-mono">PPPOE</SelectItem>
                    <SelectItem value="MGMT_OLT" className="text-xs font-mono">MGMT_OLT</SelectItem>
                    <SelectItem value="CORPORATE" className="text-xs font-mono">CORPORATE</SelectItem>
                    <SelectItem value="ISOLIR" className="text-xs font-mono">ISOLIR</SelectItem>
                    <SelectItem value="VOIP" className="text-xs font-mono">VOIP</SelectItem>
                    <SelectItem value="IPTV" className="text-xs font-mono">IPTV</SelectItem>
                    <SelectItem value="TRANSIT" className="text-xs font-mono">TRANSIT</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">{t("inventory.vlan_field_name")}</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="PPPoE-DAGO-RES" className="h-8 text-xs font-mono" required />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">{t("inventory.vlan_field_subnet")}</Label>
                <Input value={subnetCidr} onChange={(e) => setSubnetCidr(e.target.value)} placeholder="10.50.0.0/22" className="h-8 text-xs font-mono" />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("common.notes")}</Label>
              <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className="text-xs" />
            </div>
            <DialogFooter className="gap-2 pt-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setModalOpen(false)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
              <Button type="submit" size="sm" disabled={createMutation.isPending || !projectId || !name.trim()} className="h-7 px-2.5 text-xs font-medium gap-1.5">
                {createMutation.isPending && <Loader2 className="size-3.5 animate-spin" />}
                {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-md border-border bg-card">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle className="size-4 text-destructive" />
              {t("inventory.vlan_delete_confirm_title")}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {t("inventory.vlan_delete_confirm_desc", { vlanId: deleteTarget?.vlanId ?? "", name: deleteTarget?.name || "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setDeleteTarget(null)} className="h-7 px-2.5 text-xs font-medium">{t("common.cancel")}</Button>
            <Button type="button" size="sm" variant="destructive" disabled={deleteMutation.isPending} onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)} className="h-7 px-2.5 text-xs font-medium gap-1.5">
              {deleteMutation.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
