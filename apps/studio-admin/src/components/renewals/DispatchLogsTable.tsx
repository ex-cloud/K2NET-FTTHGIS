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
  Bell,
  Mail,
  MessageSquare,
  Eye,
  RotateCw,
} from "lucide-react";
import type { RenewalDispatchLog } from "@/hooks/useBillingRenewals";

export interface DispatchLogsTableProps {
  logs: RenewalDispatchLog[];
  isLoading: boolean;
  onViewPayload: (log: RenewalDispatchLog) => void;
  onRetry: (log: RenewalDispatchLog) => void;
}

export function DispatchLogsTable({
  logs,
  isLoading,
  onViewPayload,
  onRetry,
}: DispatchLogsTableProps) {
  const { t } = useTranslation();

  const columns = React.useMemo<ColumnDef<RenewalDispatchLog, unknown>[]>(
    () => [
      {
        accessorKey: "sentAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.invoice_date")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-muted-foreground whitespace-nowrap">
            {row.original.sentAt ? new Date(row.original.sentAt).toLocaleString() : "—"}
          </span>
        ),
      },
      {
        accessorKey: "organizationName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_tenant")} />
        ),
        cell: ({ row }) => {
          const log = row.original;
          return (
            <div className="flex flex-col">
              <span className="font-medium text-foreground">
                {log.organizationName || "—"}
              </span>
              {log.organizationSlug && (
                <span className="text-[10px] font-mono text-muted-foreground">
                  {log.organizationSlug}
                </span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "channel",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_channel")} />
        ),
        cell: ({ row }) => {
          const log = row.original;
          return (
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-foreground">
              {log.channel?.toUpperCase() === "EMAIL" ? (
                <Mail className="size-3.5 text-blue-500" />
              ) : (
                <MessageSquare className="size-3.5 text-primary" />
              )}
              <span>{log.channel}</span>
            </div>
          );
        },
      },
      {
        accessorKey: "stage",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_dunning_stage")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-muted-foreground">
            {row.original.stage}
          </span>
        ),
      },
      {
        accessorKey: "recipient",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_recipient")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-foreground block truncate max-w-[180px]">
            {row.original.recipient}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("billing.th_status")} />
        ),
        cell: ({ row }) => {
          const log = row.original;
          const isFailed = log.status?.toUpperCase() === "FAILED";
          const isSent = log.status?.toUpperCase() === "SENT";
          return (
            <div>
              <Badge
                variant="outline"
                className={`inline-flex items-center gap-1 font-mono text-[10px] px-1.5 py-0.5 rounded-sm border ${
                  isSent
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : isFailed
                    ? "border-destructive/40 bg-destructive/10 text-destructive animate-pulse"
                    : "border-border bg-muted/20 text-muted-foreground"
                }`}
              >
                <span
                  className={`size-1.5 rounded-full ${
                    isSent ? "bg-primary" : isFailed ? "bg-destructive" : "bg-muted-foreground"
                  }`}
                />
                <span>{log.status}</span>
              </Badge>
              {log.errorDetails && (
                <p className="text-[10px] text-destructive truncate max-w-[160px] mt-0.5 font-mono">
                  {log.errorDetails}
                </p>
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
        cell: ({ row }) => {
          const log = row.original;
          const isFailed = log.status?.toUpperCase() === "FAILED";
          return (
            <div className="flex items-center justify-end gap-1.5">
              {log.messageContent && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => onViewPayload(log)}
                  className="h-6 px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground gap-1"
                  title={t("billing.view_message_detail")}
                >
                  <Eye className="size-3" />
                  <span>{t("billing.view_message_detail")}</span>
                </Button>
              )}

              {isFailed && (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => onRetry(log)}
                  className="h-6 px-2 text-[11px] font-medium border-amber-500/40 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 gap-1"
                >
                  <RotateCw className="size-3" />
                  <span>{t("billing.action_retry_dispatch")}</span>
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    [t, onViewPayload, onRetry]
  );

  return (
    <DataTable
      columns={columns}
      data={logs}
      isLoading={isLoading}
      skeletonRowCount={6}
      density="compact"
      stickyHeader
      showPagination
      pageSize={10}
      emptyState={{
        icon: <Bell className="size-6 opacity-40" />,
        title: t("billing.empty_logs"),
      }}
    />
  );
}
