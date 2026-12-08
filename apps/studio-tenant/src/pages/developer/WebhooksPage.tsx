import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Play,
  Plus,
  RotateCw,
  ShieldCheck,
  Trash2,
  Webhook,
  XCircle,
} from "lucide-react";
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
  RichKpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../lib/api-client";
import { getCurrentOrgSlug } from "../../lib/domain";
import {
  CreateWebhookModal,
  WebhookDeliveriesModal,
} from "../../components/developer";
import { DeveloperNavTabs } from "../../components/developer/DeveloperNavTabs";

export interface WebhookItem {
  id: string;
  name: string;
  url: string;
  signingSecret: string;
  events: string[];
  isActive: boolean;
  headers?: string | null;
  failureCount: number;
  lastDeliveryAt?: string | null;
  lastDeliveryStatus?: string | null;
  createdAt: string;
}

interface TestPingResult {
  success: boolean;
  status: number;
  latencyMs: number;
  eventName: string;
  targetUrl: string;
  responseBody?: string | null;
  errorMessage?: string | null;
}

type StatusFilter = "ALL" | "ACTIVE" | "INACTIVE" | "FAILING";
type TranslateFn = ReturnType<typeof useTranslation>["t"];

function buildWebhookColumns(
  t: TranslateFn,
  pingingWebhookId: string | null,
  onPing: (id: string) => void,
  onDeliveries: (wh: WebhookItem) => void,
  onRollSecret: (id: string) => void,
  onRequestDelete: (wh: WebhookItem) => void
): ColumnDef<WebhookItem>[] {
  return [
    {
      accessorKey: "name",
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title={t("settings.developer.webhooks_col_endpoint")}
        />
      ),
      cell: ({ row }) => {
        const wh = row.original;
        return (
          <div className="min-w-0 max-w-[320px] space-y-0.5">
            <div className="font-semibold text-xs text-foreground truncate">
              {wh.name}
            </div>
            <div
              className="font-mono text-[11px] text-muted-foreground truncate"
              title={wh.url}
            >
              {wh.url}
            </div>
          </div>
        );
      },
    },
    {
      id: "events",
      header: t("settings.developer.webhooks_col_events"),
      cell: ({ row }) => {
        const events = row.original.events || [];
        const visible = events.slice(0, 3);
        const extra = Math.max(0, events.length - 3);
        return (
          <div className="flex flex-wrap items-center gap-1 max-w-[260px]">
            {visible.map((ev) => (
              <Badge
                key={ev}
                variant="secondary"
                className="text-[10px] font-mono font-normal px-1.5 py-0 h-5"
              >
                {ev}
              </Badge>
            ))}
            {extra > 0 && (
              <Badge
                variant="outline"
                className="text-[10px] font-mono px-1.5 py-0 h-5"
                title={events.slice(3).join(", ")}
              >
                +{extra}
              </Badge>
            )}
          </div>
        );
      },
    },
    {
      accessorKey: "isActive",
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title={t("settings.developer.webhooks_col_status")}
        />
      ),
      cell: ({ row }) =>
        row.original.isActive ? (
          <Badge
            variant="outline"
            className="text-[10px] font-mono px-1.5 py-0 h-5 bg-primary/10 text-primary border-primary/20"
          >
            {t("settings.developer.status_active")}
          </Badge>
        ) : (
          <Badge
            variant="outline"
            className="text-[10px] font-mono px-1.5 py-0 h-5 bg-muted/40 text-muted-foreground border-border"
          >
            {t("settings.developer.status_revoked")}
          </Badge>
        ),
    },
    {
      accessorKey: "lastDeliveryAt",
      header: t("settings.developer.webhooks_col_delivery"),
      cell: ({ row }) => {
        const wh = row.original;
        return (
          <div className="text-[11px] font-mono space-y-0.5">
            <div className="text-foreground">
              {wh.lastDeliveryAt
                ? new Date(wh.lastDeliveryAt).toLocaleString([], {
                    month: "short",
                    day: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "—"}
            </div>
            {wh.lastDeliveryStatus && (
              <div className="flex items-center gap-1 text-[10px]">
                {wh.lastDeliveryStatus === "SUCCESS" ? (
                  <CheckCircle2 className="size-3 text-primary" />
                ) : (
                  <XCircle className="size-3 text-destructive" />
                )}
                <span className="text-muted-foreground">{wh.lastDeliveryStatus}</span>
              </div>
            )}
          </div>
        );
      },
    },
    {
      id: "actions",
      header: () => <div className="text-right">{t("common.actions")}</div>,
      enableSorting: false,
      cell: ({ row }) => {
        const wh = row.original;
        return (
          <div className="flex items-center justify-end gap-1.5">
            <Button
              size="xs"
              variant="outline"
              disabled={pingingWebhookId === wh.id}
              onClick={() => onPing(wh.id)}
              className="gap-1 border-border h-6 px-2 text-[11px] cursor-pointer"
            >
              <Play className="size-3" />
              <span className="hidden xl:inline">{t("settings.developer.test_ping_btn")}</span>
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() => onDeliveries(wh)}
              className="gap-1 border-border h-6 px-2 text-[11px] cursor-pointer"
            >
              <Eye className="size-3" />
              <span className="hidden xl:inline">{t("settings.developer.delivery_logs_btn")}</span>
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() => onRollSecret(wh.id)}
              className="gap-1 border-border h-6 px-2 text-[11px] cursor-pointer"
            >
              <RotateCw className="size-3" />
              <span className="hidden xl:inline">{t("settings.developer.roll_secret_btn")}</span>
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() => onRequestDelete(wh)}
              aria-label={t("settings.developer.webhooks_delete_confirm")}
              className="text-destructive hover:bg-destructive/10 hover:text-destructive border-border h-6 px-2 cursor-pointer"
            >
              <Trash2 className="size-3" />
            </Button>
          </div>
        );
      },
    },
  ];
}

export function WebhooksPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const orgSlug = getCurrentOrgSlug() || "system";

  const [createModalOpen, setCreateModalOpen] = React.useState(false);
  const [selectedWebhookForDeliveries, setSelectedWebhookForDeliveries] =
    React.useState<WebhookItem | null>(null);
  const [webhookToDelete, setWebhookToDelete] = React.useState<WebhookItem | null>(null);
  const [pingingWebhookId, setPingingWebhookId] = React.useState<string | null>(null);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const queryKey = ["tenant-developer-webhooks", orgSlug];

  const { data: webhooks = [], isLoading, refetch, isFetching } = useQuery<WebhookItem[]>({
    queryKey,
    queryFn: async () => {
      const res = await apiClient<WebhookItem[]>(
        `/api/v1/organizations/${orgSlug}/developer/webhooks`
      );
      return Array.isArray(res) ? res : [];
    },
  });

  const createMutation = useMutation({
    mutationFn: async (payload: { name: string; url: string; events: string[] }) =>
      apiClient<WebhookItem>(`/api/v1/organizations/${orgSlug}/developer/webhooks`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey });
      setCreateModalOpen(false);
      toast.success(t("common.saved_successfully"));
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || "Failed to create webhook"),
  });

  const testPingMutation = useMutation({
    mutationFn: async (webhookId: string) => {
      setPingingWebhookId(webhookId);
      return apiClient<TestPingResult>(
        `/api/v1/organizations/${orgSlug}/developer/webhooks/${webhookId}/test-ping`,
        { method: "POST" }
      );
    },
    onSuccess: (data) => {
      setPingingWebhookId(null);
      void queryClient.invalidateQueries({ queryKey });
      if (data.success) {
        toast.success(`HTTP ${data.status} (${data.latencyMs}ms)`);
      } else {
        toast.error(`HTTP ${data.status}: ${data.errorMessage || t("settings.developer.status_failed")}`);
      }
    },
    onError: (err: unknown) => {
      setPingingWebhookId(null);
      toast.error((err as Error)?.message || t("settings.developer.status_failed"));
    },
  });

  const rollSecretMutation = useMutation({
    mutationFn: async (webhookId: string) =>
      apiClient<WebhookItem>(
        `/api/v1/organizations/${orgSlug}/developer/webhooks/${webhookId}/roll-secret`,
        { method: "POST" }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey });
      toast.success(t("common.saved_successfully"));
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("settings.developer.status_failed")),
  });

  const deleteMutation = useMutation({
    mutationFn: async (webhookId: string) =>
      apiClient(`/api/v1/organizations/${orgSlug}/developer/webhooks/${webhookId}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      setWebhookToDelete(null);
      void queryClient.invalidateQueries({ queryKey });
      toast.success(t("common.deleted_successfully"));
    },
    onError: (err: unknown) => toast.error((err as Error)?.message || t("settings.developer.status_failed")),
  });

  const stats = React.useMemo(() => {
    let active = 0;
    let failing = 0;
    let healthy = 0;
    for (const wh of webhooks) {
      if (wh.isActive) active += 1;
      if ((wh.failureCount || 0) > 0 || (wh.lastDeliveryStatus && wh.lastDeliveryStatus !== "SUCCESS")) {
        failing += 1;
      }
      if (wh.lastDeliveryStatus === "SUCCESS") healthy += 1;
    }
    return { active, failing, healthy };
  }, [webhooks]);

  const filteredWebhooks = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return webhooks.filter((w) => {
      if (statusFilter === "ACTIVE" && !w.isActive) return false;
      if (statusFilter === "INACTIVE" && w.isActive) return false;
      if (
        statusFilter === "FAILING" &&
        !((w.failureCount || 0) > 0 || (w.lastDeliveryStatus && w.lastDeliveryStatus !== "SUCCESS"))
      ) {
        return false;
      }
      if (!q) return true;
      return (
        (w.name || "").toLowerCase().includes(q) ||
        (w.url || "").toLowerCase().includes(q) ||
        (w.events || []).some((ev) => (ev || "").toLowerCase().includes(q))
      );
    });
  }, [webhooks, searchQuery, statusFilter]);

  const hasActiveFilters = Boolean(searchQuery.trim()) || statusFilter !== "ALL";

  const columns = React.useMemo(
    () =>
      buildWebhookColumns(
        t,
        pingingWebhookId,
        (id) => testPingMutation.mutate(id),
        setSelectedWebhookForDeliveries,
        (id) => rollSecretMutation.mutate(id),
        setWebhookToDelete
      ),
    [t, pingingWebhookId, testPingMutation, rollSecretMutation]
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Webhook className="h-5 w-5" />}
        title={t("settings.developer.webhooks_title")}
        description={t("settings.developer.webhooks_subtitle")}
        compactView={compactView}
        badge={
          <Badge variant="outline" className="gap-1 text-[10px] font-mono">
            <ShieldCheck className="size-3 text-primary" />
            {t("settings.developer.webhooks_hmac_badge")}
          </Badge>
        }
        metaChips={[
          { label: t("settings.developer.status_active"), count: stats.active },
          { label: t("settings.developer.webhooks_kpi_total"), count: webhooks.length, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("settings.developer.webhooks_kpi_total")}
              icon={<Webhook className="size-3.5" />}
              value={isLoading ? "..." : webhooks.length}
              description={t("settings.developer.webhooks_kpi_total_sub")}
            />
            <RichKpiCard
              title={t("settings.developer.webhooks_kpi_active")}
              icon={<CheckCircle2 className="size-3.5" />}
              value={isLoading ? "..." : stats.active}
              description={t("settings.developer.webhooks_kpi_active_sub")}
            />
            <RichKpiCard
              title={t("settings.developer.webhooks_kpi_failing")}
              icon={<AlertTriangle className="size-3.5" />}
              value={isLoading ? "..." : stats.failing}
              description={t("settings.developer.webhooks_kpi_failing_sub")}
            />
            <RichKpiCard
              title={t("settings.developer.webhooks_kpi_healthy")}
              icon={<ShieldCheck className="size-3.5" />}
              value={isLoading ? "..." : stats.healthy}
              description={t("settings.developer.webhooks_kpi_healthy_sub")}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <div className="flex flex-col gap-2.5 w-full">
            <div className="flex items-center justify-between gap-2">
              <DeveloperNavTabs active="webhooks" />
            </div>
            <EnterpriseToolbar
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder={t("settings.developer.webhooks_search_placeholder")}
              clearSearchLabel={t("common.clear_search")}
              hasActiveFilters={hasActiveFilters}
              onResetFilters={() => {
                setSearchQuery("");
                setStatusFilter("ALL");
              }}
              resetLabel={t("common.reset")}
              compactView={compactView}
              onToggleCompactView={() => setCompactView((v) => !v)}
              compactViewLabel={
                compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
              }
              onRefresh={() => void refetch()}
              isRefreshing={isFetching}
              refreshLabel={t("common.refresh")}
              filters={
                <Select
                  value={statusFilter}
                  onValueChange={(v) => setStatusFilter(v as StatusFilter)}
                >
                  <SelectTrigger className="h-7 text-xs w-[145px] bg-card border-border/80">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-popover border-border text-foreground text-xs">
                    <SelectItem value="ALL">{t("settings.developer.filter_all_statuses")}</SelectItem>
                    <SelectItem value="ACTIVE">{t("settings.developer.status_active")}</SelectItem>
                    <SelectItem value="INACTIVE">{t("settings.developer.status_revoked")}</SelectItem>
                    <SelectItem value="FAILING">{t("settings.developer.webhooks_kpi_failing")}</SelectItem>
                  </SelectContent>
                </Select>
              }
              primaryAction={
                <Button
                  size="sm"
                  onClick={() => setCreateModalOpen(true)}
                  className="gap-1.5 h-7 px-2.5 text-xs font-medium shadow-xs cursor-pointer"
                >
                  <Plus className="size-3.5" />
                  <span>{t("settings.developer.create_webhook_btn")}</span>
                </Button>
              }
            />
          </div>
        }
      >
        <DataTable
          columns={columns}
          data={filteredWebhooks}
          isLoading={isLoading}
          density="compact"
          showPagination={filteredWebhooks.length > 10}
          pageSize={10}
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
          emptyState={{
            icon: <Webhook className="size-6 text-muted-foreground/60" />,
            title: t("settings.developer.empty_webhooks"),
            description: t("settings.developer.webhooks_subtitle"),
            action: (
              <Button
                size="sm"
                onClick={() => setCreateModalOpen(true)}
                className="gap-1.5 h-7 px-2.5 text-xs font-medium cursor-pointer"
              >
                <Plus className="size-3.5" />
                <span>{t("settings.developer.create_webhook_btn")}</span>
              </Button>
            ),
          }}
        />
      </EnterpriseCommandCenterShell>

      <CreateWebhookModal
        open={createModalOpen}
        onOpenChange={setCreateModalOpen}
        onSubmit={(payload) => createMutation.mutate(payload)}
        isPending={createMutation.isPending}
      />

      <WebhookDeliveriesModal
        webhook={selectedWebhookForDeliveries}
        onClose={() => setSelectedWebhookForDeliveries(null)}
      />

      <Dialog
        open={Boolean(webhookToDelete)}
        onOpenChange={(open) => {
          if (!open) setWebhookToDelete(null);
        }}
      >
        <DialogContent className="sm:max-w-md border-border bg-card">
          <DialogHeader>
            <DialogTitle>{t("settings.developer.webhooks_delete_title")}</DialogTitle>
            <DialogDescription>
              {webhookToDelete
                ? t("settings.developer.webhooks_delete_desc", {
                    name: webhookToDelete.name,
                    url: webhookToDelete.url,
                  })
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setWebhookToDelete(null)}
              className="h-7 px-2.5 text-xs cursor-pointer"
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (webhookToDelete) deleteMutation.mutate(webhookToDelete.id);
              }}
              className="h-7 px-2.5 text-xs cursor-pointer"
            >
              {deleteMutation.isPending
                ? t("common.processing")
                : t("settings.developer.webhooks_delete_confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
