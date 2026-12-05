import { useState, useMemo } from "react";
import { RotateCcw, FolderKanban } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Button,
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import type { SecurityAuditItem } from "../recent-operations-types";
import { SecurityAuditLogDetailModal } from "../SecurityAuditLogDetailModal";
import { formatActionDisplay } from "../SecurityAuditModalUtils";
import type { FilterPillOption } from "../use-overview-table-controls";
import { OverviewTabToolbar } from "../OverviewTabToolbar";
import { SecurityAuditContextMenu } from "../OverviewContextMenu";
import { useTranslation } from "@k2net/i18n";

interface SecurityAuditTabProps {
  items: SecurityAuditItem[];
  loading: boolean;
}

function getSeverityMeta(severity: string) {
  const s = (severity ?? "").toUpperCase();
  if (s === "CRITICAL")
    return {
      emoji: "🔴",
      label: "CRITICAL",
      badge: "bg-rose-500/15 text-rose-400 border-rose-500/30",
      dot: "bg-rose-500",
    };
  if (s === "WARNING" || s === "WARN")
    return {
      emoji: "🟡",
      label: "WARNING",
      badge: "bg-amber-500/15 text-amber-400 border-amber-500/30",
      dot: "bg-amber-400",
    };
  return {
    emoji: "🔵",
    label: "INFO",
    badge: "bg-sky-500/15 text-sky-400 border-sky-500/30",
    dot: "bg-sky-400",
  };
}

function formatActor(actor: string): { main: string; sub?: string } {
  if (!actor) return { main: "System Ingress" };
  const match = actor.match(/^([^(]+)\(([^)]+)\)$/);
  if (match) {
    return { main: match[1].trim(), sub: match[2].trim() };
  }
  if (actor.includes("@")) {
    const parts = actor.split("@");
    return { main: parts[0], sub: `@${parts[1]}` };
  }
  if (actor.startsWith("token-") || actor.startsWith("API Token")) {
    return { main: "API Token", sub: actor.replace(/^token-|^API Token\s*/, "") };
  }
  if (actor.startsWith("session-")) {
    return { main: "Web Session", sub: actor.replace("session-", "") };
  }
  return { main: actor };
}

export function SecurityAuditTab({ items, loading }: SecurityAuditTabProps) {
  const { t } = useTranslation();
  const [selectedLog, setSelectedLog] = useState<SecurityAuditItem | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState("ALL");

  const filterOptions = useMemo<FilterPillOption[]>(() => {
    const criticalCount = items.filter((a) => (a.severity ?? "").toUpperCase() === "CRITICAL").length;
    const warningCount = items.filter((a) => {
      const s = (a.severity ?? "").toUpperCase();
      return s === "WARNING" || s === "WARN";
    }).length;
    const infoCount = items.filter((a) => {
      const s = (a.severity ?? "").toUpperCase();
      return s !== "CRITICAL" && s !== "WARNING" && s !== "WARN";
    }).length;

    return [
      { id: "ALL", label: t("observability.filter_all"), count: items.length },
      { id: "CRITICAL", label: "Critical", count: criticalCount, badgeVariant: "critical", dotColor: "bg-rose-500" },
      { id: "WARNING", label: "Warning", count: warningCount, badgeVariant: "warning", dotColor: "bg-amber-400" },
      { id: "INFO", label: "Info", count: infoCount, badgeVariant: "info", dotColor: "bg-sky-400" },
    ];
  }, [items, t]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const sev = (item.severity ?? "").toUpperCase();
      if (activeFilter === "CRITICAL" && sev !== "CRITICAL") return false;
      if (activeFilter === "WARNING" && sev !== "WARNING" && sev !== "WARN") return false;
      if (activeFilter === "INFO" && (sev === "CRITICAL" || sev === "WARNING" || sev === "WARN")) return false;
      if (!q) return true;
      return (
        (item.actor ?? "").toLowerCase().includes(q) ||
        (item.rawActor ?? "").toLowerCase().includes(q) ||
        (item.targetTenant ?? "").toLowerCase().includes(q) ||
        (item.tenantSlug ?? "").toLowerCase().includes(q) ||
        (item.action ?? "").toLowerCase().includes(q) ||
        (item.rawAction ?? "").toLowerCase().includes(q) ||
        (item.details ?? "").toLowerCase().includes(q) ||
        (item.ipAddress ?? "").toLowerCase().includes(q) ||
        (item.eventMessage ?? "").toLowerCase().includes(q) ||
        (item.requestPath ?? "").toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, activeFilter]);

  const resetFilters = () => {
    setSearchQuery("");
    setActiveFilter("ALL");
  };

  const columns = useMemo<ColumnDef<SecurityAuditItem, unknown>[]>(
    () => [
      {
        accessorKey: "timestamp",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("observability.col_time_wib")} />
        ),
        cell: ({ row }) => {
          const audit = row.original;
          const meta = getSeverityMeta(audit.severity);
          return (
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className={cn("size-1.5 rounded-full shrink-0", meta.dot)} />
              <span className="font-mono text-[11px] text-muted-foreground font-medium">
                {(audit.timestamp ?? "").replace(/ WIB$/, "")}
              </span>
              <span className="text-[9px] text-muted-foreground/50 font-mono">WIB</span>
            </div>
          );
        },
      },
      {
        accessorKey: "actor",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("observability.col_actor_account")} />
        ),
        cell: ({ row }) => {
          const audit = row.original;
          const actor = formatActor(audit.actor);
          return (
            <div>
              <span className="font-semibold text-foreground block truncate max-w-[170px]">
                {actor.main}
              </span>
              {actor.sub && (
                <span className="text-[10px] font-mono text-muted-foreground/70 block truncate max-w-[170px]">
                  {actor.sub}
                </span>
              )}
              {audit.ipAddress && (
                <span className="text-[9px] font-mono text-muted-foreground/50 block">
                  IP: {audit.ipAddress}
                </span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "targetTenant",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("observability.col_target_tenant")} />
        ),
        cell: ({ row }) => (
          <span className="text-foreground/90 font-medium text-[11px] truncate block max-w-[150px]">
            {row.original.targetTenant || "Platform Wide"}
          </span>
        ),
      },
      {
        accessorKey: "action",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("observability.col_security_action")} />
        ),
        cell: ({ row }) => {
          const audit = row.original;
          const actionDisplay = formatActionDisplay(audit.action);
          return (
            <div>
              <div className="flex items-center gap-1.5">
                {actionDisplay.icon}
                <span
                  className="font-medium text-[11px] text-foreground truncate block max-w-[240px]"
                  title={audit.action}
                >
                  {actionDisplay.label}
                </span>
              </div>
              {audit.details && (
                <span
                  className="text-[10px] text-muted-foreground/80 truncate block max-w-[260px] mt-0.5"
                  title={audit.details}
                >
                  {audit.details}
                </span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "severity",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("observability.col_risk_level")}
            className="justify-center"
          />
        ),
        cell: ({ row }) => {
          const meta = getSeverityMeta(row.original.severity);
          return (
            <div className="text-center whitespace-nowrap">
              <span
                className={cn(
                  "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold border",
                  meta.badge
                )}
              >
                <span className="text-[9px]">{meta.emoji}</span>
                <span>{meta.label}</span>
              </span>
            </div>
          );
        },
      },
    ],
    [t]
  );

  return (
    <div className="space-y-3">
      <OverviewTabToolbar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder={t("observability.search_security_placeholder")}
        filterOptions={filterOptions}
        activeFilter={activeFilter}
        onFilterChange={setActiveFilter}
        totalFilteredCount={filteredItems.length}
        totalCount={items.length}
        onResetFilters={resetFilters}
      />

      <DataTable
        columns={columns}
        data={filteredItems}
        isLoading={loading && items.length === 0}
        skeletonRowCount={5}
        density="compact"
        stickyHeader
        showPagination
        pageSize={10}
        initialSorting={[{ id: "timestamp", desc: true }]}
        onRowClick={(audit) => setSelectedLog(audit)}
        renderRow={(audit, rowEl) => (
          <SecurityAuditContextMenu item={audit} onOpenDetail={setSelectedLog}>
            {rowEl}
          </SecurityAuditContextMenu>
        )}
        emptyState={{
          icon: <FolderKanban className="size-8 text-muted-foreground/40" />,
          title:
            activeFilter !== "ALL"
              ? t("observability.no_events_with_status", { status: activeFilter })
              : t("observability.no_security_audit_found"),
          description: searchQuery
            ? t("observability.no_logs_match_query", { query: searchQuery })
            : t("observability.all_security_ops_normal"),
          action:
            searchQuery || activeFilter !== "ALL" ? (
              <Button
                variant="outline"
                size="xs"
                onClick={resetFilters}
                className="gap-1.5"
              >
                <RotateCcw className="size-3" />
                <span>{t("observability.reset_filter")}</span>
              </Button>
            ) : undefined,
        }}
      />

      <SecurityAuditLogDetailModal
        isOpen={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        audit={selectedLog}
      />
    </div>
  );
}
