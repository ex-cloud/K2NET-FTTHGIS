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
import { ChevronDown, RotateCcw, ArrowUpDown } from "lucide-react";
import { useTranslation } from "@k2net/i18n";
import {
  type SlowQuery,
  type QuerySortBy,
  type QueryPreset,
} from "@/hooks/useDbPerformance";
import { QueryExportMenuDropdown } from "./query-export-menu";

interface QueryPerformanceToolbarProps {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  sortBy: QuerySortBy;
  setSortBy: (sortBy: QuerySortBy) => void;
  minTotalTime: number | null;
  setMinTotalTime: (time: number | null) => void;
  selectedRoles: string[];
  setSelectedRoles: (roles: string[]) => void;
  availableRoles: string[];
  sourceFilter: "dashboard" | "nondashboard" | "";
  setSourceFilter: (source: "dashboard" | "nondashboard" | "") => void;
  preset: QueryPreset;
  setPreset: (preset: QueryPreset) => void;
  includeSystem: boolean;
  setIncludeSystem: (include: boolean) => void;
  compactView: boolean;
  onToggleCompactView: () => void;
  loading: boolean;
  refresh: () => void;
  onOpenResetModal: () => void;
  slowQueries: SlowQuery[];
}

const SORT_OPTIONS: Array<{ value: QuerySortBy; labelKey: string }> = [
  { value: "total_time", labelKey: "observability.query_perf_sort_total_time" },
  { value: "mean_time", labelKey: "observability.query_perf_sort_mean_time" },
  { value: "max_time", labelKey: "observability.query_perf_sort_max_time" },
  { value: "calls", labelKey: "observability.query_perf_sort_calls" },
  { value: "rows", labelKey: "observability.query_perf_sort_rows" },
  { value: "cache_hit_rate", labelKey: "observability.query_perf_sort_cache_hit" },
];

const QUICK_MIN_TIME_CHIPS = [100, 500, 1000];

function MinTotalTimeDropdown({
  minTotalTime,
  setMinTotalTime,
}: {
  minTotalTime: number | null;
  setMinTotalTime: (t: number | null) => void;
}) {
  const { t } = useTranslation();
  const [timeValue, setTimeValue] = useState<string>(
    minTotalTime ? String(minTotalTime) : ""
  );

  useEffect(() => {
    setTimeValue(minTotalTime ? String(minTotalTime) : "");
  }, [minTotalTime]);

  const handleApply = () => {
    const val = parseFloat(timeValue);
    if (!Number.isNaN(val) && val > 0) setMinTotalTime(val);
    else setMinTotalTime(null);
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
              ? `${t("observability.query_perf_min_total_time")} ≥ ${minTotalTime}ms`
              : t("observability.query_perf_min_total_time")}
          </span>
          <ChevronDown className="size-3 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="bg-popover border border-border shadow-lg rounded-xl p-3.5 w-64 z-50"
      >
        <div className="space-y-3">
          <div>
            <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1.5">
              {t("observability.query_perf_min_total_time")} (ms)
            </label>
            <input
              type="number"
              min={0}
              placeholder={t("observability.query_perf_min_time_placeholder")}
              value={timeValue}
              onChange={(e) => setTimeValue(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-border bg-card text-foreground placeholder:text-muted-foreground rounded-md focus:outline-none focus:ring-1 focus:ring-primary font-mono"
            />
            <p className="text-[10px] text-muted-foreground mt-1">
              {t("observability.query_perf_min_time_hint")}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {QUICK_MIN_TIME_CHIPS.map((ms) => (
              <button
                key={ms}
                type="button"
                onClick={() => {
                  setTimeValue(String(ms));
                  setMinTotalTime(ms);
                }}
                className="flex-1 h-6 rounded border border-border/70 bg-muted/30 hover:bg-muted text-[11px] font-mono text-foreground cursor-pointer transition-colors"
              >
                ≥{ms}ms
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-border/60">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setTimeValue("");
                setMinTotalTime(null);
              }}
              className="h-7 text-xs px-2.5"
            >
              {t("common.reset")}
            </Button>
            <Button
              size="sm"
              onClick={handleApply}
              className="h-7 text-xs px-3 font-medium"
            >
              {t("observability.apply")}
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
  availableRoles,
}: {
  selectedRoles: string[];
  setSelectedRoles: (roles: string[]) => void;
  availableRoles: string[];
}) {
  const { t } = useTranslation();
  const [tempRoles, setTempRoles] = useState<string[]>(selectedRoles);

  useEffect(() => {
    setTempRoles(selectedRoles);
  }, [selectedRoles]);

  const handleToggle = (roleName: string) => {
    setTempRoles((prev) =>
      prev.includes(roleName)
        ? prev.filter((r) => r !== roleName)
        : [...prev, roleName]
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
              ? `${t("observability.query_perf_roles_label")} (${selectedRoles.length})`
              : t("observability.query_perf_roles_label")}
          </span>
          <ChevronDown className="size-3 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="bg-popover border border-border shadow-lg rounded-xl p-3.5 w-60 z-50"
      >
        <div>
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">
            {t("observability.query_perf_roles_select")}
          </p>
          {availableRoles.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2">
              {t("observability.query_perf_roles_empty")}
            </p>
          ) : (
            <div className="space-y-1 max-h-56 overflow-y-auto custom-scrollbar-thin pr-1">
              {availableRoles.map((roleName) => (
                <label
                  key={roleName}
                  className="flex items-center gap-2.5 text-xs font-mono text-foreground hover:bg-muted/30 p-1.5 rounded-md cursor-pointer transition-colors"
                >
                  <Checkbox
                    checked={tempRoles.includes(roleName)}
                    onCheckedChange={() => handleToggle(roleName)}
                  />
                  <span className="truncate">{roleName}</span>
                </label>
              ))}
            </div>
          )}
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
              {t("common.reset")}
            </Button>
            <Button
              size="sm"
              onClick={() => setSelectedRoles(tempRoles)}
              className="h-7 text-xs px-3 font-medium"
            >
              {t("observability.apply")}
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
  const { t } = useTranslation();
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
            {sourceFilter === "dashboard"
              ? t("observability.query_perf_source_app")
              : sourceFilter === "nondashboard"
                ? t("observability.query_perf_source_sys")
                : t("observability.query_perf_source_label")}
          </span>
          <ChevronDown className="size-3 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="bg-popover border border-border shadow-lg rounded-xl p-3.5 w-64 z-50"
      >
        <div>
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">
            {t("observability.query_perf_source_select")}
          </p>
          <div className="space-y-2">
            <label className="flex items-start gap-2.5 text-xs text-foreground hover:bg-muted/30 p-1.5 rounded-md cursor-pointer transition-colors">
              <Checkbox
                checked={tempSource === "dashboard"}
                onCheckedChange={() => handleToggle("dashboard")}
                className="mt-0.5"
              />
              <div className="flex flex-col">
                <span className="font-semibold text-xs">
                  {t("observability.query_perf_source_app")}
                </span>
                <span className="text-[10px] text-muted-foreground">
                  {t("observability.query_perf_source_app_desc")}
                </span>
              </div>
            </label>
            <label className="flex items-start gap-2.5 text-xs text-foreground hover:bg-muted/30 p-1.5 rounded-md cursor-pointer transition-colors">
              <Checkbox
                checked={tempSource === "nondashboard"}
                onCheckedChange={() => handleToggle("nondashboard")}
                className="mt-0.5"
              />
              <div className="flex flex-col">
                <span className="font-semibold text-xs">
                  {t("observability.query_perf_source_sys")}
                </span>
                <span className="text-[10px] text-muted-foreground">
                  {t("observability.query_perf_source_sys_desc")}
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
              {t("common.reset")}
            </Button>
            <Button
              size="sm"
              onClick={() => setSourceFilter(tempSource)}
              className="h-7 text-xs px-3 font-medium"
            >
              {t("observability.apply")}
            </Button>
          </div>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const PRESET_OPTIONS: Array<{ id: QueryPreset; labelKey: string }> = [
  { id: "all", labelKey: "observability.query_perf_preset_all" },
  { id: "slow", labelKey: "observability.query_perf_preset_slow" },
  { id: "low_cache", labelKey: "observability.query_perf_preset_low_cache" },
];

/**
 * DBA quick presets (server-side minMeanTime / maxCacheHitRate) + Include System toggle.
 * Rendered on the tab row of the Query Performance page.
 */
export function QueryPresetBar({
  preset,
  setPreset,
  includeSystem,
  setIncludeSystem,
}: {
  preset: QueryPreset;
  setPreset: (preset: QueryPreset) => void;
  includeSystem: boolean;
  setIncludeSystem: (include: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="inline-flex items-center rounded-md border border-border/80 bg-card p-0.5">
        {PRESET_OPTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setPreset(item.id)}
            className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
              preset === item.id
                ? "bg-foreground text-background shadow-2xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t(item.labelKey)}
          </button>
        ))}
      </div>
      <label className="inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer select-none">
        <Checkbox
          checked={includeSystem}
          onCheckedChange={(checked) => setIncludeSystem(Boolean(checked))}
        />
        <span>{t("observability.query_perf_include_system")}</span>
      </label>
    </div>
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
  availableRoles,
  sourceFilter,
  setSourceFilter,
  preset,
  setPreset,
  includeSystem,
  setIncludeSystem,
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
      sourceFilter ||
      preset !== "all" ||
      includeSystem ||
      sortBy !== "total_time"
  );

  const handleResetFilters = () => {
    setSearchQuery("");
    setSortBy("total_time");
    setMinTotalTime(null);
    setSelectedRoles([]);
    setSourceFilter("");
    setPreset("all");
    setIncludeSystem(false);
  };

  const activeSortOption =
    SORT_OPTIONS.find((opt) => opt.value === sortBy) ?? SORT_OPTIONS[0];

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
                <ArrowUpDown className="size-3 text-muted-foreground" />
                <span>{t(activeSortOption.labelKey)}</span>
                <ChevronDown className="size-3 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="bg-popover border border-border shadow-md rounded-md p-1 w-52 z-50"
            >
              {SORT_OPTIONS.map((opt) => (
                <DropdownMenuItem
                  key={opt.value}
                  onClick={() => setSortBy(opt.value)}
                  className={`text-xs py-1.5 px-2.5 rounded-md cursor-pointer ${
                    sortBy === opt.value
                      ? "bg-accent text-accent-foreground font-semibold"
                      : "text-foreground hover:bg-muted/50"
                  }`}
                >
                  {t(opt.labelKey)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <MinTotalTimeDropdown
            minTotalTime={minTotalTime}
            setMinTotalTime={setMinTotalTime}
          />
          <RolesFilterDropdown
            selectedRoles={selectedRoles}
            setSelectedRoles={setSelectedRoles}
            availableRoles={availableRoles}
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
