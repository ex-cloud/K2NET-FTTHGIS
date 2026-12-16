import { Badge, Button, DataTableColumnHeader, type ColumnDef } from "@k2net/ui";
import { CheckCircle2, Eye, Play, Send, Ticket, Trash2, XCircle } from "lucide-react";
import type { useTranslation } from "@k2net/i18n";
import type { OutageRecord, PlannedMaintenanceRecord } from "./OutageModals";

export interface SlaItem {
  subscriptionId: string;
  customerId: string;
  customerCode: string;
  customerName: string;
  contractNumber: string;
  planName: string;
  planType: string;
  corporate: boolean;
  slaTargetPercent: number;
  downtimeMinutes: number;
  outageCount: number;
  achievedUptimePercent: number;
  complianceStatus: "MEETING_SLA" | "BREACHED";
}

type TranslateFn = ReturnType<typeof useTranslation>["t"];

export function buildOutageColumns(opts: {
  t: TranslateFn;
  canManage: boolean;
  canBroadcast: boolean;
  isCreatingTicket: boolean;
  onViewDetail: (o: OutageRecord) => void;
  onOpenTickets: () => void;
  onCreateTicket: (id: string) => void;
  onBroadcast: (o: OutageRecord) => void;
  onResolve: (o: OutageRecord) => void;
}): ColumnDef<OutageRecord>[] {
  const { t, canManage, canBroadcast, isCreatingTicket, onViewDetail, onOpenTickets, onCreateTicket, onBroadcast, onResolve } = opts;
  return [
    {
      accessorKey: "title",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.outage_col_incident")} />,
      cell: ({ row }) => (
        <div className="min-w-0">
          <div className="text-xs font-medium text-foreground truncate">{row.original.title}</div>
          <div className="text-[11px] font-mono text-muted-foreground">
            {row.original.rootAssetType} · {row.original.rootAssetCode}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "severity",
      header: t("inventory.outage_col_severity"),
      cell: ({ row }) => (
        <Badge variant={row.original.severity === "CRITICAL" ? "destructive" : "secondary"} className="text-[10px] font-medium">
          {row.original.severity}
        </Badge>
      ),
    },
    {
      accessorKey: "affectedCustomersCount",
      header: t("inventory.outage_col_impact"),
      cell: ({ row }) => (
        <div className="text-xs font-mono">
          {row.original.affectedCustomersCount} ({row.original.affectedCorporateCount} Corp)
        </div>
      ),
    },
    {
      accessorKey: "waBroadcastStatus",
      header: t("inventory.outage_col_broadcast"),
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline" className="text-[10px] font-medium font-mono">
              WA: {row.original.waBroadcastStatus}
            </Badge>
            {row.original.linkedTaskId && (
              <button
                type="button"
                onClick={onOpenTickets}
                title={t("inventory.outage_detail_open_tickets")}
                className="inline-flex items-center rounded-md border border-border bg-secondary px-1.5 py-0.5 text-[10px] font-medium font-mono text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
              >
                TICKET ↗
              </button>
            )}
          </div>
          {row.original.waBroadcastAt && (
            <div className="text-[10px] font-mono text-muted-foreground">
              {new Date(row.original.waBroadcastAt).toLocaleTimeString()}
            </div>
          )}
        </div>
      ),
    },
    {
      accessorKey: "durationMinutes",
      header: t("inventory.outage_col_duration"),
      cell: ({ row }) => (
        <div className="text-xs font-mono text-muted-foreground">
          {row.original.durationMinutes}m · {new Date(row.original.startedAt).toLocaleString()}
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: t("inventory.outage_col_status"),
      cell: ({ row }) => (
        <Badge variant={row.original.status === "RESOLVED" ? "outline" : "destructive"} className="text-[10px] font-medium">
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: () => <div className="text-right">{t("common.actions")}</div>,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1">
          <Button size="xs" variant="ghost" onClick={() => onViewDetail(row.original)} title={t("inventory.outage_btn_detail")} className="h-6 px-2 text-[11px] gap-1">
            <Eye className="size-3" />
          </Button>
          {canManage && !row.original.linkedTaskId && (
            <Button size="xs" variant="outline" disabled={isCreatingTicket} onClick={() => onCreateTicket(row.original.id)} className="h-6 px-2 text-[11px] gap-1">
              <Ticket className="size-3" />
              {t("inventory.outage_btn_mass_ticket")}
            </Button>
          )}
          {canBroadcast && (
            <Button size="xs" variant="outline" onClick={() => onBroadcast(row.original)} className="h-6 px-2 text-[11px] gap-1">
              <Send className="size-3" />
              {row.original.status === "RESOLVED" ? t("inventory.outage_btn_wa_recovery") : t("inventory.outage_btn_wa_blast")}
            </Button>
          )}
          {canManage && row.original.status !== "RESOLVED" && (
            <Button size="xs" variant="secondary" onClick={() => onResolve(row.original)} className="h-6 px-2 text-[11px] gap-1">
              <CheckCircle2 className="size-3" />
              {t("inventory.outage_btn_resolve")}
            </Button>
          )}
        </div>
      ),
    },
  ];
}

export function buildSlaColumns(t: TranslateFn): ColumnDef<SlaItem>[] {
  return [
    {
      accessorKey: "customerName",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.sla_col_subscriber")} />,
      cell: ({ row }) => (
        <div>
          <div className="text-xs font-medium text-foreground flex items-center gap-1.5">
            <span>{row.original.customerName}</span>
            {row.original.corporate && <Badge variant="secondary" className="text-[10px] font-medium">CORP</Badge>}
          </div>
          <div className="text-[11px] font-mono text-muted-foreground">
            {row.original.customerCode} · {row.original.contractNumber}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "planName",
      header: t("inventory.sla_col_plan"),
      cell: ({ row }) => (
        <div className="text-xs">
          <div>{row.original.planName}</div>
          <div className="text-[11px] font-mono text-muted-foreground">
            Target ≥ {Number(row.original.slaTargetPercent).toFixed(2)}%
          </div>
        </div>
      ),
    },
    {
      accessorKey: "downtimeMinutes",
      header: t("inventory.sla_col_downtime"),
      cell: ({ row }) => (
        <div className="text-xs font-mono">
          {row.original.downtimeMinutes} min ({row.original.outageCount}×)
        </div>
      ),
    },
    {
      accessorKey: "achievedUptimePercent",
      header: t("inventory.sla_col_uptime"),
      cell: ({ row }) => (
        <div className="text-xs font-mono font-medium">
          {Number(row.original.achievedUptimePercent).toFixed(3)}%
        </div>
      ),
    },
    {
      accessorKey: "complianceStatus",
      header: t("inventory.sla_col_compliance"),
      cell: ({ row }) => (
        <Badge variant={row.original.complianceStatus === "BREACHED" ? "destructive" : "outline"} className="text-[10px] font-medium">
          {row.original.complianceStatus}
        </Badge>
      ),
    },
  ];
}

export function buildMaintColumns(opts: {
  t: TranslateFn;
  canManage: boolean;
  isUpdating: boolean;
  onUpdateStatus: (id: string, status: string) => void;
  onDelete: (m: PlannedMaintenanceRecord) => void;
}): ColumnDef<PlannedMaintenanceRecord>[] {
  const { t, canManage, isUpdating, onUpdateStatus, onDelete } = opts;
  return [
    {
      accessorKey: "title",
      header: ({ column }) => <DataTableColumnHeader column={column} title={t("inventory.maint_col_window")} />,
      cell: ({ row }) => (
        <div>
          <div className="text-xs font-medium text-foreground">{row.original.title}</div>
          <div className="text-[11px] font-mono text-muted-foreground">
            {row.original.targetAssetType} · {row.original.targetAssetCode}
          </div>
        </div>
      ),
    },
    {
      accessorKey: "scheduledStart",
      header: t("inventory.maint_col_schedule"),
      cell: ({ row }) => (
        <div className="text-xs font-mono text-muted-foreground">
          {new Date(row.original.scheduledStart).toLocaleString()} → {new Date(row.original.scheduledEnd).toLocaleString()}
        </div>
      ),
    },
    {
      accessorKey: "estimatedAffectedCount",
      header: t("inventory.maint_col_impact"),
      cell: ({ row }) => <span className="text-xs font-mono">{row.original.estimatedAffectedCount}</span>,
    },
    {
      accessorKey: "status",
      header: t("inventory.outage_col_status"),
      cell: ({ row }) => (
        <Badge
          variant={row.original.status === "CANCELLED" ? "destructive" : row.original.status === "IN_PROGRESS" ? "secondary" : "outline"}
          className="text-[10px] font-medium font-mono"
        >
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: () => <div className="text-right">{t("common.actions")}</div>,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-1">
          {canManage && row.original.status === "SCHEDULED" && (
            <Button size="xs" variant="outline" disabled={isUpdating} onClick={() => onUpdateStatus(row.original.id, "IN_PROGRESS")} className="h-6 px-2 text-[11px] gap-1">
              <Play className="size-3" />
              {t("inventory.maint_btn_start")}
            </Button>
          )}
          {canManage && row.original.status === "IN_PROGRESS" && (
            <Button size="xs" variant="secondary" disabled={isUpdating} onClick={() => onUpdateStatus(row.original.id, "COMPLETED")} className="h-6 px-2 text-[11px] gap-1">
              <CheckCircle2 className="size-3" />
              {t("inventory.maint_btn_complete")}
            </Button>
          )}
          {canManage && (row.original.status === "SCHEDULED" || row.original.status === "IN_PROGRESS") && (
            <Button size="xs" variant="ghost" disabled={isUpdating} onClick={() => onUpdateStatus(row.original.id, "CANCELLED")} title={t("inventory.maint_btn_cancel")} className="h-6 px-2 text-[11px] gap-1">
              <XCircle className="size-3" />
            </Button>
          )}
          {canManage && (
            <Button size="xs" variant="ghost" onClick={() => onDelete(row.original)} className="h-6 px-2 text-destructive hover:text-destructive">
              <Trash2 className="size-3" />
            </Button>
          )}
        </div>
      ),
    },
  ];
}
