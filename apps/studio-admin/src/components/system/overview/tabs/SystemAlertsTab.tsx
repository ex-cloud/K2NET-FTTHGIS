import { useMemo, useState } from "react";
import { useRouter } from "@/lib/navigation-compat";
import { cn } from "@/lib/utils";
import { useTranslation } from "@k2net/i18n";
import {
  Button,
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from "@k2net/ui";
import {
  CheckCircle2,
  Database,
  Globe,
  ShieldCheck,
  Server,
  RotateCcw,
  FolderKanban,
} from "lucide-react";
import type { SystemAlertItem } from "../recent-operations-types";
import type { FilterPillOption } from "../use-overview-table-controls";
import { OverviewTabToolbar } from "../OverviewTabToolbar";
import { SystemAlertContextMenu } from "../OverviewContextMenu";

interface SystemAlertsTabProps {
  items: SystemAlertItem[];
  loading: boolean;
}

function getSeverityMeta(severity: string) {
  const s = (severity ?? "").toLowerCase();
  if (s === "critical")
    return {
      emoji: "🔴",
      label: "CRITICAL",
      badge: "border-rose-500/40 bg-rose-500/15 text-rose-400",
      dot: "bg-rose-500",
    };
  if (s === "warning")
    return {
      emoji: "🟡",
      label: "WARNING",
      badge: "border-amber-500/40 bg-amber-500/15 text-amber-400",
      dot: "bg-amber-400",
    };
  return {
    emoji: "🔵",
    label: "INFO",
    badge: "border-sky-500/30 bg-sky-500/15 text-sky-400",
    dot: "bg-sky-400",
  };
}

function HealthPill({
  label,
  icon: Icon,
  ok,
}: {
  label: string;
  icon: typeof Server;
  ok: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-mono font-medium",
        ok
          ? "border-primary/20 bg-primary/8 text-primary"
          : "border-rose-500/25 bg-rose-500/8 text-rose-400"
      )}
    >
      <Icon className="size-3" />
      <span>{label}</span>
      <span>{ok ? "✅" : "❌"}</span>
    </div>
  );
}

export function SystemAlertsTab({ items, loading }: SystemAlertsTabProps) {
  const router = useRouter();
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState("ALL");

  const filterOptions = useMemo<FilterPillOption[]>(() => {
    const criticalCount = items.filter((a) => (a.severity ?? "").toLowerCase() === "critical").length;
    const warningCount = items.filter((a) => (a.severity ?? "").toLowerCase() === "warning").length;
    const infoCount = items.filter((a) => (a.severity ?? "").toLowerCase() === "info").length;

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
      const s = (item.severity ?? "").toUpperCase();
      if (activeFilter === "CRITICAL" && s !== "CRITICAL") return false;
      if (activeFilter === "WARNING" && s !== "WARNING" && s !== "WARN") return false;
      if (activeFilter === "INFO" && s !== "INFO") return false;
      if (!q) return true;
      return (
        (item.title ?? "").toLowerCase().includes(q) ||
        (item.service ?? "").toLowerCase().includes(q) ||
        (item.message ?? "").toLowerCase().includes(q) ||
        (item.severity ?? "").toLowerCase().includes(q) ||
        (item.triggerTime ?? "").toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, activeFilter]);

  const resetFilters = () => {
    setSearchQuery("");
    setActiveFilter("ALL");
  };

  const columns = useMemo<ColumnDef<SystemAlertItem, unknown>[]>(
    () => [
      {
        accessorKey: "severity",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={t("observability.col_severity")}
            className="justify-center"
          />
        ),
        cell: ({ row }) => {
          const meta = getSeverityMeta(row.original.severity);
          return (
            <div className="text-center whitespace-nowrap">
              <span
                className={cn(
                  "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold border",
                  meta.badge
                )}
              >
                <span>{meta.emoji}</span>
                <span>{meta.label}</span>
              </span>
            </div>
          );
        },
      },
      {
        accessorKey: "service",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("observability.col_target_service")} />
        ),
        cell: ({ row }) => (
          <span className="font-semibold text-foreground block truncate max-w-[200px] group-hover:text-primary transition-colors">
            {row.original.service}
          </span>
        ),
      },
      {
        accessorKey: "title",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("observability.col_alert_desc")} />
        ),
        cell: ({ row }) => {
          const alert = row.original;
          return (
            <div>
              <span className="font-medium text-foreground block truncate max-w-[300px]">
                {alert.title}
              </span>
              <span
                className="text-[10px] text-muted-foreground block truncate max-w-[320px] mt-0.5"
                title={alert.message}
              >
                {alert.message}
              </span>
            </div>
          );
        },
      },
      {
        accessorKey: "triggerTime",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title={t("observability.col_time_status")} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-muted-foreground font-medium whitespace-nowrap">
            {row.original.triggerTime || "Active"}
          </span>
        ),
      },
    ],
    [t]
  );

  if (!loading && items.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card/40 p-8 text-center space-y-4">
        <div className="flex justify-center">
          <div className="p-3 rounded-full bg-primary/10 border border-primary/20 text-primary">
            <CheckCircle2 className="size-6" />
          </div>
        </div>
        <div>
          <h4 className="text-sm font-semibold text-foreground">
            {t("observability.all_services_normal")}
          </h4>
          <p className="text-[11px] text-muted-foreground mt-1 max-w-sm mx-auto">
            {t("observability.all_services_normal_desc")}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <HealthPill label="Kong API Gateway" icon={Globe} ok={true} />
          <HealthPill label="PostgreSQL & Martin" icon={Database} ok={true} />
          <HealthPill label="Keycloak IAM" icon={ShieldCheck} ok={true} />
          <HealthPill label="Go Microservices" icon={Server} ok={true} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <OverviewTabToolbar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder={t("observability.search_alerts_placeholder")}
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
        skeletonRowCount={4}
        density="compact"
        stickyHeader
        showPagination
        pageSize={10}
        initialSorting={[{ id: "severity", desc: true }]}
        onRowClick={(alert) => router.push(alert.actionUrl || "/observability/overview")}
        renderRow={(alert, rowEl) => (
          <SystemAlertContextMenu item={alert}>{rowEl}</SystemAlertContextMenu>
        )}
        emptyState={{
          icon: <FolderKanban className="size-8 text-muted-foreground/40" />,
          title:
            activeFilter !== "ALL"
              ? t("observability.no_alerts_with_status", { status: activeFilter })
              : t("observability.no_alerts_match_filter"),
          description: searchQuery
            ? t("observability.no_alerts_match_query", { query: searchQuery })
            : t("observability.all_systems_normal_tol"),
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
    </div>
  );
}
