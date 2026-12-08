import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Key,
  Network,
  Plus,
  RotateCw,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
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
  RichKpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@k2net/ui";
import { apiClient } from "../../lib/api-client";
import { extractTenantSlug } from "../../lib/keycloak-config";
import {
  CreateApiKeyModal,
  type CreateApiKeyFormValues,
} from "../../components/developer/CreateApiKeyModal";
import { ShowApiKeySecretModal } from "../../components/developer/ShowApiKeySecretModal";
import { RevokeApiKeyDialog } from "../../components/developer/RevokeApiKeyDialog";
import { DeveloperNavTabs } from "../../components/developer/DeveloperNavTabs";

export interface ApiKeyItem {
  id: string;
  name: string;
  tokenType?: "SERVICE_ACCOUNT" | "PAT";
  keyPrefix: string;
  tokenLast4?: string;
  maskedKey: string;
  plainTextKey?: string;
  scopes: string[];
  allowedCidrs?: string | null;
  isActive: boolean;
  lastUsedAt?: string | null;
  lastUsedIp?: string | null;
  expiresAt?: string | null;
  revokedAt?: string | null;
  createdAt: string;
  expiringSoon?: boolean;
  daysUntilExpiry?: number | null;
}

function isKeyExpired(item: ApiKeyItem): boolean {
  return Boolean(item.expiresAt && new Date(item.expiresAt).getTime() <= Date.now());
}

type TranslateFn = ReturnType<typeof useTranslation>["t"];

function buildApiKeyColumns(
  t: TranslateFn,
  rotatePending: boolean,
  revokePending: boolean,
  onRotate: (item: ApiKeyItem) => void,
  onRevoke: (item: ApiKeyItem) => void,
): ColumnDef<ApiKeyItem, unknown>[] {
  return [
    {
      accessorKey: "name",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("settings.developer.col_key")} />
      ),
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 font-medium text-foreground">
            <Key className="size-3.5 text-muted-foreground" />
            <span>{row.original.name}</span>
          </div>
          <div className="font-mono text-[11px] text-muted-foreground">
            {row.original.maskedKey}
          </div>
        </div>
      ),
    },
    {
      id: "scopes",
      header: t("settings.developer.col_scopes"),
      cell: ({ row }) => {
        const item = row.original;
        const visibleScopes = (item.scopes || []).slice(0, 3);
        const remaining = Math.max(0, (item.scopes || []).length - 3);
        return (
          <div className="space-y-1">
            <div className="flex flex-wrap gap-1">
              {visibleScopes.map((scope) => (
                <Badge key={scope} variant="secondary" className="font-mono text-[10px] font-normal">
                  {scope}
                </Badge>
              ))}
              {remaining > 0 && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge
                      variant="outline"
                      className="cursor-help text-[10px]"
                      aria-label={(item.scopes || []).slice(3).join(", ")}
                    >
                      +{remaining}
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs space-y-1 p-2">
                    <div className="flex flex-wrap gap-1">
                      {(item.scopes || []).slice(3).map((extraScope) => (
                        <span
                          key={extraScope}
                          className="rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-foreground"
                        >
                          {extraScope}
                        </span>
                      ))}
                    </div>
                  </TooltipContent>
                </Tooltip>
              )}
            </div>
            <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <Network className="size-3 shrink-0" />
              <span className="truncate font-mono">
                {item.allowedCidrs?.trim()
                  ? item.allowedCidrs
                  : t("settings.developer.no_cidr_restriction")}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: "isActive",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("settings.developer.col_status")} />
      ),
      cell: ({ row }) => {
        const item = row.original;
        const expired = isKeyExpired(item);
        if (!item.isActive || expired) {
          return (
            <Badge variant="outline" className="border-destructive/40 bg-destructive/10 text-destructive text-[10px]">
              {!item.isActive
                ? t("settings.developer.status_revoked")
                : t("settings.developer.status_expired")}
            </Badge>
          );
        }
        return (
          <div className="flex flex-wrap items-center gap-1">
            <Badge variant="outline" className="border-primary/30 bg-primary/10 text-primary text-[10px]">
              {t("settings.developer.status_active")}
            </Badge>
            {item.expiringSoon && (
              <Badge variant="secondary" className="text-[10px]">
                {t("settings.developer.expiring_soon_badge")}
              </Badge>
            )}
          </div>
        );
      },
    },
    {
      accessorKey: "lastUsedAt",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("settings.developer.col_last_used")} />
      ),
      cell: ({ row }) => {
        const item = row.original;
        if (!item.lastUsedAt) {
          return <span className="text-[11px] text-muted-foreground">{t("settings.developer.never_used")}</span>;
        }
        return (
          <div className="space-y-0.5 text-[11px]">
            <div className="text-foreground">{new Date(item.lastUsedAt).toLocaleString()}</div>
            {item.lastUsedIp && <div className="font-mono text-muted-foreground">{item.lastUsedIp}</div>}
          </div>
        );
      },
    },
    {
      accessorKey: "expiresAt",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("settings.developer.col_expires")} />
      ),
      cell: ({ row }) => {
        const item = row.original;
        if (!item.expiresAt) return <span className="text-muted-foreground">-</span>;
        return (
          <div className="space-y-0.5 text-[11px]">
            <div className="flex items-center gap-1 text-foreground">
              <Clock className="size-3 text-muted-foreground" />
              <span>{new Date(item.expiresAt).toLocaleDateString()}</span>
            </div>
            {typeof item.daysUntilExpiry === "number" && item.isActive && (
              <div className="text-muted-foreground">
                {t("settings.developer.days_left", { days: Math.max(0, item.daysUntilExpiry) })}
              </div>
            )}
          </div>
        );
      },
    },
    {
      id: "actions",
      header: t("settings.developer.col_actions"),
      cell: ({ row }) => {
        const item = row.original;
        const active = item.isActive && !isKeyExpired(item);
        return (
          <div className="flex items-center justify-end gap-1.5">
            <Button type="button" variant="outline" size="xs" disabled={!item.isActive || rotatePending} onClick={() => onRotate(item)}>
              <RotateCw className="mr-1 size-3" />
              {t("settings.developer.rotate_btn")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="border-destructive/40 text-destructive hover:bg-destructive/10"
              disabled={!active || revokePending}
              onClick={() => onRevoke(item)}
            >
              <Ban className="mr-1 size-3" />
              {t("settings.developer.revoke_btn")}
            </Button>
          </div>
        );
      },
    },
  ];
}

export const ApiKeysPage: React.FC = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const rawSlug = extractTenantSlug();
  const orgSlug = rawSlug && rawSlug !== "__invalid_reserved__" ? rawSlug : "";

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "EXPIRING" | "INACTIVE">("ALL");
  const [typeFilter, setTypeFilter] = useState<"ALL" | "SERVICE_ACCOUNT" | "PAT">("ALL");
  const [compactView, setCompactView] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createdSecretKey, setCreatedSecretKey] = useState<ApiKeyItem | null>(null);
  const [keyToRotate, setKeyToRotate] = useState<ApiKeyItem | null>(null);
  const [keyToRevoke, setKeyToRevoke] = useState<ApiKeyItem | null>(null);

  const queryKey = ["tenant-developer-api-keys", orgSlug];
  const { data: keys = [], isLoading, isFetching, refetch } = useQuery<ApiKeyItem[]>({
    queryKey,
    enabled: Boolean(orgSlug),
    queryFn: () => apiClient<ApiKeyItem[]>(`/api/v1/organizations/${orgSlug}/developer/api-keys`),
  });

  const createMutation = useMutation({
    mutationFn: (payload: CreateApiKeyFormValues) =>
      apiClient<ApiKeyItem>(`/api/v1/organizations/${orgSlug}/developer/api-keys`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (created) => {
      setIsCreateOpen(false);
      if (created.plainTextKey) setCreatedSecretKey(created);
      toast.success(t("settings.developer.created_success"));
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const rotateMutation = useMutation({
    mutationFn: (keyId: string) =>
      apiClient<ApiKeyItem>(`/api/v1/organizations/${orgSlug}/developer/api-keys/${keyId}/rotate`, {
        method: "POST",
      }),
    onSuccess: (rotated) => {
      setKeyToRotate(null);
      if (rotated.plainTextKey) setCreatedSecretKey(rotated);
      toast.success(t("settings.developer.rotated_success"));
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const revokeMutation = useMutation({
    mutationFn: (keyId: string) =>
      apiClient<void>(`/api/v1/organizations/${orgSlug}/developer/api-keys/${keyId}/revoke`, {
        method: "POST",
      }),
    onSuccess: () => {
      setKeyToRevoke(null);
      toast.success(t("settings.developer.revoked_success"));
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const stats = useMemo(() => {
    let active = 0;
    let expiring = 0;
    let inactive = 0;
    for (const item of keys) {
      const expired = isKeyExpired(item);
      if (!item.isActive || expired) inactive += 1;
      else {
        active += 1;
        if (item.expiringSoon) expiring += 1;
      }
    }
    return { active, expiring, inactive };
  }, [keys]);

  const filteredKeys = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return keys.filter((item) => {
      const expired = isKeyExpired(item);
      const isActiveKey = item.isActive && !expired;
      if (statusFilter === "ACTIVE" && !isActiveKey) return false;
      if (statusFilter === "EXPIRING" && !(isActiveKey && item.expiringSoon)) return false;
      if (statusFilter === "INACTIVE" && isActiveKey) return false;
      if (typeFilter !== "ALL" && (item.tokenType || "SERVICE_ACCOUNT") !== typeFilter) return false;
      if (!q) return true;
      const scopeMatch = (item.scopes || []).some((s) => (s || "").toLowerCase().includes(q));
      return (
        (item.name || "").toLowerCase().includes(q) ||
        (item.keyPrefix || "").toLowerCase().includes(q) ||
        (item.maskedKey || "").toLowerCase().includes(q) ||
        scopeMatch
      );
    });
  }, [keys, searchQuery, statusFilter, typeFilter]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) || statusFilter !== "ALL" || typeFilter !== "ALL";

  const columns = useMemo(
    () =>
      buildApiKeyColumns(
        t,
        rotateMutation.isPending,
        revokeMutation.isPending,
        setKeyToRotate,
        setKeyToRevoke,
      ),
    [revokeMutation.isPending, rotateMutation.isPending, t],
  );

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Key className="h-5 w-5" />}
        title={t("settings.developer.api_keys_title")}
        description={t("settings.developer.api_keys_subtitle")}
        compactView={compactView}
        badge={
          <Badge variant="outline" className="gap-1 text-[10px] font-mono">
            <ShieldCheck className="size-3 text-primary" />
            {t("settings.developer.gateway_enforced_badge")}
          </Badge>
        }
        metaChips={[
          { label: t("settings.developer.kpi_active_keys"), count: stats.active },
          { label: t("settings.developer.kpi_total_keys"), count: keys.length, variant: "muted" },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("settings.developer.kpi_total_keys")}
              icon={<Key className="size-3.5" />}
              value={isLoading ? "..." : keys.length}
              description={t("settings.developer.kpi_total_keys_sub")}
            />
            <RichKpiCard
              title={t("settings.developer.kpi_active_keys")}
              icon={<CheckCircle2 className="size-3.5" />}
              value={isLoading ? "..." : stats.active}
              description={t("settings.developer.kpi_active_keys_sub")}
            />
            <RichKpiCard
              title={t("settings.developer.kpi_expiring_keys")}
              icon={<AlertTriangle className="size-3.5" />}
              value={isLoading ? "..." : stats.expiring}
              description={t("settings.developer.kpi_expiring_keys_sub")}
            />
            <RichKpiCard
              title={t("settings.developer.kpi_inactive_keys")}
              icon={<Ban className="size-3.5" />}
              value={isLoading ? "..." : stats.inactive}
              description={t("settings.developer.kpi_inactive_keys_sub")}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <div className="flex flex-col gap-2.5 w-full">
            <div className="flex items-center justify-between gap-2">
              <DeveloperNavTabs active="api-keys" />
            </div>
            <EnterpriseToolbar
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder={t("settings.developer.search_placeholder")}
              clearSearchLabel={t("common.clear_search")}
              hasActiveFilters={hasActiveFilters}
              onResetFilters={() => {
                setSearchQuery("");
                setStatusFilter("ALL");
                setTypeFilter("ALL");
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
                <>
                  <Select
                    value={statusFilter}
                    onValueChange={(v) =>
                      setStatusFilter(v as "ALL" | "ACTIVE" | "EXPIRING" | "INACTIVE")
                    }
                  >
                    <SelectTrigger className="h-7 text-xs w-[140px] bg-card border-border/80">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-popover border-border text-foreground text-xs">
                      <SelectItem value="ALL">{t("settings.developer.filter_all_statuses")}</SelectItem>
                      <SelectItem value="ACTIVE">{t("settings.developer.status_active")}</SelectItem>
                      <SelectItem value="EXPIRING">{t("settings.developer.kpi_expiring_keys")}</SelectItem>
                      <SelectItem value="INACTIVE">{t("settings.developer.kpi_inactive_keys")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select
                    value={typeFilter}
                    onValueChange={(v) =>
                      setTypeFilter(v as "ALL" | "SERVICE_ACCOUNT" | "PAT")
                    }
                  >
                    <SelectTrigger className="h-7 text-xs w-[145px] bg-card border-border/80">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-popover border-border text-foreground text-xs">
                      <SelectItem value="ALL">{t("settings.developer.filter_all_types")}</SelectItem>
                      <SelectItem value="SERVICE_ACCOUNT">
                        {t("settings.developer.type_service_account")}
                      </SelectItem>
                      <SelectItem value="PAT">{t("settings.developer.type_pat")}</SelectItem>
                    </SelectContent>
                  </Select>
                </>
              }
              primaryAction={
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setIsCreateOpen(true)}
                  className="h-7 px-2.5 text-xs font-medium gap-1.5 shadow-xs cursor-pointer"
                >
                  <Plus className="size-3.5" />
                  <span>{t("settings.developer.create_key_btn")}</span>
                </Button>
              }
            />
          </div>
        }
      >
        <DataTable
          columns={columns}
          data={filteredKeys}
          isLoading={isLoading}
          density="compact"
          showPagination
          pageSize={10}
          containerClassName="border-0 rounded-none shadow-none bg-transparent"
          emptyState={{
            icon: <Key className="size-5 text-muted-foreground" />,
            title: t("settings.developer.empty_keys"),
            description: t("settings.developer.empty_desc"),
          }}
        />
      </EnterpriseCommandCenterShell>

      <CreateApiKeyModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSubmit={(payload) => createMutation.mutate(payload)}
        isSubmitting={createMutation.isPending}
      />

      <ShowApiKeySecretModal apiKey={createdSecretKey} onClose={() => setCreatedSecretKey(null)} />

      <RevokeApiKeyDialog
        apiKey={keyToRevoke}
        onClose={() => setKeyToRevoke(null)}
        onConfirm={(keyId) => revokeMutation.mutate(keyId)}
        isPending={revokeMutation.isPending}
      />

      <Dialog open={Boolean(keyToRotate)} onOpenChange={(open) => { if (!open) setKeyToRotate(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("settings.developer.rotate_confirm_title")}</DialogTitle>
            <DialogDescription>{t("settings.developer.rotate_confirm_desc")}</DialogDescription>
          </DialogHeader>
          {keyToRotate && (
            <div className="rounded-md border border-border bg-muted/30 p-3 text-xs">
              <div className="font-medium text-foreground">{keyToRotate.name}</div>
              <div className="mt-0.5 font-mono text-muted-foreground">{keyToRotate.maskedKey}</div>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setKeyToRotate(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={rotateMutation.isPending}
              onClick={() => {
                if (keyToRotate) rotateMutation.mutate(keyToRotate.id);
              }}
            >
              {rotateMutation.isPending ? t("common.processing") : t("settings.developer.rotate_confirm_submit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
