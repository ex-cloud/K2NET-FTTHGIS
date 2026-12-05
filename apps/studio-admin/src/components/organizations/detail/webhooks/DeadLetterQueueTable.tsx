import { useCallback, useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  ActionTooltip,
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import {
  AlertOctagon,
  RotateCcw,
  Eye,
  CheckCircle2,
  Clock,
  ShieldAlert,
} from "lucide-react";
import { usePermissions } from "@/hooks/use-permissions";
import type { DeadLetterLog, PingResult } from "./types";
import { DlqDetailModal } from "./DlqDetailModal";
import { useTranslation } from "@k2net/i18n";

interface DeadLetterQueueTableProps {
  dlqLogs: DeadLetterLog[];
  loadingDlq: boolean;
  onReplayWebhook: (logId: string) => Promise<PingResult>;
  onRefreshDlq: () => void;
}

export function DeadLetterQueueTable({
  dlqLogs,
  loadingDlq,
  onReplayWebhook,
  onRefreshDlq,
}: DeadLetterQueueTableProps) {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const canManage = canAccess("system.organizations.webhooks.manage");

  const [selectedLog, setSelectedLog] = useState<DeadLetterLog | null>(null);
  const [replayingId, setReplayingId] = useState<string | null>(null);

  const handleReplay = useCallback(
    async (id: string) => {
      try {
        setReplayingId(id);
        await onReplayWebhook(id);
        onRefreshDlq();
      } finally {
        setReplayingId(null);
      }
    },
    [onReplayWebhook, onRefreshDlq]
  );

  const columns = useMemo<ColumnDef<DeadLetterLog, unknown>[]>(
    () => [
      {
        accessorKey: "eventType",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Event" />
        ),
        cell: ({ row }) => (
          <span className="font-mono font-semibold text-foreground">
            {row.original.eventType}
          </span>
        ),
      },
      {
        accessorKey: "targetUrl",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Target URL" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-[11px] block max-w-[220px] truncate text-foreground">
            {row.original.targetUrl}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Status / Retries" />
        ),
        cell: ({ row }) => {
          const log = row.original;
          if (log.status === "RETRYING") {
            return (
              <Badge variant="outline" className="border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 font-mono text-[9px] gap-1">
                <Clock className="h-2.5 w-2.5 animate-spin" />
                RETRYING ({log.retryCount}/{log.maxRetries})
              </Badge>
            );
          }
          if (log.status === "FAILED_DLQ" || log.status === "EXHAUSTED") {
            return (
              <Badge variant="outline" className="border-destructive/30 bg-destructive/10 text-destructive font-mono text-[9px] gap-1">
                <AlertOctagon className="h-2.5 w-2.5" />
                DEAD LETTER (DLQ)
              </Badge>
            );
          }
          if (log.status === "DELIVERED") {
            return (
              <Badge variant="outline" className="border-primary/30 bg-primary/10 text-primary font-mono text-[9px] gap-1">
                <CheckCircle2 className="h-2.5 w-2.5" />
                RECOVERED
              </Badge>
            );
          }
          return (
            <Badge variant="outline" className="border-border text-muted-foreground font-mono text-[9px]">
              {log.status}
            </Badge>
          );
        },
      },
      {
        accessorKey: "errorMessage",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Last Error" />
        ),
        cell: ({ row }) => {
          const log = row.original;
          return (
            <span className="text-[11px] font-mono text-destructive block max-w-[200px] truncate">
              {log.errorMessage || (log.httpStatus ? `HTTP ${log.httpStatus}` : "Timeout")}
            </span>
          );
        },
      },
      {
        accessorKey: "nextRetryAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Next Retry" />
        ),
        cell: ({ row }) => (
          <span className="text-[10px] text-muted-foreground font-mono">
            {row.original.nextRetryAt
              ? new Date(row.original.nextRetryAt).toLocaleTimeString()
              : t("organizations.webhook_dlq_status_done")}
          </span>
        ),
      },
      {
        id: "actions",
        enableSorting: false,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Actions" className="justify-end" />
        ),
        cell: ({ row }) => {
          const log = row.original;
          return (
            <div className="flex items-center justify-end gap-1.5">
              <Button
                variant="outline"
                size="xs"
                onClick={() => setSelectedLog(log)}
                className="h-6 px-2 text-[11px] border-border text-foreground hover:bg-muted gap-1 cursor-pointer"
              >
                <Eye className="size-3" />
                <span>Detail</span>
              </Button>
              {canManage ? (
                <Button
                  size="xs"
                  onClick={() => handleReplay(log.id)}
                  disabled={replayingId === log.id}
                  className="h-6 px-2 text-[11px] bg-primary text-primary-foreground hover:bg-primary/90 gap-1 cursor-pointer"
                >
                  <RotateCcw className="size-3" />
                  <span>{replayingId === log.id ? "Replaying..." : "Replay"}</span>
                </Button>
              ) : (
                <ActionTooltip label={t("organizations.readonly_no_manage_perm")}>
                  <span className="inline-block">
                    <Button
                      size="xs"
                      disabled
                      className="h-6 px-2 text-[11px] bg-muted text-muted-foreground opacity-50 cursor-not-allowed gap-1"
                    >
                      <ShieldAlert className="size-3" />
                      <span>Replay</span>
                    </Button>
                  </span>
                </ActionTooltip>
              )}
            </div>
          );
        },
      },
    ],
    [canManage, replayingId, handleReplay, t]
  );

  return (
    <Card className="p-5 space-y-4 bg-card border-border shadow-xs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-destructive/10 border border-destructive/20 flex items-center justify-center text-destructive shrink-0 shadow-xs">
            <AlertOctagon className="h-4.5 w-4.5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-bold text-foreground">Dead Letter Queue (DLQ) & Retry Engine</h3>
              <Badge variant="outline" className="border-destructive/30 bg-destructive/10 text-destructive text-[9px] font-mono">
                {dlqLogs.length} FAILED DELIVERIES
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {t("organizations.dlq_desc")}
            </p>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={onRefreshDlq}
          disabled={loadingDlq}
          className="h-7 px-2.5 text-xs border-border text-foreground hover:bg-muted gap-1.5 cursor-pointer"
        >
          <RotateCcw className="h-3 w-3" />
          <span>Refresh DLQ</span>
        </Button>
      </div>

      <DataTable
        columns={columns}
        data={dlqLogs}
        isLoading={loadingDlq}
        skeletonRowCount={4}
        density="compact"
        stickyHeader
        showPagination={dlqLogs.length > 10}
        pageSize={10}
        emptyState={{
          icon: <CheckCircle2 className="h-6 w-6 text-primary" />,
          title: "No Dead Letter Queue Entries",
          description: t("organizations.dlq_all_healthy"),
        }}
      />

      <DlqDetailModal
        selectedLog={selectedLog}
        onClose={() => setSelectedLog(null)}
        onReplay={handleReplay}
      />
    </Card>
  );
}
