import * as React from "react";
import type { useTranslation } from "@k2net/i18n";
import {
  ActionTooltip,
  Badge,
  Button,
  DataTableColumnHeader,
  EnterpriseKpiGrid,
  RichKpiCard,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ColumnDef,
} from "@k2net/ui";
import {
  Ban,
  Bot,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  SlidersHorizontal,
  Ticket,
  Trash2,
  Users,
} from "lucide-react";
import type {
  PortalSessionItem,
  SelfCareSummaryItem,
  WaBotLogItem,
} from "./self-care-types";

export type SelfCareTFunc = ReturnType<typeof useTranslation>["t"];

interface ProjectOption {
  id: string;
  name: string;
}

function getSessionStatusVariant(status: string): "secondary" | "destructive" | "outline" {
  if (status === "ACTIVE") return "secondary";
  if (status === "REVOKED") return "destructive";
  return "outline";
}

function getBotStatusVariant(status: string): "secondary" | "destructive" | "outline" {
  if (status === "REPLIED") return "secondary";
  if (status === "FAILED" || status === "BLOCKED") return "destructive";
  return "outline";
}

export function buildSelfCareSessionColumns(
  t: SelfCareTFunc,
  canManage: boolean,
  onRevoke: (item: PortalSessionItem) => void
): ColumnDef<PortalSessionItem>[] {
  return [
    {
      accessorKey: "customerName",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("billing.sc_col_subscriber")} />,
      cell: ({ row }) => (
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-medium text-foreground truncate">{row.original.customerName}</span>
            {row.original.projectName && (
              <Badge variant="outline" className="text-[10px] font-mono h-4 px-1">
                {row.original.projectName}
              </Badge>
            )}
          </div>
          <div className="text-[11px] font-mono text-muted-foreground">
            {row.original.customerCode} · {row.original.maskedPhone || "-"}
            {row.original.odpCode ? ` · ${row.original.odpCode}` : ""}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("common.status")} />,
      cell: ({ row }) => (
        <div className="flex flex-col gap-1 items-start">
          <Badge variant={getSessionStatusVariant(row.original.status)} className="text-[10px] font-mono">
            {row.original.status}
          </Badge>
          <span className="text-[10px] font-mono text-muted-foreground">{row.original.authMethod}</span>
        </div>
      ),
    },
    {
      accessorKey: "tokenPrefix",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("billing.sc_col_token")} />,
      cell: ({ row }) => (
        <div className="font-mono text-[11px]">
          <div className="text-foreground">{row.original.tokenPrefix}</div>
          <div className="text-muted-foreground text-[10px]">{row.original.issuedBy || "-"}</div>
        </div>
      ),
    },
    {
      accessorKey: "expiresAt",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("billing.sc_col_expiry")} />,
      cell: ({ row }) => (
        <div className="font-mono text-[11px]">
          <div className="text-foreground">{new Date(row.original.expiresAt).toLocaleString()}</div>
          <div className="text-muted-foreground text-[10px]">
            {row.original.lastSeenAt
              ? t("billing.sc_last_seen", { date: new Date(row.original.lastSeenAt).toLocaleString() })
              : t("billing.sc_never_used")}
          </div>
        </div>
      ),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">{t("common.actions")}</span>,
      cell: ({ row }) =>
        canManage && row.original.status === "ACTIVE" ? (
          <div className="flex justify-end">
            <ActionTooltip label={t("billing.sc_revoke_btn")}>
              <Button
                size="icon-xs"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                onClick={() => onRevoke(row.original)}
              >
                <Ban className="size-3" />
              </Button>
            </ActionTooltip>
          </div>
        ) : null,
    },
  ];
}

export function buildSelfCareLogColumns(
  t: SelfCareTFunc,
  onInspect: (item: WaBotLogItem) => void,
  onOpenProjectTickets: (projectId: string) => void
): ColumnDef<WaBotLogItem>[] {
  return [
    {
      accessorKey: "createdAt",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("billing.sc_log_col_time")} />,
      cell: ({ row }) => (
        <div className="font-mono text-[11px]">
          <div className="text-foreground">{new Date(row.original.createdAt).toLocaleString()}</div>
          <div className="text-muted-foreground text-[10px]">{row.original.channel} · {row.original.processingMs}ms</div>
        </div>
      ),
    },
    {
      accessorKey: "senderPhoneMasked",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("billing.sc_col_subscriber")} />,
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-medium text-foreground">
              {row.original.customerName || t("billing.sc_unmatched_caller")}
            </span>
            {row.original.projectName && (
              <Badge variant="outline" className="text-[10px] font-mono h-4 px-1">
                {row.original.projectName}
              </Badge>
            )}
          </div>
          <div className="text-[11px] font-mono text-muted-foreground">
            {row.original.customerCode ? `${row.original.customerCode} · ` : ""}
            {row.original.senderPhoneMasked}
            {row.original.odpCode ? ` · ${row.original.odpCode}` : ""}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "commandKey",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("billing.sc_log_col_command")} />,
      cell: ({ row }) => (
        <div className="space-y-0.5 max-w-xs">
          <div className="flex items-center gap-1.5">
            <Badge variant="outline" className="text-[10px] font-mono">
              {row.original.commandKey}
            </Badge>
            {row.original.linkedTaskId && row.original.linkedTaskProjectId && (
              <Button
                size="xs"
                variant="ghost"
                className="h-4 px-1.5 text-[10px] font-mono gap-1 text-muted-foreground hover:text-foreground"
                onClick={() => onOpenProjectTickets(row.original.linkedTaskProjectId!)}
              >
                <Ticket className="size-2.5" />
                {row.original.linkedTaskId.slice(0, 8).toUpperCase()}
              </Button>
            )}
          </div>
          <div className="text-[11px] text-muted-foreground truncate">{row.original.inboundPreview}</div>
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("common.status")} />,
      cell: ({ row }) => (
        <Badge variant={getBotStatusVariant(row.original.status)} className="text-[10px] font-mono">
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">{t("common.actions")}</span>,
      cell: ({ row }) => (
        <div className="flex justify-end">
          <ActionTooltip label={t("billing.sc_log_inspect_btn")}>
            <Button size="icon-xs" variant="ghost" onClick={() => onInspect(row.original)}>
              <Eye className="size-3" />
            </Button>
          </ActionTooltip>
        </div>
      ),
    },
  ];
}

export function SelfCareEntitlementBanner({
  t,
  onOpenMarketplace,
}: {
  t: SelfCareTFunc;
  onOpenMarketplace: () => void;
}) {
  return (
    <div className="rounded-lg border border-border bg-muted/30 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div className="flex items-start gap-2.5">
        <Lock className="size-4 text-muted-foreground mt-0.5 shrink-0" />
        <div className="space-y-0.5">
          <div className="text-xs font-semibold text-foreground">{t("billing.sc_locked_title")}</div>
          <p className="text-xs text-muted-foreground">{t("billing.sc_locked_desc")}</p>
        </div>
      </div>
      <Button size="sm" variant="outline" onClick={onOpenMarketplace} className="shrink-0">
        {t("billing.sc_locked_cta")}
      </Button>
    </div>
  );
}

export function SelfCareKpiRow({
  summary,
  t,
}: {
  summary: SelfCareSummaryItem | undefined;
  t: SelfCareTFunc;
}) {
  const readyLabel =
    summary?.waCloudConfigured && summary?.onlinePaymentConfigured
      ? t("billing.sc_kpi_ready_full")
      : summary?.waCloudConfigured || summary?.onlinePaymentConfigured
        ? t("billing.sc_kpi_ready_partial")
        : t("billing.sc_kpi_ready_sandbox");

  return (
    <EnterpriseKpiGrid columns={4}>
      <RichKpiCard
        title={t("billing.sc_kpi_active_sessions")}
        value={String(summary?.activeSessionsCount ?? 0)}
        description={t("billing.sc_kpi_customers_phone", { count: summary?.totalCustomersWithPhone ?? 0 })}
        icon={<Users className="size-4 text-muted-foreground" />}
      />
      <RichKpiCard
        title={t("billing.sc_kpi_bot_24h")}
        value={String(summary?.botInteractions24h ?? 0)}
        description={t("billing.sc_kpi_bot_7d", { count: summary?.botInteractions7d ?? 0 })}
        icon={<Bot className="size-4 text-muted-foreground" />}
      />
      <RichKpiCard
        title={t("billing.sc_kpi_open_tickets")}
        value={String(summary?.openSubscriberTickets ?? 0)}
        description={t("billing.sc_kpi_open_tickets_desc")}
        icon={<Ticket className="size-4 text-muted-foreground" />}
      />
      <RichKpiCard
        title={t("billing.sc_kpi_readiness")}
        value={readyLabel}
        description={
          summary?.portalEnabled && summary?.waBotEnabled
            ? t("billing.sc_kpi_both_enabled")
            : t("billing.sc_kpi_check_settings")
        }
        icon={<ShieldCheck className="size-4 text-muted-foreground" />}
      />
    </EnterpriseKpiGrid>
  );
}

export function SelfCareToolbarFilters({
  t,
  activeTab,
  onChangeTab,
  projects,
  projectFilter,
  onChangeProject,
  sessionStatusFilter,
  onChangeSessionStatus,
  logStatusFilter,
  onChangeLogStatus,
  logCommandFilter,
  onChangeLogCommand,
  logChannelFilter,
  onChangeLogChannel,
  dateRange,
  onChangeDateRange,
}: {
  t: SelfCareTFunc;
  activeTab: "sessions" | "logs";
  onChangeTab: (tab: "sessions" | "logs") => void;
  projects: ProjectOption[];
  projectFilter: string;
  onChangeProject: (v: string) => void;
  sessionStatusFilter: string;
  onChangeSessionStatus: (v: string) => void;
  logStatusFilter: string;
  onChangeLogStatus: (v: string) => void;
  logCommandFilter: string;
  onChangeLogCommand: (v: string) => void;
  logChannelFilter: string;
  onChangeLogChannel: (v: string) => void;
  dateRange: string;
  onChangeDateRange: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <div className="flex items-center gap-1 rounded-md border border-border bg-muted/30 p-0.5">
        <Button
          size="xs"
          variant={activeTab === "sessions" ? "secondary" : "ghost"}
          onClick={() => onChangeTab("sessions")}
          className="gap-1"
        >
          <KeyRound className="size-3" />
          {t("billing.sc_tab_sessions")}
        </Button>
        <Button
          size="xs"
          variant={activeTab === "logs" ? "secondary" : "ghost"}
          onClick={() => onChangeTab("logs")}
          className="gap-1"
        >
          <Bot className="size-3" />
          {t("billing.sc_tab_bot_logs")}
        </Button>
      </div>

      <Select value={projectFilter} onValueChange={onChangeProject}>
        <SelectTrigger className="h-7 w-[148px] text-xs bg-card border-border/80">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="bg-popover border-border text-xs">
          <SelectItem value="ALL">{t("billing.sc_filter_all_projects")}</SelectItem>
          {projects.map((p) => (
            <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>

      {activeTab === "sessions" ? (
        <Select value={sessionStatusFilter} onValueChange={onChangeSessionStatus}>
          <SelectTrigger className="h-7 w-[116px] text-xs bg-card border-border/80">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="bg-popover border-border text-xs">
            <SelectItem value="ALL">{t("issues.all_statuses")}</SelectItem>
            <SelectItem value="ACTIVE">ACTIVE</SelectItem>
            <SelectItem value="EXPIRED">EXPIRED</SelectItem>
            <SelectItem value="REVOKED">REVOKED</SelectItem>
          </SelectContent>
        </Select>
      ) : (
        <>
          <Select value={logStatusFilter} onValueChange={onChangeLogStatus}>
            <SelectTrigger className="h-7 w-[136px] text-xs bg-card border-border/80">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-popover border-border text-xs">
              <SelectItem value="ALL">{t("issues.all_statuses")}</SelectItem>
              <SelectItem value="REPLIED">REPLIED</SelectItem>
              <SelectItem value="OUTAGE_SUPPRESSED">OUTAGE_SUPPRESSED</SelectItem>
              <SelectItem value="BLOCKED">BLOCKED</SelectItem>
              <SelectItem value="UNMATCHED_CUSTOMER">UNMATCHED</SelectItem>
              <SelectItem value="FAILED">FAILED</SelectItem>
            </SelectContent>
          </Select>
          <Select value={logCommandFilter} onValueChange={onChangeLogCommand}>
            <SelectTrigger className="h-7 w-[112px] text-xs bg-card border-border/80">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-popover border-border text-xs">
              <SelectItem value="ALL">{t("billing.sc_filter_all_commands")}</SelectItem>
              {["MENU", "TAGIHAN", "BAYAR", "GANGGUAN", "TIKET", "STATUS"].map((cmd) => (
                <SelectItem key={cmd} value={cmd}>{cmd}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={logChannelFilter} onValueChange={onChangeLogChannel}>
            <SelectTrigger className="h-7 w-[112px] text-xs bg-card border-border/80">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-popover border-border text-xs">
              <SelectItem value="ALL">{t("billing.sc_filter_all_channels")}</SelectItem>
              <SelectItem value="WHATSAPP">WHATSAPP</SelectItem>
              <SelectItem value="SIMULATOR">SIMULATOR</SelectItem>
            </SelectContent>
          </Select>
        </>
      )}

      <Select value={dateRange} onValueChange={onChangeDateRange}>
        <SelectTrigger className="h-7 w-[108px] text-xs bg-card border-border/80">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="bg-popover border-border text-xs">
          <SelectItem value="ALL">{t("issues.range_all")}</SelectItem>
          <SelectItem value="24h">{t("issues.range_24h")}</SelectItem>
          <SelectItem value="7d">{t("issues.range_7d")}</SelectItem>
          <SelectItem value="30d">{t("issues.range_30d")}</SelectItem>
          <SelectItem value="90d">{t("issues.range_90d")}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

export function SelfCareToolbarActions({
  t,
  activeTab,
  portalPath,
  canManage,
  hasFeature,
  exportingCsv,
  onPurge,
  onExportCsv,
  onOpenSim,
  onOpenSettings,
  onOpenMagic,
}: {
  t: SelfCareTFunc;
  activeTab: "sessions" | "logs";
  portalPath: string;
  canManage: boolean;
  hasFeature: boolean;
  exportingCsv: boolean;
  onPurge: () => void;
  onExportCsv: () => void;
  onOpenSim: () => void;
  onOpenSettings: () => void;
  onOpenMagic: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {activeTab === "sessions" && canManage && hasFeature && (
        <Button size="sm" variant="outline" onClick={onPurge} className="gap-1.5">
          <Trash2 className="size-3.5" />
          {t("billing.sc_purge_inactive_btn")}
        </Button>
      )}
      {activeTab === "logs" && (
        <Button size="sm" variant="outline" disabled={exportingCsv} onClick={onExportCsv} className="gap-1.5">
          {exportingCsv ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
          {t("billing.sc_export_csv_btn")}
        </Button>
      )}
      <Button
        size="sm"
        variant="outline"
        disabled={!portalPath}
        onClick={() => portalPath && window.open(portalPath, "_blank", "noopener,noreferrer")}
        className="gap-1.5"
      >
        <ExternalLink className="size-3.5" />
        {t("billing.sc_open_portal_btn")}
      </Button>
      {canManage && hasFeature && (
        <Button size="sm" variant="outline" onClick={onOpenSim} className="gap-1.5">
          <Bot className="size-3.5" />
          {t("billing.sc_sim_btn")}
        </Button>
      )}
      <Button size="sm" variant="outline" onClick={onOpenSettings} className="gap-1.5">
        <SlidersHorizontal className="size-3.5" />
        {t("billing.sc_settings_btn")}
      </Button>
      {canManage && hasFeature && (
        <Button size="sm" onClick={onOpenMagic} className="gap-1.5">
          <KeyRound className="size-3.5" />
          {t("billing.sc_issue_magic_btn")}
        </Button>
      )}
    </div>
  );
}

export function SelfCarePaginationBar({
  t,
  page,
  totalPages,
  totalElements,
  isFetching,
  onPrev,
  onNext,
}: {
  t: SelfCareTFunc;
  page: number;
  totalPages: number;
  totalElements: number;
  isFetching: boolean;
  onPrev: () => void;
  onNext: () => void;
}) {
  if (totalElements <= 0) return null;
  return (
    <div className="flex items-center justify-between border-t border-border/60 px-4 py-2 text-xs text-muted-foreground">
      <span className="font-mono text-[11px]">
        {t("billing.sc_pagination_summary", {
          page: page + 1,
          totalPages: Math.max(1, totalPages),
          total: totalElements,
        })}
      </span>
      <div className="flex items-center gap-1.5">
        <Button size="xs" variant="outline" disabled={page <= 0 || isFetching} onClick={onPrev}>
          <ChevronLeft className="size-3" />
          {t("common.previous")}
        </Button>
        <Button size="xs" variant="outline" disabled={page + 1 >= totalPages || isFetching} onClick={onNext}>
          {t("common.next")}
          <ChevronRight className="size-3" />
        </Button>
      </div>
    </div>
  );
}

export function extractPageRows<T>(page?: { content?: T[] }): T[] {
  return Array.isArray(page?.content) ? page.content : [];
}

export function computeSelfCareActiveFilters(opts: {
  search: string;
  projectFilter: string;
  dateRange: string;
  activeTab: "sessions" | "logs";
  sessionStatusFilter: string;
  logStatusFilter: string;
  logCommandFilter: string;
  logChannelFilter: string;
}): boolean {
  if (opts.search.trim() || opts.projectFilter !== "ALL" || opts.dateRange !== "ALL") {
    return true;
  }
  if (opts.activeTab === "sessions") {
    return opts.sessionStatusFilter !== "ALL";
  }
  return (
    opts.logStatusFilter !== "ALL" ||
    opts.logCommandFilter !== "ALL" ||
    opts.logChannelFilter !== "ALL"
  );
}

export function downloadCsvBlob(csvText: string, prefix: string): void {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${prefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
