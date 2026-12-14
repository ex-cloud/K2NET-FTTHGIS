import * as React from "react";
import { useParams } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  DataTable,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  RichKpiCard,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@k2net/ui";
import { GitMerge, Radar, Send, Spline, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "../../../lib/api-client";
import { usePermissions } from "../../../hooks/use-permissions";
import { useTenantSubscription } from "../../../hooks/useTenantSubscription";
import type { JointClosureRecord } from "../inventory/ClosureModals";
import {
  OtdrAnalyzerCard,
  SplicingComposerCard,
  type CableOption,
  type FiberCoreItem,
  type FiberSpliceItem,
  type OtdrTraceItem,
} from "./SplicingOtdrPanels";

export function SplicingOtdrPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const params = useParams({ strict: false }) as { projectId?: string };
  const projectId = params?.projectId || "";
  const { canAccess } = usePermissions();
  const { canAccessOtdrLocalizer } = useTenantSubscription();
  const canManage = canAccess("network.otdr.analyze") || canAccess("network.manage");

  const [tab, setTab] = React.useState<"matrix" | "otdr">("matrix");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [compactView, setCompactView] = React.useState(false);
  const [selectedClosureId, setSelectedClosureId] = React.useState("");
  const [sourceCableId, setSourceCableId] = React.useState("");
  const [targetCableId, setTargetCableId] = React.useState("");

  const { data: closuresPage } = useQuery<{ content?: JointClosureRecord[] }>({
    queryKey: ["project-closures", projectId],
    enabled: Boolean(projectId),
    queryFn: () =>
      apiClient<{ content?: JointClosureRecord[] }>(
        `/api/v1/network/closures?size=200&projectId=${encodeURIComponent(projectId)}`
      ),
    staleTime: 30 * 1000,
  });

  const { data: cablesPage } = useQuery<{ content?: CableOption[] }>({
    queryKey: ["project-cables", projectId],
    enabled: Boolean(projectId),
    queryFn: () =>
      apiClient<{ content?: CableOption[] }>(
        `/api/v1/network/cables?size=200&projectId=${encodeURIComponent(projectId)}`
      ),
    staleTime: 30 * 1000,
  });

  const closures = React.useMemo(() => closuresPage?.content || [], [closuresPage]);
  const cables = React.useMemo(() => cablesPage?.content || [], [cablesPage]);

  React.useEffect(() => {
    if (!selectedClosureId && closures.length > 0) setSelectedClosureId(closures[0].id);
  }, [closures, selectedClosureId]);

  React.useEffect(() => {
    if (!sourceCableId && cables.length > 0) setSourceCableId(cables[0].id);
    if (!targetCableId && cables.length > 1) setTargetCableId(cables[1].id);
    else if (!targetCableId && cables.length > 0) setTargetCableId(cables[0].id);
  }, [cables, sourceCableId, targetCableId]);

  const { data: sourceCores = [] } = useQuery<FiberCoreItem[]>({
    queryKey: ["cable-cores", sourceCableId],
    enabled: Boolean(sourceCableId),
    queryFn: () => apiClient<FiberCoreItem[]>(`/api/v1/network/cables/${sourceCableId}/cores`),
    staleTime: 15 * 1000,
  });

  const { data: targetCores = [] } = useQuery<FiberCoreItem[]>({
    queryKey: ["cable-cores", targetCableId],
    enabled: Boolean(targetCableId),
    queryFn: () => apiClient<FiberCoreItem[]>(`/api/v1/network/cables/${targetCableId}/cores`),
    staleTime: 15 * 1000,
  });

  const { data: splices = [], isFetching: splicesFetching, refetch: refetchSplices } = useQuery<FiberSpliceItem[]>({
    queryKey: ["closure-splices", selectedClosureId],
    enabled: Boolean(selectedClosureId),
    queryFn: () =>
      apiClient<FiberSpliceItem[]>(`/api/v1/network/splices/by-closure/${selectedClosureId}`).catch(() => []),
    staleTime: 15 * 1000,
  });

  const { data: otdrPage, isFetching: otdrFetching, refetch: refetchOtdr } = useQuery<{ content?: OtdrTraceItem[] }>({
    queryKey: ["project-otdr-traces", projectId],
    enabled: Boolean(projectId),
    queryFn: () =>
      apiClient<{ content?: OtdrTraceItem[] }>(
        `/api/v1/network/otdr?size=100&projectId=${encodeURIComponent(projectId)}`
      ),
    staleTime: 15 * 1000,
  });

  const otdrTraces = React.useMemo(() => otdrPage?.content || [], [otdrPage]);

  const generateCoresMutation = useMutation({
    mutationFn: async (cableIds: string[]) => {
      const uniqueIds = Array.from(new Set(cableIds.filter(Boolean)));
      for (const cableId of uniqueIds) {
        await apiClient(`/api/v1/network/cables/${cableId}/cores/generate`, { method: "POST" });
      }
      return uniqueIds;
    },
    onSuccess: (ids) => {
      for (const cableId of ids) {
        void queryClient.invalidateQueries({ queryKey: ["cable-cores", cableId] });
      }
      toast.success(t("gis.splicing_generate_cores"));
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const createSpliceMutation = useMutation({
    mutationFn: (payload: { fromCoreId: string; toCoreId: string; jointClosureId?: string; spliceType: string; lossDb: number }) =>
      apiClient("/api/v1/network/splices", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      toast.success(t("gis.splicing_created"));
      void queryClient.invalidateQueries({ queryKey: ["closure-splices", selectedClosureId] });
      void queryClient.invalidateQueries({ queryKey: ["cable-cores", sourceCableId] });
      void queryClient.invalidateQueries({ queryKey: ["cable-cores", targetCableId] });
      void queryClient.invalidateQueries({ queryKey: ["project-closures", projectId] });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const deleteSpliceMutation = useMutation({
    mutationFn: (spliceId: string) => apiClient(`/api/v1/network/splices/${spliceId}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success(t("gis.splicing_deleted"));
      void queryClient.invalidateQueries({ queryKey: ["closure-splices", selectedClosureId] });
      void queryClient.invalidateQueries({ queryKey: ["cable-cores", sourceCableId] });
      void queryClient.invalidateQueries({ queryKey: ["cable-cores", targetCableId] });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const analyzeOtdrMutation = useMutation({
    mutationFn: (fd: FormData) => apiClient<OtdrTraceItem>("/api/v1/network/otdr/analyze", { method: "POST", body: fd }),
    onSuccess: (res) => {
      toast.success(
        t("gis.otdr_localized_success", {
          lat: res.faultLat ?? 0,
          lng: res.faultLng ?? 0,
          meters: res.faultDistanceMeters,
        })
      );
      void queryClient.invalidateQueries({ queryKey: ["project-otdr-traces", projectId] });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const dispatchOtdrMutation = useMutation({
    mutationFn: (traceId: string) =>
      apiClient(`/api/v1/network/otdr/${traceId}/dispatch-ticket`, { method: "POST" }),
    onSuccess: () => {
      toast.success(t("gis.otdr_ticket_dispatched"));
      void queryClient.invalidateQueries({ queryKey: ["project-otdr-traces", projectId] });
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("common.error_occurred")),
  });

  const spliceColumns = React.useMemo<ColumnDef<FiberSpliceItem>[]>(
    () => [
      {
        accessorKey: "fromCoreName",
        header: () => <span>{t("gis.splicing_col_source")}</span>,
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.fromCoreName || row.original.fromCoreId}</span>,
      },
      {
        accessorKey: "toCoreName",
        header: () => <span>{t("gis.splicing_col_target")}</span>,
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.toCoreName || row.original.toCoreId}</span>,
      },
      {
        accessorKey: "jointClosureCode",
        header: () => <span>{t("gis.splicing_col_closure")}</span>,
        cell: ({ row }) => <Badge variant="outline" className="text-[10px] font-mono">{row.original.jointClosureCode || "—"}</Badge>,
      },
      {
        id: "loss",
        header: () => <span>{t("gis.splicing_col_loss")}</span>,
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {row.original.lossDb ?? 0.05} dB · {row.original.spliceType}
          </span>
        ),
      },
      {
        id: "actions",
        header: () => <div className="text-right">{t("common.actions")}</div>,
        cell: ({ row }) =>
          canManage ? (
            <div className="flex justify-end">
              <Button
                size="xs"
                variant="ghost"
                className="text-destructive"
                onClick={() => deleteSpliceMutation.mutate(row.original.id)}
              >
                <Trash2 className="size-3" />
              </Button>
            </div>
          ) : null,
      },
    ],
    [canManage, deleteSpliceMutation, t]
  );

  const otdrColumns = React.useMemo<ColumnDef<OtdrTraceItem>[]>(
    () => [
      {
        accessorKey: "cableCode",
        header: () => <span>{t("gis.otdr_col_cable")}</span>,
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs font-semibold">{row.original.cableCode || "—"}</div>
            <div className="text-[11px] font-mono text-muted-foreground">
              {row.original.sorFormatVersion} · {row.original.wavelengthNm ?? 1550} nm
            </div>
          </div>
        ),
      },
      {
        accessorKey: "faultDistanceMeters",
        header: () => <span>{t("gis.otdr_col_distance")}</span>,
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {row.original.faultDistanceMeters} m / {Math.round(row.original.cableLengthMeters || 0)} m
          </span>
        ),
      },
      {
        id: "gps",
        header: () => <span>{t("gis.otdr_col_gps")}</span>,
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {row.original.faultLat}, {row.original.faultLng}
          </span>
        ),
      },
      {
        id: "landmark",
        header: () => <span>{t("gis.otdr_col_landmark")}</span>,
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-muted-foreground">
            {row.original.nearestPoleCode || row.original.nearestClosureCode || "—"}
          </span>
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
          canManage && !row.original.linkedTaskId ? (
            <div className="flex justify-end">
              <Button
                size="xs"
                variant="outline"
                disabled={dispatchOtdrMutation.isPending}
                onClick={() => dispatchOtdrMutation.mutate(row.original.id)}
                className="h-6 px-2 text-[11px] gap-1"
              >
                <Send className="size-3" />
                {t("gis.otdr_dispatch_ticket")}
              </Button>
            </div>
          ) : null,
      },
    ],
    [canManage, dispatchOtdrMutation, t]
  );

  const srcUsed = sourceCores.filter((c) => c.status === "USED").length;
  const tgtUsed = targetCores.filter((c) => c.status === "USED").length;

  return (
    <EnterpriseCommandCenterShell
      icon={<GitMerge className="size-5" />}
      title={t("gis.splicing_title")}
      description={t("gis.splicing_subtitle")}
      compactView={compactView}
      metaChips={[
        { label: t("gis.splicing_total_splices"), count: splices.length },
        { label: t("gis.splicing_tab_otdr"), count: otdrTraces.length, variant: "muted" },
      ]}
      kpiGrid={
        <div className="space-y-4">
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("gis.splicing_total_splices")}
              value={splices.length}
              description={t("gis.splicing_select_closure")}
              icon={<GitMerge className="size-3.5" />}
            />
            <RichKpiCard
              title={t("gis.splicing_source_used")}
              value={`${srcUsed} / ${sourceCores.length}`}
              description="TIA-598 Cores"
              icon={<Spline className="size-3.5" />}
            />
            <RichKpiCard
              title={t("gis.splicing_target_used")}
              value={`${tgtUsed} / ${targetCores.length}`}
              description="TIA-598 Cores"
              icon={<Spline className="size-3.5" />}
            />
            <RichKpiCard
              title={t("gis.splicing_tab_otdr")}
              value={otdrTraces.length}
              description="SR-4731 + ST_LineInterpolatePoint"
              icon={<Radar className="size-3.5" />}
            />
          </EnterpriseKpiGrid>

          {tab === "matrix" ? (
            <SplicingComposerCard
              closures={closures}
              cables={cables}
              selectedClosureId={selectedClosureId}
              onSelectClosure={setSelectedClosureId}
              sourceCableId={sourceCableId}
              onSelectSourceCable={setSourceCableId}
              targetCableId={targetCableId}
              onSelectTargetCable={setTargetCableId}
              sourceCores={sourceCores}
              targetCores={targetCores}
              canManage={canManage}
              isGenerating={generateCoresMutation.isPending}
              isSplicing={createSpliceMutation.isPending}
              onGenerateCores={(ids) => generateCoresMutation.mutate(ids)}
              onCreateSplice={(payload) => createSpliceMutation.mutate(payload)}
            />
          ) : (
            <OtdrAnalyzerCard
              cables={cables}
              unlocked={canAccessOtdrLocalizer}
              canAnalyze={canManage}
              isAnalyzing={analyzeOtdrMutation.isPending}
              onAnalyze={(fd) => analyzeOtdrMutation.mutate(fd)}
            />
          )}
        </div>
      }
      toolbar={
        <EnterpriseToolbar
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t("common.search")}
          compactView={compactView}
          onToggleCompactView={() => setCompactView((v) => !v)}
          onRefresh={() => {
            void refetchSplices();
            void refetchOtdr();
          }}
          isRefreshing={splicesFetching || otdrFetching}
          filters={
            <Tabs value={tab} onValueChange={(v) => setTab(v as "matrix" | "otdr")}>
              <TabsList className="h-7 p-0.5">
                <TabsTrigger value="matrix" className="h-6 text-xs px-2.5 gap-1">
                  <GitMerge className="size-3" />
                  {t("gis.splicing_tab_matrix")}
                </TabsTrigger>
                <TabsTrigger value="otdr" className="h-6 text-xs px-2.5 gap-1">
                  <Radar className="size-3" />
                  {t("gis.splicing_tab_otdr")}
                </TabsTrigger>
              </TabsList>
            </Tabs>
          }
        />
      }
    >
      {tab === "matrix" ? (
        <DataTable
          columns={spliceColumns}
          data={splices.filter((s) =>
            !searchQuery.trim() ||
            (s.fromCoreName || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
            (s.toCoreName || "").toLowerCase().includes(searchQuery.toLowerCase())
          )}
          density="compact"
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
          emptyState={{
            icon: <GitMerge className="size-6 text-muted-foreground" />,
            title: t("common.no_results"),
            description: t("gis.splicing_subtitle"),
          }}
        />
      ) : (
        <DataTable
          columns={otdrColumns}
          data={otdrTraces.filter((tr) =>
            !searchQuery.trim() ||
            (tr.cableCode || "").toLowerCase().includes(searchQuery.toLowerCase())
          )}
          density="compact"
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
          emptyState={{
            icon: <Radar className="size-6 text-muted-foreground" />,
            title: t("common.no_results"),
            description: t("gis.splicing_subtitle"),
          }}
        />
      )}
    </EnterpriseCommandCenterShell>
  );
}
