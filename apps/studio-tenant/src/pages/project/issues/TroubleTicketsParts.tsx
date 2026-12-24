import * as React from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useTranslation } from "@k2net/i18n";
import {
  Badge,
  Button,
  DataTableColumnHeader,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import {
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Play,
} from "lucide-react";

export interface TicketItem {
  id: string;
  title: string;
  type?: string;
  status: string;
  priority?: string;
  ticketSource?: string;
  projectId?: string;
  description?: string;
  reporterId?: string;
  assigneeId?: string;
  referenceType?: string;
  referenceId?: string;
  createdAt?: string;
}

export interface TicketPageResponse {
  content: TicketItem[];
  totalElements: number;
  totalPages: number;
  number: number;
  size: number;
}

export interface ProjectTicketSummary {
  total: number;
  open: number;
  inProgress: number;
  resolved: number;
}

export type QueueView = "ACTIVE" | "RESOLVED" | "ALL";
export type PriorityFilter = "ALL" | "URGENT" | "HIGH" | "NORMAL" | "LOW";
export type SourceFilter = "ALL" | "SELF_CARE_PORTAL" | "WA_BOT" | "OUTAGE_OTDR" | "PSB" | "MANUAL";
export type DateRangeFilter = "ALL" | "24h" | "7d" | "30d" | "90d";

function getTicketStatusVariant(status?: string): "default" | "secondary" | "outline" | "destructive" {
  const s = (status || "").toUpperCase();
  if (s === "RESOLVED" || s === "CLOSED") return "outline";
  if (s === "IN_PROGRESS") return "default";
  if (s === "TODO" || s === "BACKLOG") return "destructive";
  return "secondary";
}

function getPriorityVariant(priority?: string): "default" | "secondary" | "outline" | "destructive" {
  const p = (priority || "").toUpperCase();
  if (p === "URGENT") return "destructive";
  if (p === "HIGH") return "default";
  return "secondary";
}

function formatSourceLabel(source?: string): string {
  const s = (source || "MANUAL").toUpperCase();
  if (s === "SELF_CARE_PORTAL") return "PORTAL";
  if (s === "WA_BOT") return "WA BOT";
  return s;
}

export function buildTicketColumns(
  t: ReturnType<typeof useTranslation>["t"],
  canUpdate: boolean,
  isPending: boolean,
  onChangeStatus: (id: string, status: string) => void
): ColumnDef<TicketItem>[] {
  return [
    {
      accessorKey: "title",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("issues.ticket_number")} />,
      cell: ({ row }) => (
        <div className="min-w-0 max-w-md">
          <span className="text-xs font-semibold text-foreground block truncate">{row.original.title}</span>
          <span className="font-mono text-[10px] text-muted-foreground block truncate">
            {row.original.id.slice(0, 8).toUpperCase()}
            {row.original.description ? ` · ${row.original.description}` : ""}
          </span>
        </div>
      ),
    },
    {
      accessorKey: "ticketSource",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("issues.col_source")} />,
      cell: ({ row }) => (
        <Badge variant="outline" className="text-[10px] font-mono uppercase">
          {formatSourceLabel(row.original.ticketSource)}
        </Badge>
      ),
    },
    {
      accessorKey: "priority",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("issues.priority")} />,
      cell: ({ row }) => (
        <Badge variant={getPriorityVariant(row.original.priority)} className="text-[10px] font-mono uppercase">
          {row.original.priority || "NORMAL"}
        </Badge>
      ),
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("common.status")} />,
      cell: ({ row }) => (
        <Badge variant={getTicketStatusVariant(row.original.status)} className="text-[10px] font-mono uppercase">
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: () => <div className="text-right">{t("common.actions")}</div>,
      cell: ({ row }) => {
        const st = (row.original.status || "").toUpperCase();
        if (!canUpdate || st === "RESOLVED" || st === "CLOSED") {
          return <span className="text-xs text-muted-foreground block text-right">—</span>;
        }
        return (
          <div className="flex items-center justify-end gap-1">
            {st !== "IN_PROGRESS" && (
              <Button type="button" variant="outline" size="xs" disabled={isPending} onClick={() => onChangeStatus(row.original.id, "IN_PROGRESS")} className="gap-1">
                <Play className="size-3" />
                {t("issues.action_start")}
              </Button>
            )}
            <Button type="button" variant="outline" size="xs" disabled={isPending} onClick={() => onChangeStatus(row.original.id, "RESOLVED")} className="gap-1">
              <CheckCircle2 className="size-3" />
              {t("issues.action_resolve")}
            </Button>
          </div>
        );
      },
    },
  ];
}

export function TicketToolbarFilters({
  t,
  queueView,
  onChangeQueueView,
  sourceFilter,
  onChangeSource,
  priorityFilter,
  onChangePriority,
  dateRange,
  onChangeDateRange,
}: {
  t: ReturnType<typeof useTranslation>["t"];
  queueView: QueueView;
  onChangeQueueView: (v: QueueView) => void;
  sourceFilter: SourceFilter;
  onChangeSource: (v: SourceFilter) => void;
  priorityFilter: PriorityFilter;
  onChangePriority: (v: PriorityFilter) => void;
  dateRange: DateRangeFilter;
  onChangeDateRange: (v: DateRangeFilter) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <div className="flex items-center gap-0.5 rounded-md border border-border bg-muted/30 p-0.5">
        {(["ACTIVE", "RESOLVED", "ALL"] as const).map((view) => (
          <Button key={view} size="xs" variant={queueView === view ? "secondary" : "ghost"} onClick={() => onChangeQueueView(view)}>
            {view === "ACTIVE" ? t("issues.queue_active") : view === "RESOLVED" ? t("issues.queue_resolved") : t("issues.all_statuses")}
          </Button>
        ))}
      </div>
      <Select value={sourceFilter} onValueChange={(v) => onChangeSource(v as SourceFilter)}>
        <SelectTrigger className="h-7 w-[136px] text-xs bg-card border-border/80"><SelectValue /></SelectTrigger>
        <SelectContent className="bg-popover border-border text-foreground text-xs">
          <SelectItem value="ALL">{t("issues.source_all")}</SelectItem>
          <SelectItem value="SELF_CARE_PORTAL">{t("issues.source_portal")}</SelectItem>
          <SelectItem value="WA_BOT">{t("issues.source_wa_bot")}</SelectItem>
          <SelectItem value="OUTAGE_OTDR">{t("issues.source_outage_otdr")}</SelectItem>
          <SelectItem value="PSB">{t("issues.source_psb")}</SelectItem>
          <SelectItem value="MANUAL">{t("issues.source_manual")}</SelectItem>
        </SelectContent>
      </Select>
      <Select value={priorityFilter} onValueChange={(v) => onChangePriority(v as PriorityFilter)}>
        <SelectTrigger className="h-7 w-[124px] text-xs bg-card border-border/80"><SelectValue /></SelectTrigger>
        <SelectContent className="bg-popover border-border text-foreground text-xs">
          <SelectItem value="ALL">{t("issues.all_priorities")}</SelectItem>
          <SelectItem value="URGENT">{t("issues.priority_urgent")}</SelectItem>
          <SelectItem value="HIGH">{t("issues.priority_high")}</SelectItem>
          <SelectItem value="NORMAL">{t("issues.priority_normal")}</SelectItem>
          <SelectItem value="LOW">{t("issues.priority_low")}</SelectItem>
        </SelectContent>
      </Select>
      <Select value={dateRange} onValueChange={(v) => onChangeDateRange(v as DateRangeFilter)}>
        <SelectTrigger className="h-7 w-[112px] text-xs bg-card border-border/80"><SelectValue /></SelectTrigger>
        <SelectContent className="bg-popover border-border text-foreground text-xs">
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

export function TicketPaginationBar({
  t,
  page,
  totalPages,
  totalElements,
  isFetching,
  onPrev,
  onNext,
}: {
  t: ReturnType<typeof useTranslation>["t"];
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

export function ArchiveResolvedTicketsModal({
  open,
  onOpenChange,
  archiveDays,
  onChangeDays,
  isPending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  archiveDays: string;
  onChangeDays: (v: string) => void;
  isPending: boolean;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <Archive className="size-4 text-muted-foreground" />
            {t("issues.archive_resolved_title")}
          </DialogTitle>
          <DialogDescription className="text-xs">{t("issues.archive_resolved_desc")}</DialogDescription>
        </DialogHeader>
        <div className="py-2 space-y-1.5">
          <span className="text-xs font-medium text-foreground">{t("issues.archive_older_than_label")}</span>
          <Select value={archiveDays} onValueChange={onChangeDays}>
            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="30" className="text-xs">{t("issues.range_30d")}</SelectItem>
              <SelectItem value="90" className="text-xs">{t("issues.range_90d")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>{t("common.cancel")}</Button>
          <Button size="sm" disabled={isPending} onClick={onConfirm} className="gap-1.5">
            {isPending && <Loader2 className="size-3.5 animate-spin" />}
            {t("issues.archive_resolved_confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
