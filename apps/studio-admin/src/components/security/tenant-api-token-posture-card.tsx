import * as React from "react";
import { AlertTriangle, ExternalLink, KeyRound, RefreshCw, ShieldCheck } from "lucide-react";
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
  type ColumnDef,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { useRouter } from "@/lib/navigation-compat";
import type { TenantApiTokenOverviewItem } from "@/hooks/useTenantApiTokenOverview";

export interface TenantApiTokenPostureCardProps {
  items: TenantApiTokenOverviewItem[];
  isLoading: boolean;
  onRefresh: () => void;
}

export function TenantApiTokenPostureCard({
  items,
  isLoading,
  onRefresh,
}: TenantApiTokenPostureCardProps) {
  const { t } = useTranslation();
  const router = useRouter();

  const columns = React.useMemo<ColumnDef<TenantApiTokenOverviewItem>[]>(
    () => [
      {
        accessorKey: "organizationName",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("security.api_token_posture.col_org")}
          />
        ),
        cell: ({ row }) => (
          <div>
            <div className="text-xs font-semibold text-foreground">
              {row.original.organizationName}
            </div>
            <div className="text-[11px] font-mono text-muted-foreground">
              {row.original.organizationSlug}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "activeServiceAccountKeys",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("security.api_token_posture.col_service_keys")}
          />
        ),
        cell: ({ row }) => (
          <Badge variant="outline" className="font-mono text-[10px]">
            {row.original.activeServiceAccountKeys}
          </Badge>
        ),
      },
      {
        accessorKey: "activePersonalTokens",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("security.api_token_posture.col_pat_keys")}
          />
        ),
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className="border-primary/30 bg-primary/10 font-mono text-[10px] text-primary"
          >
            {row.original.activePersonalTokens}
          </Badge>
        ),
      },
      {
        accessorKey: "expiringWithin14Days",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("security.api_token_posture.col_expiring")}
          />
        ),
        cell: ({ row }) => {
          const count = row.original.expiringWithin14Days;
          if (count > 0) {
            return (
              <Badge
                variant="outline"
                className="gap-1 border-destructive/40 bg-destructive/10 font-mono text-[10px] text-destructive"
              >
                <AlertTriangle className="size-3" />
                {count}
              </Badge>
            );
          }
          return (
            <Badge variant="outline" className="gap-1 font-mono text-[10px] text-muted-foreground">
              <ShieldCheck className="size-3" />0
            </Badge>
          );
        },
      },
      {
        accessorKey: "revokedCount",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("security.api_token_posture.col_revoked")}
          />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground">
            {row.original.revokedCount}
          </span>
        ),
      },
      {
        accessorKey: "lastUsedAt",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("security.api_token_posture.col_last_used")}
          />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-muted-foreground">
            {row.original.lastUsedAt
              ? new Date(row.original.lastUsedAt).toLocaleString()
              : "-"}
          </span>
        ),
      },
      {
        id: "action",
        header: t("security.api_token_posture.col_action"),
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="gap-1 cursor-pointer"
              onClick={() =>
                router.push(`/organizations/${encodeURIComponent(row.original.organizationSlug)}?tab=api`)
              }
            >
              <span>{t("security.api_token_posture.inspect_btn")}</span>
              <ExternalLink className="size-3" />
            </Button>
          </div>
        ),
      },
    ],
    [router, t],
  );

  return (
    <Card className="border-border/60 bg-card shadow-xs">
      <CardHeader className="flex flex-col justify-between gap-3 pb-3 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <KeyRound className="size-4 text-primary" />
            {t("security.api_token_posture.title")}
          </CardTitle>
          <CardDescription className="text-xs">
            {t("security.api_token_posture.desc")}
          </CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isLoading}
          onClick={onRefresh}
          className="shrink-0 gap-1.5"
        >
          <RefreshCw className={`size-3.5 ${isLoading ? "animate-spin" : ""}`} />
          {t("security.api_token_posture.refresh_btn")}
        </Button>
      </CardHeader>
      <CardContent>
        <DataTable
          columns={columns}
          data={items}
          isLoading={isLoading}
          density="compact"
          emptyState={{
            icon: <KeyRound className="mx-auto mb-2 size-6 text-muted-foreground/60" />,
            title: t("security.api_token_posture.empty_title"),
            description: t("security.api_token_posture.empty_desc"),
          }}
        />
      </CardContent>
    </Card>
  );
}
