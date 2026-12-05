import * as React from "react";
import {
  Button,
  Badge,
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  Building2,
  Calendar,
  AlertCircle,
  ArrowUpRight,
} from "lucide-react";
import type { TenantSubscriptionItem } from "@/hooks/useBillingSubscriptions";
import { LifecycleStatusBadge } from "@/components/common/LifecycleStatusBadge";
import { formatRemainingDays } from "@/lib/formatters";

export interface TenantSubscriptionsTableProps {
  filteredSubs: TenantSubscriptionItem[];
  isSubsLoading: boolean;
  onOpenWizard: (sub: TenantSubscriptionItem) => void;
  formatIdr: (val?: number) => string;
}

export function TenantSubscriptionsTable({
  filteredSubs,
  isSubsLoading,
  onOpenWizard,
  formatIdr,
}: TenantSubscriptionsTableProps) {
  const { t } = useTranslation();

  const columns = React.useMemo<ColumnDef<TenantSubscriptionItem, unknown>[]>(
    () => [
      {
        accessorKey: "organizationName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.table_header_tenant")} />
        ),
        cell: ({ row }) => {
          const sub = row.original;
          return (
            <div className="flex flex-col">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <Building2 className="size-3 text-muted-foreground" />
                {sub.organizationName || sub.organizationSlug}
              </span>
              <div className="flex items-center gap-1 mt-0.5">
                <span className="font-mono text-[10px] text-muted-foreground">
                  {sub.organizationSlug}
                </span>
                {sub.test && (
                  <Badge
                    variant="outline"
                    className="text-[9px] px-1 py-0 border-amber-500/40 text-amber-500 bg-amber-500/10"
                  >
                    {t("billing.badge_test")}
                  </Badge>
                )}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "planName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.table_header_plan_version")} />
        ),
        cell: ({ row }) => {
          const sub = row.original;
          return (
            <div className="flex items-center gap-1.5">
              <span className="font-mono font-bold text-foreground">
                {sub.planName}
              </span>
              {sub.version && (
                <Badge variant="outline" className="text-[9px] font-mono px-1 py-0">
                  {sub.version}
                </Badge>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "billingCycle",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.table_header_cycle")} />
        ),
        cell: ({ row }) => {
          const cycle = row.original.billingCycle?.toLowerCase();
          return (
            <span className="text-[11px] font-mono capitalize text-muted-foreground">
              {cycle === "yearly" || cycle === "annual"
                ? t("billing.annual")
                : t("billing.monthly")}
            </span>
          );
        },
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.table_header_status")} />
        ),
        cell: ({ row }) => <LifecycleStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "currentPeriodEnd",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.table_header_period")} />
        ),
        cell: ({ row }) => {
          const sub = row.original;
          const daysLeft = sub.currentPeriodEnd
            ? Math.ceil(
                (new Date(sub.currentPeriodEnd).getTime() - Date.now()) /
                  (1000 * 60 * 60 * 24)
              )
            : null;
          const remainingInfo = formatRemainingDays(daysLeft, t);
          return (
            <div className="space-y-0.5 text-[11px]">
              <span className="text-muted-foreground flex items-center gap-1">
                <Calendar className="size-3" />
                {sub.currentPeriodEnd ? sub.currentPeriodEnd.substring(0, 10) : "—"}
              </span>
              {daysLeft != null && (
                <span
                  className={`text-[10px] font-mono block ${
                    remainingInfo.isExpired
                      ? "text-destructive font-medium"
                      : remainingInfo.isWarning
                      ? "text-amber-500 font-medium"
                      : "text-muted-foreground"
                  }`}
                >
                  {remainingInfo.text}
                </span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "priceMonthly",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("billing.table_header_rate")}
            className="justify-end"
          />
        ),
        cell: ({ row }) => (
          <div className="text-right font-mono font-medium text-foreground">
            {formatIdr(row.original.priceMonthly)}
          </div>
        ),
      },
      {
        accessorKey: "custom",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("billing.table_header_overrides")}
            className="justify-center"
          />
        ),
        cell: ({ row }) => (
          <div className="text-center">
            {row.original.custom ? (
              <Badge
                variant="outline"
                className="text-[9px] font-mono border-primary/40 bg-primary/10 text-primary"
              >
                {t("billing.badge_custom")}
              </Badge>
            ) : (
              <span className="text-muted-foreground/40 text-[11px]">—</span>
            )}
          </div>
        ),
      },
      {
        id: "actions",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("billing.table_header_actions")}
            className="justify-end"
          />
        ),
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Button
              variant="outline"
              size="xs"
              onClick={() => onOpenWizard(row.original)}
              className="gap-1 h-6 px-2 text-[11px] font-medium border-border/80 hover:bg-muted"
            >
              <ArrowUpRight className="size-3" />
              <span>{t("billing.plan_change_action")}</span>
            </Button>
          </div>
        ),
      },
    ],
    [t, onOpenWizard, formatIdr]
  );

  return (
    <DataTable
      columns={columns}
      data={filteredSubs}
      isLoading={isSubsLoading}
      skeletonRowCount={6}
      density="compact"
      stickyHeader
      showPagination
      pageSize={10}
      emptyState={{
        icon: <AlertCircle className="size-5 text-muted-foreground/60" />,
        title: t("billing.no_subscriptions_found"),
        description: t("billing.no_subscriptions_desc"),
      }}
    />
  );
}
