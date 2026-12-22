import * as React from "react";
import {
  Button,
  LogsTableGridShell,
  LogsHistogramCore,
  LogsStatusBar,
  LogsEmptyStateCore,
  LogsLoadingStateCore,
  type LogsTableColumn,
  buildHistogramDataFromLogs,
} from "@k2net/ui";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { toast } from "sonner";
import { useTenantAudit, type UseTenantAuditOptions } from "../../hooks/useTenantAudit";
import { resolveTimeRangeBounds } from "./audit-time-utils";
import { TenantLogsFilterSidebar } from "./TenantLogsFilterSidebar";
import { TenantLogsTopHeader } from "./TenantLogsTopHeader";
import { TenantLogsRowItem } from "./TenantLogsRowItem";
import { TenantAuditDetailDrawer } from "./TenantAuditDetailDrawer";
import type { TenantAuditEvent, TenantAuditScope } from "../../types/tenant-audit";

interface TenantAuditExplorerProps {
  scope: TenantAuditScope;
  projectId?: string;
  initialCategory?: string;
  defaultSidebarCollapsed?: boolean;
  title?: string;
  description?: string;
}

interface AuditFilterCriteria {
  selectedCategories: Set<string>;
  selectedSeverities: Set<string>;
  selectedLevels: Set<string>;
  selectedMethods: Set<string>;
  pathnameFilter: string;
}

const DEFAULT_COLUMN_VISIBILITY: Record<string, boolean> = {
  date: true,
  source: true,
  status: true,
  method: true,
  pathname: true,
  message: true,
  severity: false,
  category: false,
  project: false,
};

const LOG_TABLE_COLUMNS: LogsTableColumn[] = [
  { id: "date", label: "Timestamp", width: "w-[140px]" },
  { id: "source", label: "", width: "w-[24px]" },
  { id: "status", label: "", width: "w-[44px]", withSpacer: true },
  { id: "severity", label: "Severity", width: "w-[68px]" },
  { id: "category", label: "Category", width: "w-[80px]" },
  { id: "project", label: "Project", width: "w-[88px]" },
  { id: "method", label: "Method", width: "w-[48px]" },
  { id: "pathname", label: "Path / Resource", width: "w-[200px]" },
  { id: "message", label: "Event Message & Actor", width: "flex-1 min-w-0" },
];

function matchesCategory(event: TenantAuditEvent, categories: Set<string>): boolean {
  return categories.size === 0 || categories.has(event.category);
}

function matchesSeverity(event: TenantAuditEvent, severities: Set<string>): boolean {
  if (severities.size === 0) return true;
  const raw = (event.severity || "INFO").toUpperCase();
  const norm = raw === "WARNING" ? "WARN" : raw;
  return severities.has(norm) || severities.has(raw);
}

function matchesLevel(event: TenantAuditEvent, levels: Set<string>): boolean {
  if (levels.size === 0) return true;
  const s = (event.severity || "INFO").toUpperCase();
  const isError = s === "ERROR" || s === "CRITICAL";
  const isWarn = s === "WARN" || s === "WARNING";
  const isSuccess = !isError && !isWarn;
  return (
    (levels.has("success") && isSuccess) ||
    (levels.has("warning") && isWarn) ||
    (levels.has("error") && isError)
  );
}

function matchesMethod(event: TenantAuditEvent, methods: Set<string>): boolean {
  if (methods.size === 0) return true;
  const a = (event.action || "").toUpperCase();
  let m = "RPC";
  if (a.includes("CREATE") || a.includes("REGISTER") || a.includes("ADD")) m = "POST";
  else if (a.includes("UPDATE") || a.includes("EDIT") || a.includes("CHANGE")) m = "PUT";
  else if (a.includes("DELETE") || a.includes("REVOKE") || a.includes("REMOVE")) m = "DELETE";
  else if (a.includes("GET") || a.includes("VIEW") || a.includes("READ")) m = "GET";
  return methods.has(m);
}

function matchesPathname(event: TenantAuditEvent, query: string): boolean {
  const q = query.toLowerCase().trim();
  if (!q) return true;
  const path = `${(event.resourceType || "").toLowerCase()}/${(event.resourceId || "").toLowerCase()}`;
  const resType = (event.resourceType || "").toLowerCase();
  const resId = (event.resourceId || "").toLowerCase();

  if (q.includes("*")) {
    const cleanPattern = q.replace(/\*/g, ".*");
    try {
      const reg = new RegExp(`^${cleanPattern}`, "i");
      return reg.test(path) || reg.test(resType) || reg.test(resId);
    } catch {
      // Fallback
    }
  }

  const cleanQ = q.replace(/\*$/, "");
  return (
    path.includes(cleanQ) ||
    resType.includes(cleanQ) ||
    resId.includes(cleanQ)
  );
}

function filterAuditEvents(events: TenantAuditEvent[], criteria: AuditFilterCriteria): TenantAuditEvent[] {
  return events.filter(
    (e) =>
      matchesCategory(e, criteria.selectedCategories) &&
      matchesSeverity(e, criteria.selectedSeverities) &&
      matchesLevel(e, criteria.selectedLevels) &&
      matchesMethod(e, criteria.selectedMethods) &&
      matchesPathname(e, criteria.pathnameFilter)
  );
}

function AuditStatusBarControls({
  totalElements,
  totalPages,
  currentPage,
  pageSize,
  isFetching,
  isHistoricalMode,
  autoRefreshMs,
  onChangePageSize,
  onChangePage,
}: {
  totalElements: number;
  totalPages: number;
  currentPage: number;
  pageSize: number;
  isFetching: boolean;
  isHistoricalMode: boolean;
  autoRefreshMs: number;
  onChangePageSize: (size: number) => void;
  onChangePage: (page: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2">
      {totalElements > 0 && (
        <div className="flex items-center gap-1.5">
          <div className="hidden sm:flex items-center gap-0.5 rounded border border-border/50 bg-muted/20 p-0.5">
            {[50, 100, 200].map((sz) => (
              <Button
                key={sz}
                type="button"
                size="xs"
                variant={pageSize === sz ? "default" : "ghost"}
                onClick={() => onChangePageSize(sz)}
                className="h-5 px-1.5 text-[10px] font-mono"
              >
                {sz}
              </Button>
            ))}
          </div>
          {totalPages > 1 && (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={currentPage <= 0 || isFetching}
                onClick={() => onChangePage(Math.max(0, currentPage - 1))}
                aria-label={t("security.audit_prev_page")}
                className="h-5 px-1.5 text-[10px]"
              >
                <ChevronLeft className="size-3" />
              </Button>
              <span className="text-[10px] font-mono text-muted-foreground px-1 whitespace-nowrap">
                {t("security.audit_page_info", {
                  current: currentPage + 1,
                  total: totalPages,
                })}
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={currentPage + 1 >= totalPages || isFetching}
                onClick={() => onChangePage(Math.min(totalPages - 1, currentPage + 1))}
                aria-label={t("security.audit_next_page")}
                className="h-5 px-1.5 text-[10px]"
              >
                <ChevronRight className="size-3" />
              </Button>
            </div>
          )}
        </div>
      )}
      {isHistoricalMode ? (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-muted/40 text-muted-foreground border border-border/40 font-sans font-medium text-[10px]">
          <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/60" />
          <span>Forensic Mode</span>
        </span>
      ) : autoRefreshMs === 0 ? (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-muted/40 text-muted-foreground border border-border/40 font-sans font-medium text-[10px]">
          <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/50" />
          <span>Stream Paused</span>
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-primary/10 text-primary border border-primary/30 font-sans font-medium text-[10px]">
          <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
          <span>Live Tail Mode</span>
        </span>
      )}
    </div>
  );
}

export function TenantAuditExplorer({
  scope,
  projectId,
  initialCategory,
  defaultSidebarCollapsed = false,
}: TenantAuditExplorerProps) {
  const { t } = useTranslation();
  const initialTimeRange = React.useMemo(() => {
    if (typeof window === "undefined") return "24h";
    const dateParam = new URLSearchParams(window.location.search).get("date")?.trim();
    if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      return `custom:${dateParam}T00:00:00.000Z_${dateParam}T23:59:59.999Z`;
    }
    return "24h";
  }, []);

  const [autoRefreshMs, setAutoRefreshMs] = React.useState<number>(30000);
  const [selectedEvent, setSelectedEvent] = React.useState<TenantAuditEvent | null>(null);
  const [timeRange, setTimeRange] = React.useState<string>(initialTimeRange);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = React.useState<boolean>(defaultSidebarCollapsed);
  const [showHistogram, setShowHistogram] = React.useState<boolean>(true);
  const [columnVisibility, setColumnVisibility] = React.useState<Record<string, boolean>>(DEFAULT_COLUMN_VISIBILITY);
  const [selectedRowIds, setSelectedRowIds] = React.useState<Set<string>>(new Set());
  const [selectedSeverities, setSelectedSeverities] = React.useState<Set<string>>(new Set());
  const [selectedCategories, setSelectedCategories] = React.useState<Set<string>>(
    initialCategory ? new Set([initialCategory]) : new Set()
  );
  const [selectedLevels, setSelectedLevels] = React.useState<Set<string>>(new Set());
  const [selectedMethods, setSelectedMethods] = React.useState<Set<string>>(new Set());
  const [pathnameFilter, setPathnameFilter] = React.useState<string>("");
  const [activePreset, setActivePreset] = React.useState<string | null>(null);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  const auditOptions: UseTenantAuditOptions = React.useMemo(
    () => ({
      scope,
      projectId,
      initialCategory,
      timeRange,
      autoRefreshInterval: autoRefreshMs,
    }),
    [scope, projectId, initialCategory, timeRange, autoRefreshMs]
  );

  const {
    events,
    stats,
    isLoading,
    isFetching,
    totalElements,
    totalPages,
    currentPage,
    pageSize,
    filters,
    setFilters,
    setPage,
    resetFilters,
    refetch,
    exportCsv,
  } = useTenantAudit(auditOptions);

  const syncServerFacets = React.useCallback(
    (nextCats: Set<string>, nextSevs: Set<string>) => {
      setFilters((prev) => ({
        ...prev,
        category: nextCats.size > 0 ? Array.from(nextCats).join(",") : "ALL",
        severity: nextSevs.size > 0 ? Array.from(nextSevs).join(",") : "ALL",
        page: 0,
      }));
    },
    [setFilters]
  );

  const handleToggleSeverity = (sev: string) => {
    setActivePreset(null);
    setSelectedSeverities((prev) => {
      const next = new Set(prev);
      if (next.has(sev)) next.delete(sev);
      else next.add(sev);
      syncServerFacets(selectedCategories, next);
      return next;
    });
  };

  const handleToggleCategory = (cat: string) => {
    setActivePreset(null);
    setSelectedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      syncServerFacets(next, selectedSeverities);
      return next;
    });
  };

  const handleToggleLevel = (lvl: string) => {
    setSelectedLevels((prev) => {
      const next = new Set(prev);
      if (next.has(lvl)) next.delete(lvl);
      else next.add(lvl);
      return next;
    });
  };

  const handleToggleMethod = (m: string) => {
    setSelectedMethods((prev) => {
      const next = new Set(prev);
      if (next.has(m)) next.delete(m);
      else next.add(m);
      return next;
    });
  };

  const applyPresetSelection = (cats: string[], sevs: string[], search = "") => {
    const nextCats = new Set(cats);
    const nextSevs = new Set(sevs);
    setSelectedCategories(nextCats);
    setSelectedSeverities(nextSevs);
    setFilters((prev) => ({
      ...prev,
      category: nextCats.size > 0 ? Array.from(nextCats).join(",") : "ALL",
      severity: nextSevs.size > 0 ? Array.from(nextSevs).join(",") : "ALL",
      search,
      page: 0,
    }));
  };

  const handleApplyPreset = (presetKey: string) => {
    setActivePreset(presetKey);
    const presetsMap: Record<string, () => void> = {
      critical: () => applyPresetSelection([], ["CRITICAL", "ERROR"]),
      siem: () => applyPresetSelection(["API_INTEGRATION"], [], "SECURITY_SIEM_"),
      auth: () => applyPresetSelection(["SECURITY"], [], "AUTH_"),
      impersonation: () => applyPresetSelection(["IMPERSONATION"], []),
      iam: () => applyPresetSelection(["IAM"], []),
      mfa: () => applyPresetSelection(["SECURITY"], []),
      billing: () => applyPresetSelection(["BILLING"], []),
      topology: () => applyPresetSelection(["GIS_NODE"], []),
      fiber: () => applyPresetSelection(["GIS_CABLE", "FIBER_SPLICING"], []),
      customer: () => applyPresetSelection(["CUSTOMER_HOMEPASS"], []),
      tasks: () => applyPresetSelection(["FIELD_TASK"], []),
    };
    presetsMap[presetKey]?.();
  };

  const handleResetAll = () => {
    setSelectedSeverities(new Set());
    setSelectedCategories(new Set());
    setSelectedLevels(new Set());
    setSelectedMethods(new Set());
    setPathnameFilter("");
    setActivePreset(null);
    setTimeRange("24h");
    resetFilters();
  };

  const handleTimeRangeChange = (val: string) => {
    setTimeRange(val);
    const bounds = resolveTimeRangeBounds(val);
    setFilters((prev) => ({
      ...prev,
      dateRange: bounds.to ? { from: bounds.from, to: bounds.to } : {},
      page: 0,
    }));
  };

  const handleToggleSelectRow = (id: string) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const filteredEvents = React.useMemo(() => {
    return filterAuditEvents(events, {
      selectedCategories,
      selectedSeverities,
      selectedLevels,
      selectedMethods,
      pathnameFilter,
    });
  }, [events, selectedCategories, selectedSeverities, selectedLevels, selectedMethods, pathnameFilter]);

  const isAllSelected = filteredEvents.length > 0 && selectedRowIds.size === filteredEvents.length;
  const isSomeSelected = selectedRowIds.size > 0 && selectedRowIds.size < filteredEvents.length;

  const handleToggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedRowIds(new Set());
    } else {
      setSelectedRowIds(new Set(filteredEvents.map((e) => e.id)));
    }
  };

  const handleCopyLog = (event: TenantAuditEvent, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(JSON.stringify(event, null, 2));
    setCopiedId(event.id);
    toast.success(t("security.audit_copy_payload_success") || "Log copied to clipboard");
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleCopySelected = () => {
    const selectedEvents = filteredEvents.filter((e) => selectedRowIds.has(e.id));
    if (selectedEvents.length === 0) return;
    navigator.clipboard.writeText(JSON.stringify(selectedEvents, null, 2));
    toast.success(`Copied ${selectedEvents.length} selected audit events to clipboard.`);
  };

  const handleExportJson = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(filteredEvents, null, 2));
    const a = document.createElement("a");
    a.setAttribute("href", dataStr);
    a.setAttribute("download", `k2net-tenant-audit-${scope.toLowerCase()}-${Date.now()}.json`);
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast.success(`Exported ${filteredEvents.length} audit events to JSON.`);
  };

  const histogramBuckets = React.useMemo(() => {
    const rawForHistogram = filteredEvents.map((e) => ({
      timestamp: e.occurredAt,
      severity: e.severity,
      status: e.severity === "ERROR" || e.severity === "CRITICAL" ? 500 : 200,
    }));
    return buildHistogramDataFromLogs(rawForHistogram, timeRange);
  }, [filteredEvents, timeRange]);

  const isHistoricalMode = React.useMemo(
    () => resolveTimeRangeBounds(timeRange).isHistorical,
    [timeRange]
  );
  const selectedEventIndex = selectedEvent ? filteredEvents.findIndex((e) => e.id === selectedEvent.id) : -1;
  const hasPrevLog = selectedEventIndex > 0;
  const hasNextLog = selectedEventIndex >= 0 && selectedEventIndex < filteredEvents.length - 1;

  const handlePrevLog = () => {
    if (hasPrevLog) setSelectedEvent(filteredEvents[selectedEventIndex - 1]);
  };

  const handleNextLog = () => {
    if (hasNextLog) setSelectedEvent(filteredEvents[selectedEventIndex + 1]);
  };

  return (
    <div className="flex h-full w-full bg-background font-mono text-xs overflow-hidden select-none">
      {/* 1. Left Secondary Sidebar (Collapsible Filter Pane) */}
      <TenantLogsFilterSidebar
        scope={scope}
        projectId={projectId}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        timeRange={timeRange}
        onTimeRangeChange={handleTimeRangeChange}
        selectedSeverities={selectedSeverities}
        onToggleSeverity={handleToggleSeverity}
        selectedCategories={selectedCategories}
        onToggleCategory={handleToggleCategory}
        selectedLevels={selectedLevels}
        onToggleLevel={handleToggleLevel}
        selectedMethods={selectedMethods}
        onToggleMethod={handleToggleMethod}
        pathnameFilter={pathnameFilter}
        onPathnameFilterChange={setPathnameFilter}
        stats={stats}
        onResetAll={handleResetAll}
        onApplyPreset={handleApplyPreset}
        activePreset={activePreset}
      />

      {/* 2. Main Log Stream Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Header Toolbar */}
        <TenantLogsTopHeader
          scope={scope}
          searchQuery={filters.search}
          onSearchChange={(q) => setFilters((prev) => ({ ...prev, search: q, page: 0 }))}
          timeRange={timeRange}
          onTimeRangeChange={handleTimeRangeChange}
          isSidebarCollapsed={isSidebarCollapsed}
          onToggleSidebar={() => setIsSidebarCollapsed((prev) => !prev)}
          showHistogram={showHistogram}
          onToggleHistogram={() => setShowHistogram(!showHistogram)}
          onRefresh={refetch}
          isFetching={isFetching}
          autoRefreshMs={autoRefreshMs}
          onAutoRefreshChange={setAutoRefreshMs}
          onExportCsv={exportCsv}
          onExportJson={handleExportJson}
          columnVisibility={columnVisibility}
          onColumnVisibilityChange={setColumnVisibility}
          selectedCategories={selectedCategories}
          onToggleCategory={handleToggleCategory}
          selectedSeverities={selectedSeverities}
          onToggleSeverity={handleToggleSeverity}
          selectedLevels={selectedLevels}
          onToggleLevel={handleToggleLevel}
          selectedMethods={selectedMethods}
          onToggleMethod={handleToggleMethod}
          pathnameFilter={pathnameFilter}
          onPathnameFilterChange={setPathnameFilter}
          actorFilter={filters.actorId}
          onActorFilterChange={(actor) =>
            setFilters((prev) => ({ ...prev, actorId: actor, page: 0 }))
          }
        />

        {/* Interactive Histogram Chart across the top */}
        {showHistogram && (
          <div className="bg-muted/20 border-b border-border/40 shrink-0">
            <LogsHistogramCore
              data={histogramBuckets}
              onSelectRange={(startIso, endIso) => {
                setTimeRange(`custom:${startIso}_${endIso}`);
                setFilters((prev) => ({
                  ...prev,
                  dateRange: { from: new Date(startIso), to: new Date(endIso) },
                  page: 0,
                }));
              }}
            />
          </div>
        )}

        {/* High-density Log Table & Drawer Workspace (Relative Anchor) */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
          <LogsTableGridShell
            columns={LOG_TABLE_COLUMNS}
            columnVisibility={columnVisibility}
            isAllSelected={isAllSelected}
            isSomeSelected={isSomeSelected}
            onToggleSelectAll={handleToggleSelectAll}
            className="flex-1 min-h-0 bg-card/40 border-none rounded-none overflow-hidden"
            statusBar={
              <LogsStatusBar
                isLivePaused={autoRefreshMs === 0}
                isHistoricalMode={isHistoricalMode}
                filteredCount={filteredEvents.length}
                totalCount={totalElements}
                selectedCount={selectedRowIds.size}
                onClearSelection={() => setSelectedRowIds(new Set())}
                onCopySelected={handleCopySelected}
                rightSlot={
                  <AuditStatusBarControls
                    totalElements={totalElements}
                    totalPages={totalPages}
                    currentPage={currentPage}
                    pageSize={pageSize}
                    isFetching={isFetching}
                    isHistoricalMode={isHistoricalMode}
                    autoRefreshMs={autoRefreshMs}
                    onChangePageSize={(sz) =>
                      setFilters((prev) => ({ ...prev, pageSize: sz, page: 0 }))
                    }
                    onChangePage={setPage}
                  />
                }
              />
            }
          >
            {isLoading ? (
              <LogsLoadingStateCore
                title={t("security.audit_loading_logs") || "Loading tenant audit partition records..."}
                description={t("security.audit_loading_desc") || "Executing partitioned range query against PostgreSQL 17..."}
              />
            ) : filteredEvents.length > 0 ? (
              <div className="divide-y divide-border/20">
                {filteredEvents.map((event) => (
                  <TenantLogsRowItem
                    key={event.id}
                    event={event}
                    scope={scope}
                    isSelected={selectedEvent?.id === event.id}
                    isRowSelected={selectedRowIds.has(event.id)}
                    onToggleSelectRow={handleToggleSelectRow}
                    visibleCols={columnVisibility}
                    copiedId={copiedId}
                    onSelect={() => setSelectedEvent(selectedEvent?.id === event.id ? null : event)}
                    onCopyLog={handleCopyLog}
                  />
                ))}
              </div>
            ) : (
              <LogsEmptyStateCore
                title={t("security.audit_empty_title") || "No matching events"}
                description={t("security.audit_empty_desc")}
                totalBufferCount={totalElements}
                onResetFilters={handleResetAll}
                onSetTimeRange={handleTimeRangeChange}
              />
            )}
          </LogsTableGridShell>

          {/* Forensic Detail Slide-Over Drawer */}
          {selectedEvent && (
            <TenantAuditDetailDrawer
              event={selectedEvent}
              open={!!selectedEvent}
              onClose={() => setSelectedEvent(null)}
              currentIndex={selectedEventIndex >= 0 ? selectedEventIndex : undefined}
              totalLogsCount={filteredEvents.length}
              onPrevLog={handlePrevLog}
              onNextLog={handleNextLog}
              hasPrevLog={hasPrevLog}
              hasNextLog={hasNextLog}
            />
          )}
        </div>
      </div>
    </div>
  );
}
