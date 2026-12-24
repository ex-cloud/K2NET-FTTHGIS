import * as React from "react";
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
import { CheckCircle2, ClipboardCheck, Home, SearchCheck, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { useProjects } from "../../../hooks/useProjects";
import type { HomepassRecord } from "../../project/inventory/HomepassModals";

function buildLeadColumns(opts: {
  t: ReturnType<typeof useTranslation>["t"];
  canDispatch: boolean;
  isDispatching: boolean;
  onDispatch: (id: string) => void;
}): ColumnDef<HomepassRecord>[] {
  return [
    {
      accessorKey: "code",
      header: ({ column }) => <DataTableColumnHeader column={column} title={opts.t("inventory.homepass_col_premise")} />,
      cell: ({ row }) => (
        <div>
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-foreground">{row.original.code}</span>
            <Badge variant="outline" className="text-[10px] font-mono">{row.original.buildingType}</Badge>
          </div>
          <div className="text-[11px] text-muted-foreground truncate max-w-[260px]">{row.original.address}</div>
        </div>
      ),
    },
    {
      id: "nearestOdp",
      header: () => <span>{opts.t("inventory.homepass_col_odp")}</span>,
      cell: ({ row }) => {
        const dropText = row.original.estimatedDropMeters != null ? ` · ${Math.round(row.original.estimatedDropMeters)}m` : "";
        return (
          <span className="font-mono text-xs text-foreground">
            {row.original.nearestOdpCode || "—"}{dropText}
          </span>
        );
      },
    },
    {
      accessorKey: "estimatedRxDbm",
      header: () => <span>{opts.t("inventory.homepass_col_budget")}</span>,
      cell: ({ row }) => (
        <span className="font-mono text-xs text-foreground">
          {row.original.estimatedRxDbm != null ? `${row.original.estimatedRxDbm.toFixed(2)} dBm` : "—"}
        </span>
      ),
    },
    {
      id: "lead",
      header: () => <span>{opts.t("inventory.homepass_col_lead")}</span>,
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {row.original.leadName ? `${row.original.leadName} (${row.original.leadPhone || "-"})` : "—"}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: () => <span>{opts.t("common.status")}</span>,
      cell: ({ row }) => <Badge variant="secondary" className="text-[10px] font-mono">{row.original.status}</Badge>,
    },
    {
      id: "actions",
      header: () => <div className="text-right">{opts.t("common.actions")}</div>,
      cell: ({ row }) =>
        opts.canDispatch && row.original.status !== "CONVERTED" ? (
          <div className="flex justify-end">
            <Button
              size="xs"
              variant="outline"
              disabled={opts.isDispatching}
              onClick={() => opts.onDispatch(row.original.id)}
              className="h-6 px-2 text-[11px] gap-1"
            >
              <ClipboardCheck className="size-3" />
              {opts.t("inventory.homepass_dispatch_psb")}
            </Button>
          </div>
        ) : null,
    },
  ];
}

export function SalesLeadsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { canAccess } = usePermissions();
  const { projects } = useProjects();
  const canDispatch = canAccess("sales.feasibility.check") || canAccess("network.osp.manage") || canAccess("network.manage");

  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [projectFilter, setProjectFilter] = React.useState("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const { data: pageData, isLoading, isFetching, refetch } = useQuery<{ content?: HomepassRecord[] }>({
    queryKey: ["bss-global-homepasses", projectFilter],
    queryFn: () => {
      const qs = new URLSearchParams({ size: "200" });
      if (projectFilter !== "ALL") qs.set("projectId", projectFilter);
      return apiClient<{ content?: HomepassRecord[] }>(`/api/v1/network/homepasses?${qs.toString()}`);
    },
    staleTime: 20 * 1000,
  });

  const homepasses = React.useMemo(() => pageData?.content || [], [pageData]);

  const dispatchMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient<{ obsidianRef?: string }>(`/api/v1/network/homepasses/${id}/dispatch-psb`, { method: "POST" }),
    onSuccess: (res) => {
      toast.success(t("inventory.homepass_psb_dispatched", { ref: res.obsidianRef || "" }));
      void queryClient.invalidateQueries({ queryKey: ["bss-global-homepasses"] });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const stats = React.useMemo(() => {
    const total = homepasses.length;
    const leads = homepasses.filter((h) => h.status === "LEAD").length;
    const surveyed = homepasses.filter((h) => h.status === "SURVEYED").length;
    const converted = homepasses.filter((h) => h.status === "CONVERTED").length;
    return { total, leads, surveyed, converted };
  }, [homepasses]);

  const filtered = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return homepasses.filter((h) => {
      const matchSt = statusFilter === "ALL" || h.status === statusFilter;
      const matchQ =
        !q ||
        h.code.toLowerCase().includes(q) ||
        h.address.toLowerCase().includes(q) ||
        (h.leadName || "").toLowerCase().includes(q) ||
        (h.nearestOdpCode || "").toLowerCase().includes(q);
      return matchSt && matchQ;
    });
  }, [homepasses, searchQuery, statusFilter]);

  const columns = React.useMemo(
    () =>
      buildLeadColumns({
        t,
        canDispatch,
        isDispatching: dispatchMutation.isPending,
        onDispatch: (id) => dispatchMutation.mutate(id),
      }),
    [canDispatch, dispatchMutation, t]
  );

  return (
    <EnterpriseCommandCenterShell
      icon={<SearchCheck className="size-5" />}
      title={t("billing.bss_leads_title")}
      description={t("billing.bss_leads_subtitle")}
      compactView={compactView}
      metaChips={[
        { label: t("billing.bss_leads_kpi_leads"), count: stats.leads },
        { label: t("billing.bss_leads_kpi_surveyed"), count: stats.surveyed, variant: "muted" },
      ]}
      kpiGrid={
        <EnterpriseKpiGrid columns={4}>
          <RichKpiCard
            title={t("billing.bss_leads_kpi_total")}
            value={isLoading ? "..." : stats.total}
            description={t("billing.bss_leads_kpi_total_sub")}
            icon={<Home className="size-3.5" />}
          />
          <RichKpiCard
            title={t("billing.bss_leads_kpi_leads")}
            value={isLoading ? "..." : stats.leads}
            description={t("billing.bss_leads_kpi_leads_sub")}
            icon={<SearchCheck className="size-3.5" />}
          />
          <RichKpiCard
            title={t("billing.bss_leads_kpi_surveyed")}
            value={isLoading ? "..." : stats.surveyed}
            description={t("billing.bss_leads_kpi_surveyed_sub")}
            icon={<ClipboardCheck className="size-3.5" />}
          />
          <RichKpiCard
            title={t("billing.bss_leads_kpi_converted")}
            value={isLoading ? "..." : stats.converted}
            description={t("billing.bss_leads_kpi_converted_sub")}
            icon={<TrendingUp className="size-3.5" />}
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
            <div className="flex flex-wrap items-center gap-1.5">
              <Select value={projectFilter} onValueChange={setProjectFilter}>
                <SelectTrigger className="h-7 w-[150px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL" className="text-xs">{t("billing.sc_filter_all_projects")}</SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs">{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-7 w-[140px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL" className="text-xs">{t("common.all")}</SelectItem>
                  <SelectItem value="LEAD" className="text-xs">LEAD</SelectItem>
                  <SelectItem value="SURVEYED" className="text-xs">SURVEYED</SelectItem>
                  <SelectItem value="COVERED" className="text-xs">COVERED</SelectItem>
                  <SelectItem value="CONVERTED" className="text-xs">CONVERTED</SelectItem>
                </SelectContent>
              </Select>
            </div>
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
          icon: <CheckCircle2 className="size-6 text-muted-foreground" />,
          title: t("common.no_results"),
          description: t("billing.bss_leads_subtitle"),
        }}
      />
    </EnterpriseCommandCenterShell>
  );
}
