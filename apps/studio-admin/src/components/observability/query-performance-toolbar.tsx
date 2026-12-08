import { useState, useEffect } from "react";
import {
  ActionTooltip,
  Button,
  Checkbox,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  EnterpriseToolbar,
} from "@k2net/ui";
import { ChevronDown, RotateCcw } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import { type SlowQuery } from "@/hooks/useDbPerformance";
import { QueryExportMenuDropdown } from "./query-export-menu";

interface QueryPerformanceToolbarProps {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  sortBy: string;
  setSortBy: (sortBy: string) => void;
  minTotalTime: number | null;
  setMinTotalTime: (time: number | null) => void;
  selectedRoles: string[];
  setSelectedRoles: (roles: string[]) => void;
  sourceFilter: "dashboard" | "nondashboard" | "";
  setSourceFilter: (source: "dashboard" | "nondashboard" | "") => void;
  compactView: boolean;
  onToggleCompactView: () => void;
  loading: boolean;
  refresh: () => void;
  onOpenResetModal: () => void;
  slowQueries: SlowQuery[];
}

const ROLE_GROUPS = [
  {
    title: "User Access",
    roles: [
      { id: "super_admin", label: "super_admin" },
      { id: "admin", label: "admin" },
      { id: "noc", label: "noc" },
      { id: "surveyor", label: "surveyor" },
      { id: "system_support", label: "system_support" },
    ],
  },
  {
    title: "System and Services",
    roles: [
      { id: "postgres", label: "postgres" },
      { id: "keycloak", label: "keycloak" },
      { id: "ftth_backend", label: "ftth_backend" },
      { id: "gateways", label: "gateways" },
    ],
  },
  {
    title: "Custom",
    roles: [
      { id: "authenticator", label: "authenticator" },
      { id: "pgbouncer", label: "pgbouncer" },
    ],
  },
];

function TotalTimeDropdown({
  minTotalTime,
  setMinTotalTime,
}: {
  minTotalTime: number | null;
  setMinTotalTime: (t: number | null) => void;
}) {
  const [operator, setOperator] = useState<">" | "<">(">");
  const [timeValue, setTimeValue] = useState<string>(
    minTotalTime ? String(minTotalTime) : ""
  );

  useEffect(() => {
    setTimeValue(minTotalTime ? String(minTotalTime) : "");
  }, [minTotalTime]);

  const handleApply = () => {
    const val = parseFloat(timeValue);
    if (!isNaN(val) && val > 0) setMinTotalTime(val);
    else setMinTotalTime(null);
  };

  const handleClear = () => {
    setTimeValue("");
    setMinTotalTime(null);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={`inline-flex items-center gap-1.5 px-2.5 text-xs border border-border/80 bg-card hover:bg-muted/30 rounded-md font-medium h-7 transition-colors cursor-pointer outline-hidden ${
            minTotalTime !== null
              ? "text-primary border-primary/40 bg-primary/10"
              : "text-foreground"
          }`}
        >
          <span>
            {minTotalTime !== null
              ? `Total Time ${operator} ${minTotalTime}ms`
              : "Total Time"}
          </span>
          <ChevronDown className="size-3 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="bg-popover border border-border shadow-lg rounded-xl p-4 w-64 z-50"
      >
        <div className="space-y-3">
          <div>
            <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1">
              Operator
            </label>
            <select
              value={operator}
              onChange={(e) => setOperator(e.target.value as ">" | "<")}
              className="w-full px-2.5 py-1.5 text-xs border border-border bg-card text-foreground rounded-md focus:outline-none focus:ring-1 focus:ring-primary font-medium"
            >
              <option value=">">Greater than</option>
              <option value="<">Less than</option>
            </select>
          </div>
          <div>
            <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1">
              Value
            </label>
            <input
              type="number"
              placeholder="e.g. 1000"
              value={timeValue}
              onChange={(e) => setTimeValue(e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-border bg-card text-foreground placeholder:text-muted-foreground rounded-md focus:outline-none focus:ring-1 focus:ring-primary font-mono"
            />
            <p className="text-[10px] text-muted-foreground mt-1">Min: 0 ms</p>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-border/60">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleClear}
              className="h-7 text-xs px-2.5"
            >
              Clear
            </Button>
            <Button
              size="sm"
              onClick={handleApply}
              className="h-7 text-xs px-3 font-medium"
            >
              Apply
            </Button>
          </div>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RolesFilterDropdown({
  selectedRoles,
  setSelectedRoles,
}: {
  selectedRoles: string[];
  setSelectedRoles: (roles: string[]) => void;
}) {
  const [tempRoles, setTempRoles] = useState<string[]>(selectedRoles);

  useEffect(() => {
    setTempRoles(selectedRoles);
  }, [selectedRoles]);

  const handleToggle = (id: string) => {
    setTempRoles((prev) =>
      prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id]
    );
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={`inline-flex items-center gap-1.5 px-2.5 text-xs border border-border/80 bg-card hover:bg-muted/30 rounded-md font-medium h-7 transition-colors cursor-pointer outline-hidden ${
            selectedRoles.length > 0
              ? "text-primary border-primary/40 bg-primary/10"
              : "text-foreground"
          }`}
        >
          <span>
            {selectedRoles.length > 0
              ? `Roles (${selectedRoles.length})`
              : "Roles"}
          </span>
          <ChevronDown className="size-3 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="bg-popover border border-border shadow-lg rounded-xl p-4 w-64 z-50"
      >
        <div>
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">
            Select roles
          </p>
          <div className="space-y-4 max-h-64 overflow-y-auto custom-scrollbar-thin pr-1">
            {ROLE_GROUPS.map((group) => (
              <div key={group.title} className="space-y-1.5">
                <p className="text-[10px] font-bold text-muted-foreground/80 uppercase tracking-wider px-1">
                  {group.title}
                </p>
                <div className="space-y-1">
                  {group.roles.map((role) => (
                    <label
                      key={role.id}
                      className="flex items-center gap-2.5 text-xs font-mono text-foreground hover:bg-muted/30 p-1.5 rounded-md cursor-pointer transition-colors"
                    >
                      <Checkbox
                        checked={tempRoles.includes(role.id)}
                        onCheckedChange={() => handleToggle(role.id)}
                      />
                      <span>{role.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between pt-3 mt-2 border-t border-border/60">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setTempRoles([]);
                setSelectedRoles([]);
              }}
              className="h-7 text-xs px-2.5"
            >
              Clear
            </Button>
            <Button
              size="sm"
              onClick={() => setSelectedRoles(tempRoles)}
              className="h-7 text-xs px-3 font-medium"
            >
              Save
            </Button>
          </div>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SourceFilterDropdown({
  sourceFilter,
  setSourceFilter,
}: {
  sourceFilter: "dashboard" | "nondashboard" | "";
  setSourceFilter: (s: "dashboard" | "nondashboard" | "") => void;
}) {
  const [tempSource, setTempSource] = useState<"dashboard" | "nondashboard" | "">(
    sourceFilter
  );

  useEffect(() => {
    setTempSource(sourceFilter);
  }, [sourceFilter]);

  const handleToggle = (source: "dashboard" | "nondashboard") => {
    setTempSource((prev) => (prev === source ? "" : source));
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={`inline-flex items-center gap-1.5 px-2.5 text-xs border border-border/80 bg-card hover:bg-muted/30 rounded-md font-medium h-7 transition-colors cursor-pointer outline-hidden ${
            sourceFilter
              ? "text-primary border-primary/40 bg-primary/10"
              : "text-foreground"
          }`}
        >
          <span>
            {sourceFilter
              ? sourceFilter === "dashboard"
                ? "Dashboard & Portal"
                : "System & Utility"
              : "Source"}
          </span>
          <ChevronDown className="size-3 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="bg-popover border border-border shadow-lg rounded-xl p-4 w-60 z-50"
      >
        <div>
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">
            Select query source
          </p>
          <div className="space-y-2">
            <label className="flex items-center gap-2.5 text-xs text-foreground hover:bg-muted/30 p-1.5 rounded-md cursor-pointer transition-colors">
              <Checkbox
                checked={tempSource === "dashboard"}
                onCheckedChange={() => handleToggle("dashboard")}
              />
              <div className="flex flex-col">
                <span className="font-semibold text-xs">
                  Dashboard &amp; Portal Queries
                </span>
                <span className="text-[10px] text-muted-foreground">
                  K2NET GIS application tables &amp; core features
                </span>
              </div>
            </label>
            <label className="flex items-center gap-2.5 text-xs text-foreground hover:bg-muted/30 p-1.5 rounded-md cursor-pointer transition-colors">
              <Checkbox
                checked={tempSource === "nondashboard"}
                onCheckedChange={() => handleToggle("nondashboard")}
              />
              <div className="flex flex-col">
                <span className="font-semibold text-xs">
                  System Utility &amp; Background
                </span>
                <span className="text-[10px] text-muted-foreground">
                  pg_stat, keycloak internals, and system tables
                </span>
              </div>
            </label>
          </div>
          <div className="flex items-center justify-between pt-3 mt-3 border-t border-border/60">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setTempSource("");
                setSourceFilter("");
              }}
              className="h-7 text-xs px-2.5"
            >
              Clear
            </Button>
            <Button
              size="sm"
              onClick={() => setSourceFilter(tempSource)}
              className="h-7 text-xs px-3 font-medium"
            >
              Apply
            </Button>
          </div>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function QueryPerformanceToolbar({
  searchQuery,
  setSearchQuery,
  sortBy,
  setSortBy,
  minTotalTime,
  setMinTotalTime,
  selectedRoles,
  setSelectedRoles,
  sourceFilter,
  setSourceFilter,
  compactView,
  onToggleCompactView,
  loading,
  refresh,
  onOpenResetModal,
  slowQueries,
}: QueryPerformanceToolbarProps) {
  const { t } = useTranslation();

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      minTotalTime !== null ||
      selectedRoles.length > 0 ||
      sourceFilter
  );

  const handleResetFilters = () => {
    setSearchQuery("");
    setMinTotalTime(null);
    setSelectedRoles([]);
    setSourceFilter("");
  };

  return (
    <EnterpriseToolbar
      searchValue={searchQuery}
      onSearchChange={setSearchQuery}
      searchPlaceholder={t("observability.query_perf_search_placeholder")}
      clearSearchLabel={t("common.clear_search")}
      hasActiveFilters={hasActiveFilters}
      onResetFilters={handleResetFilters}
      resetLabel={t("common.reset")}
      compactView={compactView}
      onToggleCompactView={onToggleCompactView}
      compactViewLabel={
        compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
      }
      onRefresh={refresh}
      isRefreshing={loading}
      refreshLabel={t("observability.query_perf_refresh")}
      filters={
        <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 px-2.5 text-xs border border-border/80 bg-card hover:bg-muted/30 text-foreground rounded-md font-medium h-7 transition-colors cursor-pointer outline-hidden"
              >
                <span>
                  {sortBy === "calls" ? "Calls: High to Low" : "Calls"}
                </span>
                <ChevronDown className="size-3 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="bg-popover border border-border shadow-md rounded-md p-1 w-48 z-50"
            >
              <DropdownMenuItem
                onClick={() => setSortBy("calls")}
                className="text-xs py-1.5 px-2.5 rounded-md cursor-pointer hover:bg-muted/50 text-foreground"
              >
                Calls: High to Low
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setSortBy("total_time")}
                className="text-xs py-1.5 px-2.5 rounded-md cursor-pointer hover:bg-muted/50 text-foreground"
              >
                Default (Total Time)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <TotalTimeDropdown
            minTotalTime={minTotalTime}
            setMinTotalTime={setMinTotalTime}
          />
          <RolesFilterDropdown
            selectedRoles={selectedRoles}
            setSelectedRoles={setSelectedRoles}
          />
          <SourceFilterDropdown
            sourceFilter={sourceFilter}
            setSourceFilter={setSourceFilter}
          />
        </>
      }
      secondaryActions={
        <ActionTooltip label={t("observability.query_perf_reset_stats")}>
          <Button
            variant="outline"
            size="sm"
            onClick={onOpenResetModal}
            className="h-7 px-2 border-border/80 bg-card hover:bg-accent text-muted-foreground hover:text-foreground cursor-pointer"
            aria-label={t("observability.query_perf_reset_stats")}
          >
            <RotateCcw className="size-3.5" />
          </Button>
        </ActionTooltip>
      }
      primaryAction={<QueryExportMenuDropdown slowQueries={slowQueries} />}
    />
  );
}
