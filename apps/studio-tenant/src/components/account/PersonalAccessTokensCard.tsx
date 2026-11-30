import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Ban, Clock, KeyRound, Network, Plus, RefreshCw, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataTable,
  DataTableColumnHeader,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@k2net/ui";
import { apiClient } from "../../lib/api-client";
import {
  ConfirmPatActionModal,
  CreatePatModal,
  RevealPatModal,
  type AllowedPatScope,
  type CreatePatPayload,
} from "./PersonalTokenModals";

export interface PersonalTokenItem {
  id: string;
  name: string;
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
  createdAt: string;
  expiringSoon?: boolean;
  daysUntilExpiry?: number | null;
}

function isTokenExpired(item: PersonalTokenItem): boolean {
  return Boolean(item.expiresAt && new Date(item.expiresAt).getTime() <= Date.now());
}

type TranslateFn = ReturnType<typeof useTranslation>["t"];

function buildPatColumns(
  t: TranslateFn,
  rotatePending: boolean,
  revokePending: boolean,
  onRotate: (item: PersonalTokenItem) => void,
  onRevoke: (item: PersonalTokenItem) => void,
): ColumnDef<PersonalTokenItem, unknown>[] {
  return [
    {
      accessorKey: "name",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t("settings.developer.col_key")} />
      ),
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 font-medium text-foreground">
            <KeyRound className="size-3.5 text-muted-foreground" />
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
        return (
          <div className="space-y-1">
            <div className="flex flex-wrap gap-1">
              {(item.scopes || []).slice(0, 3).map((scope) => (
                <Badge key={scope} variant="secondary" className="font-mono text-[10px] font-normal">
                  {scope}
                </Badge>
              ))}
              {(item.scopes || []).length > 3 && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge
                      variant="outline"
                      className="cursor-help text-[10px]"
                      aria-label={(item.scopes || []).slice(3).join(", ")}
                    >
                      +{item.scopes.length - 3}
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
        const expired = isTokenExpired(item);
        if (!item.isActive || expired) {
          return (
            <Badge variant="outline" className="border-destructive/40 bg-destructive/10 text-destructive text-[10px]">
              {expired && item.isActive
                ? t("settings.developer.status_expired")
                : t("settings.developer.status_revoked")}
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
        const active = item.isActive && !isTokenExpired(item);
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

export const PersonalAccessTokensCard: React.FC = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [tokenToRotate, setTokenToRotate] = useState<PersonalTokenItem | null>(null);
  const [tokenToRevoke, setTokenToRevoke] = useState<PersonalTokenItem | null>(null);

  const tokensQueryKey = ["me-personal-access-tokens"];
  const { data: tokens = [], isLoading, isFetching, refetch } = useQuery<PersonalTokenItem[]>({
    queryKey: tokensQueryKey,
    queryFn: () => apiClient<PersonalTokenItem[]>("/api/v1/me/tokens"),
  });
  const { data: allowedScopes = [] } = useQuery<AllowedPatScope[]>({
    queryKey: ["me-personal-access-token-scopes"],
    queryFn: () => apiClient<AllowedPatScope[]>("/api/v1/me/tokens/scopes"),
  });

  const createMutation = useMutation({
    mutationFn: (payload: CreatePatPayload) =>
      apiClient<PersonalTokenItem>("/api/v1/me/tokens", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: (created) => {
      setIsCreateOpen(false);
      if (created.plainTextKey) setRevealedToken(created.plainTextKey);
      toast.success(t("settings.pat.created_success"));
      void queryClient.invalidateQueries({ queryKey: tokensQueryKey });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const rotateMutation = useMutation({
    mutationFn: (tokenId: string) =>
      apiClient<PersonalTokenItem>(`/api/v1/me/tokens/${tokenId}/rotate`, { method: "POST" }),
    onSuccess: (rotated) => {
      setTokenToRotate(null);
      if (rotated.plainTextKey) setRevealedToken(rotated.plainTextKey);
      toast.success(t("settings.pat.rotated_success"));
      void queryClient.invalidateQueries({ queryKey: tokensQueryKey });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const revokeMutation = useMutation({
    mutationFn: (tokenId: string) =>
      apiClient<void>(`/api/v1/me/tokens/${tokenId}/revoke`, { method: "POST" }),
    onSuccess: () => {
      setTokenToRevoke(null);
      toast.success(t("settings.pat.revoked_success"));
      void queryClient.invalidateQueries({ queryKey: tokensQueryKey });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const defaultScopes = useMemo(() => {
    const preferred = allowedScopes
      .filter((s) => s.id === "network:read" || s.id === "projects:read")
      .map((s) => s.id);
    return preferred.length > 0 ? preferred : allowedScopes.slice(0, 1).map((s) => s.id);
  }, [allowedScopes]);

  const columns = useMemo(
    () =>
      buildPatColumns(
        t,
        rotateMutation.isPending,
        revokeMutation.isPending,
        setTokenToRotate,
        setTokenToRevoke,
      ),
    [revokeMutation.isPending, rotateMutation.isPending, t],
  );

  return (
    <>
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base font-semibold">
              <KeyRound className="size-4 text-primary" />
              {t("settings.pat.title")}
            </CardTitle>
            <CardDescription className="text-xs">{t("settings.pat.desc")}</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>
              <RefreshCw className={`mr-1.5 size-3.5 ${isFetching ? "animate-spin" : ""}`} />
              {t("common.refresh")}
            </Button>
            <Button type="button" size="sm" disabled={allowedScopes.length === 0} onClick={() => setIsCreateOpen(true)}>
              <Plus className="mr-1.5 size-3.5" />
              {t("settings.pat.create_btn")}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={columns}
            data={tokens}
            isLoading={isLoading}
            density="compact"
            showPagination
            pageSize={5}
            emptyState={{
              icon: <KeyRound className="size-5 text-muted-foreground" />,
              title: t("settings.pat.empty_title"),
              description: t("settings.pat.empty_desc"),
            }}
          />
        </CardContent>
      </Card>

      <CreatePatModal
        isOpen={isCreateOpen}
        allowedScopes={allowedScopes}
        defaultScopes={defaultScopes}
        isSubmitting={createMutation.isPending}
        onClose={() => setIsCreateOpen(false)}
        onSubmit={(payload) => createMutation.mutate(payload)}
      />

      <RevealPatModal revealedToken={revealedToken} onClose={() => setRevealedToken(null)} />

      <ConfirmPatActionModal
        mode="rotate"
        open={Boolean(tokenToRotate)}
        isPending={rotateMutation.isPending}
        onClose={() => setTokenToRotate(null)}
        onConfirm={() => {
          if (tokenToRotate) rotateMutation.mutate(tokenToRotate.id);
        }}
      />

      <ConfirmPatActionModal
        mode="revoke"
        open={Boolean(tokenToRevoke)}
        isPending={revokeMutation.isPending}
        onClose={() => setTokenToRevoke(null)}
        onConfirm={() => {
          if (tokenToRevoke) revokeMutation.mutate(tokenToRevoke.id);
        }}
      />
    </>
  );
};
