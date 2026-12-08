import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  CheckCircle2,
  ExternalLink,
  Layers,
  Lock,
  Plug,
  ShieldCheck,
  Wrench,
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
  useViewMode,
} from "@k2net/ui";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "@k2net/i18n";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "../../lib/api-client";
import { getCurrentOrgSlug } from "../../lib/domain";
import { useTenantLicense } from "../../hooks/useTenantLicense";
import { useTenantSubscription } from "../../hooks/useTenantSubscription";
import { DeveloperNavTabs } from "../../components/developer/DeveloperNavTabs";
import {
  buildIntegrationsList,
  type IntegrationItem,
} from "../../components/developer/integrations-catalog";
import { IntegrationCardsGrid } from "../../components/developer/IntegrationCardsGrid";

type TranslateFn = ReturnType<typeof useTranslation>["t"];

function buildIntegrationColumns(
  t: TranslateFn,
  onAction: (item: IntegrationItem) => void
): ColumnDef<IntegrationItem>[] {
  return [
    {
      accessorKey: "title",
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title={t("settings.developer.integrations_col_connector")}
        />
      ),
      cell: ({ row }) => {
        const item = row.original;
        const Icon = item.icon;
        return (
          <div className="flex items-center gap-2.5 min-w-0 max-w-[320px]">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border/80 bg-muted/40 text-foreground">
              <Icon className="size-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-foreground truncate">
                {item.title}
              </div>
              <div className="text-[11px] text-muted-foreground truncate">
                {item.description}
              </div>
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: "category",
      header: ({ column }) => (
        <DataTableColumnHeader
          column={column}
          title={t("settings.developer.integrations_col_category")}
        />
      ),
      cell: ({ row }) => (
        <Badge
          variant="outline"
          className="text-[10px] font-mono h-5 border-border/80 bg-muted/30"
        >
          {row.original.category}
        </Badge>
      ),
    },
    {
      accessorKey: "protocol",
      header: t("settings.developer.integrations_col_protocol"),
      cell: ({ row }) => (
        <div className="font-mono text-[11px]">
          <div className="text-foreground">{row.original.protocol}</div>
          <div className="text-muted-foreground">Port {row.original.port}</div>
        </div>
      ),
    },
    {
      accessorKey: "statusLabel",
      header: t("settings.developer.integrations_col_status"),
      cell: ({ row }) => (
        <Badge
          variant="outline"
          className={
            row.original.statusGroup === "ACTIVE"
              ? "text-[10px] font-mono h-5 bg-primary/10 text-primary border-primary/20"
              : "text-[10px] font-mono h-5 border-border/80 bg-muted/30 text-muted-foreground"
          }
        >
          {row.original.statusLabel}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: () => <div className="text-right">{t("common.actions")}</div>,
      cell: ({ row }) => {
        const item = row.original;
        return (
          <div className="flex justify-end">
            <Button
              variant="outline"
              size="xs"
              onClick={() => onAction(item)}
              className="h-6 px-2 text-[11px] gap-1 cursor-pointer"
            >
              {item.route ? (
                <>
                  <span>{t("common.open")}</span>
                  <ExternalLink className="size-3" />
                </>
              ) : (
                <>
                  <ShieldCheck className="size-3" />
                  <span>{t("common.details")}</span>
                </>
              )}
            </Button>
          </div>
        );
      },
    },
  ];
}

export function IntegrationsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const orgSlug = getCurrentOrgSlug() || "system";

  const { license, contacts, invoices } = useTenantLicense();
  const { summary } = useTenantSubscription();

  const [selectedIntegration, setSelectedIntegration] =
    React.useState<IntegrationItem | null>(null);
  const [inspectOpen, setInspectOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState("ALL");
  const [statusFilter, setStatusFilter] = React.useState<
    "ALL" | "ACTIVE" | "READY" | "LOCKED"
  >("ALL");
  const [compactView, setCompactView] = React.useState(false);

  const [viewMode, setViewMode] = useViewMode({
    storageKey: "k2net:tenant:integrations:view",
    defaultMode: "card",
    allowedModes: ["card", "table"] as const,
  });

  const {
    data: apiKeys = [],
    isFetching: fetchingKeys,
    refetch: refetchKeys,
  } = useQuery<{ id: string }[]>({
    queryKey: ["tenant-developer-api-keys", orgSlug],
    queryFn: async () => {
      try {
        const res = await apiClient<{ id: string }[]>(
          `/api/v1/organizations/${orgSlug}/developer/api-keys`
        );
        return Array.isArray(res) ? res : [];
      } catch {
        return [];
      }
    },
    staleTime: 30 * 1000,
  });

  const {
    data: webhooks = [],
    isFetching: fetchingWebhooks,
    refetch: refetchWebhooks,
  } = useQuery<{ id: string }[]>({
    queryKey: ["tenant-developer-webhooks", orgSlug],
    queryFn: async () => {
      try {
        const res = await apiClient<{ id: string }[]>(
          `/api/v1/organizations/${orgSlug}/developer/webhooks`
        );
        return Array.isArray(res) ? res : [];
      } catch {
        return [];
      }
    },
    staleTime: 30 * 1000,
  });

  const integrations = React.useMemo(
    () =>
      buildIntegrationsList(t, {
        isApiAllowed: Boolean(
          license?.entitlements?.apiEnabled ?? summary?.hasApiAccess
        ),
        isSsoAllowed: Boolean(
          license?.entitlements?.ssoEnabled ?? summary?.hasSso
        ),
        whatsappActive: Boolean(contacts?.notifyWhatsappEnabled),
        emailActive: Boolean(contacts?.notifyEmailEnabled),
        apiKeysCount: apiKeys.length,
        webhooksCount: webhooks.length,
        invoicesCount: invoices.length,
        storageUsed: summary?.usedStorageGb ?? 0,
        storageMax:
          license?.entitlements?.maxStorageGb ?? summary?.maxStorageGb ?? 2,
      }),
    [license, summary, contacts, invoices, apiKeys, webhooks, t]
  );

  const categories = React.useMemo(
    () => Array.from(new Set(integrations.map((i) => i.category))).sort(),
    [integrations]
  );

  const filtered = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return integrations.filter((item) => {
      if (categoryFilter !== "ALL" && item.category !== categoryFilter) {
        return false;
      }
      if (statusFilter !== "ALL" && item.statusGroup !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.protocol.toLowerCase().includes(q)
      );
    });
  }, [integrations, searchQuery, categoryFilter, statusFilter]);

  const activeCount = integrations.filter(
    (i) => i.statusGroup === "ACTIVE"
  ).length;
  const readyCount = integrations.filter(
    (i) => i.statusGroup === "READY"
  ).length;
  const lockedCount = integrations.filter(
    (i) => i.statusGroup === "LOCKED"
  ).length;
  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    categoryFilter !== "ALL" ||
    statusFilter !== "ALL";

  const handleAction = React.useCallback(
    (item: IntegrationItem) => {
      if (item.route) {
        navigate({ to: item.route });
      } else {
        setSelectedIntegration(item);
        setInspectOpen(true);
      }
    },
    [navigate]
  );

  const columns = React.useMemo(
    () => buildIntegrationColumns(t, handleAction),
    [t, handleAction]
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Plug className="h-5 w-5" />}
        title={t("nav.integrations")}
        description={t("gateways.overview_subtitle")}
        compactView={compactView}
        metaChips={[
          {
            label: t("settings.developer.integrations_kpi_active"),
            count: activeCount,
          },
          {
            label: t("settings.developer.integrations_kpi_total"),
            count: integrations.length,
            variant: "muted",
          },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("settings.developer.integrations_kpi_total")}
              icon={<Layers className="size-3.5" />}
              value={integrations.length}
              description={t("settings.developer.integrations_kpi_total_sub")}
            />
            <RichKpiCard
              title={t("settings.developer.integrations_kpi_active")}
              icon={<CheckCircle2 className="size-3.5" />}
              value={activeCount}
              description={t("settings.developer.integrations_kpi_active_sub")}
            />
            <RichKpiCard
              title={t("settings.developer.integrations_kpi_ready")}
              icon={<Wrench className="size-3.5" />}
              value={readyCount}
              description={t("settings.developer.integrations_kpi_ready_sub")}
            />
            <RichKpiCard
              title={t("settings.developer.integrations_kpi_locked")}
              icon={<Lock className="size-3.5" />}
              value={lockedCount}
              description={t("settings.developer.integrations_kpi_locked_sub")}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <div className="flex flex-col gap-2.5 w-full">
            <div className="flex items-center justify-between gap-2">
              <DeveloperNavTabs active="integrations" />
            </div>
            <EnterpriseToolbar
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder={t(
                "settings.developer.integrations_search_placeholder"
              )}
              clearSearchLabel={t("common.clear_search")}
              hasActiveFilters={hasActiveFilters}
              onResetFilters={() => {
                setSearchQuery("");
                setCategoryFilter("ALL");
                setStatusFilter("ALL");
              }}
              resetLabel={t("common.reset")}
              compactView={compactView}
              onToggleCompactView={() => setCompactView((v) => !v)}
              compactViewLabel={
                compactView
                  ? t("common.show_kpi_strip")
                  : t("common.hide_kpi_strip")
              }
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              viewModes={["card", "table"] as const}
              onRefresh={() => {
                void refetchKeys();
                void refetchWebhooks();
              }}
              isRefreshing={fetchingKeys || fetchingWebhooks}
              refreshLabel={t("common.refresh")}
              filters={
                <>
                  <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                    <SelectTrigger className="h-7 text-xs w-[145px] bg-card border-border/80">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-popover border-border text-foreground text-xs">
                      <SelectItem value="ALL">
                        {t("settings.developer.integrations_all_categories")}
                      </SelectItem>
                      {categories.map((cat) => (
                        <SelectItem key={cat} value={cat}>
                          {cat}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={statusFilter}
                    onValueChange={(v) =>
                      setStatusFilter(
                        v as "ALL" | "ACTIVE" | "READY" | "LOCKED"
                      )
                    }
                  >
                    <SelectTrigger className="h-7 text-xs w-[145px] bg-card border-border/80">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-popover border-border text-foreground text-xs">
                      <SelectItem value="ALL">
                        {t("settings.developer.filter_all_statuses")}
                      </SelectItem>
                      <SelectItem value="ACTIVE">
                        {t("settings.developer.integrations_kpi_active")}
                      </SelectItem>
                      <SelectItem value="READY">
                        {t("settings.developer.integrations_kpi_ready")}
                      </SelectItem>
                      <SelectItem value="LOCKED">
                        {t("settings.developer.integrations_kpi_locked")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </>
              }
            />
          </div>
        }
      >
        {viewMode === "table" ? (
          <DataTable
            columns={columns}
            data={filtered}
            density="compact"
            showPagination={false}
            containerClassName="border-0 rounded-none shadow-none bg-transparent"
            emptyState={{
              icon: <Plug className="size-6 text-muted-foreground/60" />,
              title: t("settings.developer.integrations_empty"),
            }}
          />
        ) : (
          <IntegrationCardsGrid items={filtered} onAction={handleAction} />
        )}
      </EnterpriseCommandCenterShell>

      <Dialog open={inspectOpen} onOpenChange={setInspectOpen}>
        <DialogContent className="sm:max-w-md border-border bg-card">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-foreground flex items-center gap-2">
              <CheckCircle2 className="size-4 text-foreground" />
              {selectedIntegration?.title}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {selectedIntegration?.description}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div className="p-3 rounded-lg bg-muted/30 border border-border/70 space-y-2">
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground font-medium">
                  {t("settings.developer.integrations_inspect_service")}:
                </span>
                <span className="font-mono font-semibold text-foreground text-right">
                  {selectedIntegration?.internalService}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground font-medium">
                  {t("settings.developer.integrations_inspect_port")}:
                </span>
                <span className="font-mono text-foreground">
                  {selectedIntegration?.port}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground font-medium">
                  {t("settings.developer.integrations_inspect_protocol")}:
                </span>
                <span className="font-mono text-foreground">
                  {selectedIntegration?.protocol}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground font-medium">
                  {t("settings.developer.integrations_inspect_scoping")}:
                </span>
                <span className="font-mono text-foreground text-right">
                  {t("settings.developer.integrations_inspect_scoping_val")}
                </span>
              </div>
            </div>
          </div>
          <DialogFooter className="pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setInspectOpen(false)}
              className="h-7 px-2.5 text-xs font-medium border-border/80 cursor-pointer"
            >
              {t("common.close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
