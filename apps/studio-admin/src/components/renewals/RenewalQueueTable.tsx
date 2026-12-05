import * as React from "react";
import {
  Button,
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { Clock, Bell } from "lucide-react";
import { LifecycleStatusBadge } from "@/components/common/LifecycleStatusBadge";
import type { RenewalQueueItem } from "@/hooks/useBillingRenewals";

export interface RenewalQueueTableProps {
  queue: RenewalQueueItem[];
  isLoading: boolean;
  onTriggerReminder: (item: RenewalQueueItem) => void;
}

export function RenewalQueueTable({
  queue,
  isLoading,
  onTriggerReminder,
}: RenewalQueueTableProps) {
  const { t } = useTranslation();

  const columns = React.useMemo<ColumnDef<RenewalQueueItem, unknown>[]>(
    () => [
      {
        accessorKey: "organizationName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_tenant")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex flex-col">
              <span className="font-medium text-foreground">
                {item.organizationName}
              </span>
              {item.organizationSlug && (
                <span className="text-[10px] font-mono text-muted-foreground">
                  {item.organizationSlug}
                </span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "planName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_plan")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono font-medium text-foreground">
            {row.original.planName}
          </span>
        ),
      },
      {
        accessorKey: "daysRemaining",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_due_date")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          const isOverdue = item.daysRemaining < 0;
          return (
            <div className="flex flex-col">
              <span
                className={`font-mono ${isOverdue ? "text-destructive font-medium" : "text-foreground"}`}
              >
                {item.validUntil ? new Date(item.validUntil).toLocaleDateString() : "—"}
              </span>
              <span
                className={`text-[10px] font-mono ${
                  isOverdue
                    ? "text-destructive"
                    : item.daysRemaining <= 7
                    ? "text-amber-500 font-medium"
                    : "text-muted-foreground"
                }`}
              >
                {isOverdue
                  ? t("billing.days_overdue", { count: Math.abs(item.daysRemaining) })
                  : t("billing.days_left", { count: item.daysRemaining })}
              </span>
            </div>
          );
        },
      },
      {
        accessorKey: "dunningStage",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_dunning_stage")} />
        ),
        cell: ({ row }) => (
          <LifecycleStatusBadge status={row.original.dunningStage} size="xs" />
        ),
      },
      {
        accessorKey: "billingContactEmail",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_contact")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex flex-col text-[11px] font-mono">
              <span className="text-foreground truncate max-w-[160px]">
                {item.billingContactEmail || "—"}
              </span>
              {item.billingContactPhone && (
                <span className="text-[10px] text-muted-foreground">
                  {item.billingContactPhone}
                </span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "lastNotifiedAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_last_notified")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex flex-col text-[10px] font-mono text-muted-foreground">
              <span>{item.lastNotifiedStage || "—"}</span>
              {item.lastNotifiedAt && (
                <span>{new Date(item.lastNotifiedAt).toLocaleDateString()}</span>
              )}
            </div>
          );
        },
      },
      {
        id: "actions",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("billing.th_actions")}
            className="justify-end"
          />
        ),
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Button
              variant="outline"
              size="xs"
              onClick={() => onTriggerReminder(row.original)}
              className="h-6 px-2 text-[11px] font-medium border-primary/40 text-primary hover:bg-primary/10 gap-1"
            >
              <Bell className="size-3" />
              <span>{t("billing.action_trigger_reminder")}</span>
            </Button>
          </div>
        ),
      },
    ],
    [t, onTriggerReminder]
  );

  return (
    <DataTable
      columns={columns}
      data={queue}
      isLoading={isLoading}
      skeletonRowCount={6}
      density="compact"
      stickyHeader
      showPagination
      pageSize={10}
      emptyState={{
        icon: <Clock className="size-6 opacity-40" />,
        title: t("billing.empty_queue"),
      }}
    />
  );
}
