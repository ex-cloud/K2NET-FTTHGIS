import * as React from "react";
import {
  ActionTooltip,
  Badge,
  Button,
  Card,
  DataTable,
  DataTableColumnHeader,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  type ColumnDef,
} from "@k2net/ui";
import {
  AlertTriangle,
  Ban,
  Clock,
  KeyRound,
  Loader2,
  Network,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  User,
} from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { usePermissions } from "@/hooks/use-permissions";
import { cn } from "@/lib/utils";
import type { TenantApiKeyInventoryItem } from "./useOrgTenantApiKeys";

interface TenantApiKeysInventoryCardProps {
  items: TenantApiKeyInventoryItem[];
  isLoading: boolean;
  onRefresh: () => void;
  onEmergencyRevoke: (tokenId: string, reason: string) => Promise<void>;
}

function isTokenExpired(item: TenantApiKeyInventoryItem): boolean {
  return Boolean(item.expiresAt && new Date(item.expiresAt).getTime() < Date.now());
}

interface EmergencyRevokeModalProps {
  target: TenantApiKeyInventoryItem | null;
  reason: string;
  isRevoking: boolean;
  onReasonChange: (val: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}

function EmergencyRevokeTokenDialog({
  target,
  reason,
  isRevoking,
  onReasonChange,
  onClose,
  onConfirm,
}: EmergencyRevokeModalProps) {
  const { t } = useTranslation();
  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && !isRevoking && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="size-4 text-destructive" />
            <span>{t("security.tenant_api_inventory.modal_title")}</span>
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            {t("security.tenant_api_inventory.modal_desc")}
          </DialogDescription>
        </DialogHeader>

        {target && (
          <div className="space-y-3 py-1">
            <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-1">
              <div className="text-[11px] font-medium text-muted-foreground">
                {t("security.tenant_api_inventory.modal_token_label")}
              </div>
              <div className="text-xs font-semibold text-foreground">{target.name}</div>
              <div className="font-mono text-[11px] text-muted-foreground">
                {target.maskedKey || `${target.keyPrefix}_••••••••${target.tokenLast4 || ""}`}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">
                {t("security.tenant_api_inventory.modal_reason_label")}
              </label>
              <Textarea
                value={reason}
                onChange={(e) => onReasonChange(e.target.value)}
                maxLength={250}
                rows={3}
                placeholder={t("security.tenant_api_inventory.modal_reason_placeholder")}
                className="text-xs"
              />
              <p className="text-[11px] text-muted-foreground">
                {t("security.tenant_api_inventory.modal_reason_hint")}
              </p>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" size="sm" disabled={isRevoking} onClick={onClose}>
            {t("security.tenant_api_inventory.modal_cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={isRevoking || reason.trim().length < 5}
            onClick={onConfirm}
            className="gap-1.5"
          >
            {isRevoking ? <Loader2 className="size-3.5 animate-spin" /> : <Ban className="size-3.5" />}
            <span>
              {isRevoking
                ? t("security.tenant_api_inventory.modal_revoking")
                : t("security.tenant_api_inventory.modal_confirm")}
            </span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TenantApiKeysInventoryCard({
  items,
  isLoading,
  onRefresh,
  onEmergencyRevoke,
}: TenantApiKeysInventoryCardProps) {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const canEmergencyRevoke =
    canAccess("system.security.manage") || canAccess("system.organizations.webhooks.manage");

  const [typeFilter, setTypeFilter] = React.useState<"ALL" | "SERVICE_ACCOUNT" | "PAT">("ALL");
  const [statusFilter, setStatusFilter] = React.useState<"ACTIVE" | "ALL">("ALL");
  const [revokeTarget, setRevokeTarget] = React.useState<TenantApiKeyInventoryItem | null>(null);
  const [reason, setReason] = React.useState("");
  const [isRevoking, setIsRevoking] = React.useState(false);

  const activeCount = React.useMemo(
    () => items.filter((k) => k.isActive && !k.revokedAt && !isTokenExpired(k)).length,
    [items]
  );

  const filteredItems = React.useMemo(() => {
    return items.filter((item) => {
      const normalizedType = item.tokenType === "PAT" ? "PAT" : "SERVICE_ACCOUNT";
      if (typeFilter !== "ALL" && normalizedType !== typeFilter) {
        return false;
      }
      if (statusFilter === "ACTIVE") {
        return item.isActive && !item.revokedAt && !isTokenExpired(item);
      }
      return true;
    });
  }, [items, typeFilter, statusFilter]);

  const handleConfirmRevoke = async () => {
    if (!revokeTarget || reason.trim().length < 5) return;
    try {
      setIsRevoking(true);
      await onEmergencyRevoke(revokeTarget.id, reason.trim());
      setRevokeTarget(null);
      setReason("");
    } catch {
      // Error toast already handled in hook
    } finally {
      setIsRevoking(false);
    }
  };

  const columns = React.useMemo<ColumnDef<TenantApiKeyInventoryItem>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("security.tenant_api_inventory.col_key")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          const isPat = item.tokenType === "PAT";
          return (
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <KeyRound className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate max-w-[180px]">{item.name}</span>
              </div>
              <div className="font-mono text-[11px] text-muted-foreground">
                {item.maskedKey || `${item.keyPrefix}_••••••••${item.tokenLast4 || ""}`}
              </div>
              <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <User className="size-3 shrink-0" />
                <span className="truncate max-w-[200px]">
                  {isPat
                    ? item.ownerEmail || item.ownerUserId || "—"
                    : t("security.tenant_api_inventory.org_owned_label")}
                </span>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "tokenType",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("security.tenant_api_inventory.col_type")} />
        ),
        cell: ({ row }) => {
          const isPat = row.original.tokenType === "PAT";
          return (
            <Badge
              variant="outline"
              className={cn(
                "font-mono text-[10px]",
                isPat
                  ? "border-primary/30 bg-primary/10 text-primary"
                  : "border-border bg-muted/40 text-foreground"
              )}
            >
              {isPat
                ? t("security.tenant_api_inventory.badge_pat")
                : t("security.tenant_api_inventory.badge_service_account")}
            </Badge>
          );
        },
      },
      {
        id: "scopes",
        header: t("security.tenant_api_inventory.col_scopes"),
        cell: ({ row }) => {
          const item = row.original;
          const scopes = item.scopes || [];
          const extraScopes = scopes.slice(3);
          return (
            <div className="space-y-1">
              <div className="flex flex-wrap gap-1">
                {scopes.slice(0, 3).map((scope) => (
                  <Badge key={scope} variant="secondary" className="font-mono text-[10px]">
                    {scope}
                  </Badge>
                ))}
                {extraScopes.length > 0 && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Badge
                        variant="outline"
                        className="cursor-help text-[10px]"
                        aria-label={extraScopes.join(", ")}
                      >
                        +{extraScopes.length}
                      </Badge>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-xs space-y-1 p-2">
                      <div className="flex flex-wrap gap-1">
                        {extraScopes.map((extraScope) => (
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
                <span className="truncate max-w-[200px] font-mono">
                  {item.allowedCidrs?.trim()
                    ? item.allowedCidrs
                    : t("security.tenant_api_inventory.follows_tenant_ip")}
                </span>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "isActive",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("security.tenant_api_inventory.col_status")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          const expired = isTokenExpired(item);
          if (!item.isActive || item.revokedAt || expired) {
            return (
              <div className="space-y-0.5">
                <Badge
                  variant="outline"
                  className="border-destructive/40 bg-destructive/10 text-destructive text-[10px]"
                >
                  {expired && item.isActive && !item.revokedAt
                    ? t("security.tenant_api_inventory.status_expired")
                    : t("security.tenant_api_inventory.status_revoked")}
                </Badge>
                {item.revokeReason && (
                  <div className="max-w-[180px] truncate text-[10px] text-muted-foreground" title={item.revokeReason}>
                    {item.revokeReason}
                  </div>
                )}
              </div>
            );
          }
          return (
            <div className="flex flex-wrap items-center gap-1">
              <Badge variant="outline" className="border-primary/30 bg-primary/10 text-primary text-[10px]">
                {t("security.tenant_api_inventory.status_active")}
              </Badge>
              {item.expiringSoon && (
                <Badge variant="secondary" className="text-[10px]">
                  {t("security.tenant_api_inventory.expiring_soon")}
                </Badge>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "lastUsedAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("security.tenant_api_inventory.col_last_used")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          if (!item.lastUsedAt) {
            return (
              <span className="text-[11px] text-muted-foreground">
                {t("security.tenant_api_inventory.never_used")}
              </span>
            );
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
          <DataTableColumnHeader column={column} title={t("security.tenant_api_inventory.col_expires")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          if (!item.expiresAt) return <span className="text-muted-foreground">-</span>;
          const active = item.isActive && !item.revokedAt && !isTokenExpired(item);
          return (
            <div className="space-y-0.5 text-[11px]">
              <div className="flex items-center gap-1 text-foreground">
                <Clock className="size-3 text-muted-foreground" />
                <span>{new Date(item.expiresAt).toLocaleDateString()}</span>
              </div>
              {typeof item.daysUntilExpiry === "number" && active && (
                <div className="text-muted-foreground">
                  {t("security.tenant_api_inventory.days_left", { days: Math.max(0, item.daysUntilExpiry) })}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: "actions",
        header: t("security.tenant_api_inventory.col_actions"),
        cell: ({ row }) => {
          const item = row.original;
          const active = item.isActive && !item.revokedAt && !isTokenExpired(item);
          if (!active) {
            return <span className="text-[11px] text-muted-foreground">—</span>;
          }
          if (!canEmergencyRevoke) {
            return (
              <ActionTooltip label={t("security.tenant_api_inventory.readonly_tooltip")}>
                <span className="inline-block">
                  <Button type="button" variant="outline" size="xs" disabled>
                    <ShieldAlert className="size-3" />
                    <span>{t("security.tenant_api_inventory.emergency_revoke_btn")}</span>
                  </Button>
                </span>
              </ActionTooltip>
            );
          }
          return (
            <div className="flex items-center justify-end">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  setRevokeTarget(item);
                  setReason("");
                }}
                className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive cursor-pointer"
              >
                <Ban className="size-3" />
                <span>{t("security.tenant_api_inventory.emergency_revoke_btn")}</span>
              </Button>
            </div>
          );
        },
      },
    ],
    [canEmergencyRevoke, t]
  );

  return (
    <Card className="p-5 space-y-4 bg-card border-border shadow-xs">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="h-9 w-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shrink-0 shadow-xs">
            <KeyRound className="h-4.5 w-4.5" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-xs font-bold text-foreground">
                {t("security.tenant_api_inventory.title")}
              </h3>
              <Badge variant="outline" className="border-primary/30 bg-primary/10 text-primary text-[9px] font-mono">
                {t("security.tenant_api_inventory.badge_active_count", { count: activeCount })}
              </Badge>
              <Badge variant="outline" className="border-border text-muted-foreground text-[9px] font-mono gap-1">
                <ShieldCheck className="h-2.5 w-2.5 text-primary" />
                {t("security.tenant_api_inventory.badge_read_only")}
              </Badge>
              <Badge variant="outline" className="border-destructive/30 bg-destructive/5 text-destructive text-[9px] font-mono">
                {t("security.tenant_api_inventory.badge_kill_switch")}
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {t("security.tenant_api_inventory.desc")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center p-0.5 rounded-lg bg-background border border-border text-[11px]">
            {(["ALL", "SERVICE_ACCOUNT", "PAT"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setTypeFilter(mode)}
                className={cn(
                  "px-2 py-1 rounded-md transition-colors cursor-pointer",
                  typeFilter === mode
                    ? "bg-card text-foreground font-semibold shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {mode === "ALL"
                  ? t("security.tenant_api_inventory.filter_type_all")
                  : mode === "SERVICE_ACCOUNT"
                    ? t("security.tenant_api_inventory.filter_type_service")
                    : t("security.tenant_api_inventory.filter_type_pat")}
              </button>
            ))}
          </div>

          <div className="flex items-center p-0.5 rounded-lg bg-background border border-border text-[11px]">
            {(["ACTIVE", "ALL"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setStatusFilter(mode)}
                className={cn(
                  "px-2 py-1 rounded-md transition-colors cursor-pointer",
                  statusFilter === mode
                    ? "bg-card text-foreground font-semibold shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {mode === "ACTIVE"
                  ? t("security.tenant_api_inventory.filter_status_active")
                  : t("security.tenant_api_inventory.filter_status_all")}
              </button>
            ))}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLoading}
            onClick={onRefresh}
            className="gap-1.5 cursor-pointer"
          >
            <RefreshCw className={cn("size-3.5", isLoading && "animate-spin")} />
            <span>{t("security.tenant_api_inventory.refresh_btn")}</span>
          </Button>
        </div>
      </div>

      {/* Explicit Control Plane vs Tenant Plane Custody Boundary Banner */}
      <div className="flex items-start gap-2.5 rounded-lg border border-border/80 bg-muted/40 px-3 py-2.5">
        <ShieldCheck className="size-4 text-primary shrink-0 mt-0.5" />
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {t("security.tenant_api_inventory.boundary_banner")}
        </p>
      </div>

      <DataTable
        columns={columns}
        data={filteredItems}
        isLoading={isLoading}
        density="compact"
        pageSize={8}
        emptyState={{
          icon: <KeyRound className="mx-auto mb-2 size-6 text-muted-foreground/60" />,
          title: t("security.tenant_api_inventory.empty_title"),
          description: t("security.tenant_api_inventory.empty_desc"),
        }}
      />

      {/* Sudo-Protected Emergency Revoke Modal */}
      <EmergencyRevokeTokenDialog
        target={revokeTarget}
        reason={reason}
        isRevoking={isRevoking}
        onReasonChange={setReason}
        onClose={() => {
          setRevokeTarget(null);
          setReason("");
        }}
        onConfirm={handleConfirmRevoke}
      />
    </Card>
  );
}
