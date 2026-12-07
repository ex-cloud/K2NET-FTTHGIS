import * as React from "react";
import {
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  EnterpriseToolbar,
  RichKpiCard,
  Skeleton,
  toast,
  type EnterpriseCommandCenterMetaChip,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import {
  Bell,
  Clock,
  AlertTriangle,
  RotateCw,
  ShieldAlert,
} from "lucide-react";
import {
  useRenewalQueue,
  useRenewalDispatchLogs,
  useRetryNotification,
  useTriggerLicenseReminder,
  type RenewalQueueItem,
  type RenewalDispatchLog,
} from "@/hooks/useBillingRenewals";
import { RenewalQueueTable } from "@/components/renewals/RenewalQueueTable";
import { DispatchLogsTable } from "@/components/renewals/DispatchLogsTable";
import { TriggerReminderDialog } from "@/components/renewals/TriggerReminderDialog";
import { RetryDispatchDialog } from "@/components/renewals/RetryDispatchDialog";
import { LogPayloadDetailDialog } from "@/components/renewals/LogPayloadDetailDialog";

export default function BillingRenewalsPage() {
  const { t } = useTranslation();

  const [activeTab, setActiveTab] = React.useState<"queue" | "logs">("queue");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [compactView, setCompactView] = React.useState(false);

  const [reminderTarget, setReminderTarget] =
    React.useState<RenewalQueueItem | null>(null);
  const [retryTarget, setRetryTarget] =
    React.useState<RenewalDispatchLog | null>(null);
  const [selectedPayloadLog, setSelectedPayloadLog] =
    React.useState<RenewalDispatchLog | null>(null);

  const {
    data: queue = [],
    isLoading: isQueueLoading,
    isFetching: isQueueFetching,
    refetch: refetchQueue,
  } = useRenewalQueue();

  const {
    data: logs = [],
    isLoading: isLogsLoading,
    isFetching: isLogsFetching,
    refetch: refetchLogs,
  } = useRenewalDispatchLogs();

  const triggerMutation = useTriggerLicenseReminder();
  const retryMutation = useRetryNotification();

  const due30dCount = React.useMemo(
    () =>
      queue.filter((item) => item.daysRemaining >= 0 && item.daysRemaining <= 30)
        .length,
    [queue]
  );

  const graceCount = React.useMemo(
    () =>
      queue.filter(
        (item) =>
          item.status === "GRACE_PERIOD" || item.dunningStage === "GRACE_PERIOD"
      ).length,
    [queue]
  );

  const lockoutCount = React.useMemo(
    () =>
      queue.filter(
        (item) =>
          item.status === "RESTRICTED_READ_ONLY" ||
          item.dunningStage === "RESTRICTED_READ_ONLY"
      ).length,
    [queue]
  );

  const failedLogsCount = React.useMemo(
    () => logs.filter((l) => l.status?.toUpperCase() === "FAILED").length,
    [logs]
  );

  const filteredQueue = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return queue;
    return queue.filter(
      (item) =>
        Boolean(item.organizationName?.toLowerCase().includes(q)) ||
        Boolean(item.organizationSlug?.toLowerCase().includes(q)) ||
        Boolean(item.planName?.toLowerCase().includes(q)) ||
        Boolean(item.billingContactEmail?.toLowerCase().includes(q))
    );
  }, [queue, searchQuery]);

  const filteredLogs = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        Boolean(l.organizationName?.toLowerCase().includes(q)) ||
        Boolean(l.organizationSlug?.toLowerCase().includes(q)) ||
        Boolean(l.recipient?.toLowerCase().includes(q)) ||
        Boolean(l.subject?.toLowerCase().includes(q)) ||
        Boolean(l.channel?.toLowerCase().includes(q))
    );
  }, [logs, searchQuery]);

  const metaChips = React.useMemo<EnterpriseCommandCenterMetaChip[]>(
    () => [
      { label: t("billing.tab_renewal_queue"), count: queue.length },
      { label: t("billing.tab_dispatch_logs"), count: logs.length },
      {
        label: t("billing.renewals_kpi_failed_logs"),
        count: failedLogsCount,
        variant: failedLogsCount > 0 ? "destructive" : "muted",
      },
    ],
    [t, queue.length, logs.length, failedLogsCount]
  );

  const handleRefresh = () => {
    if (activeTab === "queue") {
      refetchQueue();
    } else {
      refetchLogs();
    }
  };

  const handleTriggerConfirm = async () => {
    if (!reminderTarget) return;
    try {
      await triggerMutation.mutateAsync({
        orgId: reminderTarget.organizationId,
        licenseId: reminderTarget.licenseId,
      });
      toast.success(
        t("billing.reminder_success", { orgName: reminderTarget.organizationName })
      );
      setReminderTarget(null);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t("common.error"));
    }
  };

  const handleRetryConfirm = async () => {
    if (!retryTarget) return;
    try {
      await retryMutation.mutateAsync(retryTarget.id);
      toast.success(t("billing.retry_success"));
      setRetryTarget(null);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t("common.error"));
    }
  };

  const isRefreshing = activeTab === "queue" ? isQueueFetching : isLogsFetching;

  return (
    <>
      <EnterpriseCommandCenterShell
        title={t("billing.renewals_title")}
        description={t("billing.renewals_page_desc")}
        icon={<Bell className="h-5 w-5 text-primary" />}
        metaChips={metaChips}
        compactView={compactView}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("billing.renewals_kpi_due_30d")}
              value={isQueueLoading ? <Skeleton className="h-7 w-12" /> : due30dCount}
              description={t("billing.renewals_kpi_due_30d_desc")}
              icon={<Clock className="h-3.5 w-3.5" />}
            />
            <RichKpiCard
              title={t("billing.renewals_kpi_grace")}
              value={
                isQueueLoading ? (
                  <Skeleton className="h-7 w-12" />
                ) : (
                  <span className={graceCount > 0 ? "text-amber-500" : "text-foreground"}>
                    {graceCount}
                  </span>
                )
              }
              description={t("billing.renewals_kpi_grace_desc")}
              icon={<AlertTriangle className="h-3.5 w-3.5 text-amber-500" />}
            />
            <RichKpiCard
              title={t("billing.renewals_kpi_lockout")}
              value={
                isQueueLoading ? (
                  <Skeleton className="h-7 w-12" />
                ) : (
                  <span className={lockoutCount > 0 ? "text-destructive" : "text-foreground"}>
                    {lockoutCount}
                  </span>
                )
              }
              description={t("billing.renewals_kpi_lockout_desc")}
              icon={<ShieldAlert className="h-3.5 w-3.5 text-destructive" />}
            />
            <RichKpiCard
              title={t("billing.renewals_kpi_failed_logs")}
              value={
                isLogsLoading ? (
                  <Skeleton className="h-7 w-12" />
                ) : (
                  <span className={failedLogsCount > 0 ? "text-destructive" : "text-foreground"}>
                    {failedLogsCount}
                  </span>
                )
              }
              description={t("billing.renewals_kpi_failed_logs_desc")}
              icon={<RotateCw className="h-3.5 w-3.5 text-primary" />}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <EnterpriseToolbar
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={
              activeTab === "queue"
                ? t("billing.search_invoices_placeholder")
                : t("common.search")
            }
            clearSearchLabel={t("common.clear_search")}
            filters={
              <div className="flex items-center h-7 gap-0.5 bg-muted/50 p-0.5 rounded-md border border-border/80">
                <button
                  type="button"
                  onClick={() => setActiveTab("queue")}
                  className={`px-2.5 h-6 rounded-sm text-xs font-medium transition-all cursor-pointer ${
                    activeTab === "queue"
                      ? "bg-background text-foreground shadow-xs font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("billing.tab_renewal_queue")} ({queue.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("logs")}
                  className={`px-2.5 h-6 rounded-sm text-xs font-medium transition-all cursor-pointer ${
                    activeTab === "logs"
                      ? "bg-background text-foreground shadow-xs font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("billing.tab_dispatch_logs")} ({logs.length})
                </button>
              </div>
            }
            hasActiveFilters={searchQuery.trim() !== ""}
            onResetFilters={() => setSearchQuery("")}
            resetLabel={t("common.reset")}
            compactView={compactView}
            onToggleCompactView={() => setCompactView((prev) => !prev)}
            compactViewLabel={
              compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
            }
            onRefresh={handleRefresh}
            isRefreshing={isRefreshing}
            refreshLabel={t("common.refresh")}
          />
        }
      >
        {activeTab === "queue" ? (
          <RenewalQueueTable
            queue={filteredQueue}
            isLoading={isQueueLoading}
            onTriggerReminder={(item) => setReminderTarget(item)}
          />
        ) : (
          <DispatchLogsTable
            logs={filteredLogs}
            isLoading={isLogsLoading}
            onViewPayload={(log) => setSelectedPayloadLog(log)}
            onRetry={(log) => setRetryTarget(log)}
          />
        )}
      </EnterpriseCommandCenterShell>

      <TriggerReminderDialog
        item={reminderTarget}
        onClose={() => setReminderTarget(null)}
        onConfirm={handleTriggerConfirm}
        isPending={triggerMutation.isPending}
      />

      <RetryDispatchDialog
        log={retryTarget}
        onClose={() => setRetryTarget(null)}
        onConfirm={handleRetryConfirm}
        isPending={retryMutation.isPending}
      />

      <LogPayloadDetailDialog
        log={selectedPayloadLog}
        onClose={() => setSelectedPayloadLog(null)}
      />
    </>
  );
}
