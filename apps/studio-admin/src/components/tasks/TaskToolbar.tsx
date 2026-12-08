import { Search, RefreshCw, X } from "lucide-react";
import { ActionTooltip, Button, ViewModeSwitcher } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { cn } from "@/lib/utils";
import type { TaskFilterState } from "./TaskFilterMenu";
import {
  LinearDisplayOptionsPopover,
  type DisplayPropertiesState,
  type ViewGrouping,
  type ViewOrdering,
  type ShowClosedFilter,
} from "./LinearDisplayOptionsPopover";
import { TaskToolbarFilterChips } from "./TaskToolbarFilterChips";

interface TaskToolbarProps {
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  filters: TaskFilterState;
  onToggleFilter: (type: keyof TaskFilterState, value: string) => void;
  onClearFilters: () => void;
  projectsList?: string[];
  selectedProject?: string | null;
  onSelectProject?: (proj: string | null) => void;
  loading: boolean;
  onRefresh: () => void;
  viewMode: "list" | "kanban" | "timeline";
  onViewModeChange: (mode: "list" | "kanban" | "timeline") => void;
  displayProperties: DisplayPropertiesState;
  onToggleDisplayProperty: (prop: keyof DisplayPropertiesState) => void;
  grouping?: ViewGrouping;
  onGroupingChange?: (g: ViewGrouping) => void;
  ordering?: ViewOrdering;
  onOrderingChange?: (o: ViewOrdering) => void;
  showClosed?: ShowClosedFilter;
  onShowClosedChange?: (sc: ShowClosedFilter) => void;
}

export function TaskToolbar({
  searchQuery,
  setSearchQuery,
  filters,
  onToggleFilter,
  onClearFilters,
  projectsList,
  selectedProject,
  onSelectProject,
  loading,
  onRefresh,
  viewMode,
  onViewModeChange,
  displayProperties,
  onToggleDisplayProperty,
  grouping,
  onGroupingChange,
  ordering,
  onOrderingChange,
  showClosed,
  onShowClosedChange,
}: TaskToolbarProps) {
  const { t } = useTranslation();

  return (
    <div className="relative z-30 bg-background/50 backdrop-blur-sm py-2.5 shrink-0 border-b border-border/60 overflow-visible">
      <div className="flex flex-col sm:flex-row gap-2.5 items-center justify-between px-4 md:px-6">
        {/* LEFT GROUP: Search + filter chips */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-[220px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <input
              type="text"
              placeholder={t("common.search")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-7 pl-8 pr-7 text-xs rounded-md border border-border/80 bg-card text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/50 focus:border-primary transition-all"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                aria-label={t("common.clear_search")}
                onClick={() => setSearchQuery("")}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
              >
                <X className="size-3" />
              </button>
            )}
          </div>

          <TaskToolbarFilterChips
            filters={filters}
            onToggleFilter={onToggleFilter}
            onClearFilters={onClearFilters}
            projectsList={projectsList}
            selectedProject={selectedProject}
            onSelectProject={onSelectProject}
          />
        </div>

        {/* RIGHT GROUP: Canonical ViewModeSwitcher + Linear Display Options + Refresh */}
        <div className="flex items-center gap-1.5 shrink-0">
          <ViewModeSwitcher
            value={viewMode}
            onChange={onViewModeChange}
            modes={["list", "kanban", "timeline"] as const}
            labels={{
              list: t("common.view_mode_list"),
              kanban: t("common.view_mode_kanban"),
              timeline: t("common.view_mode_timeline"),
            }}
          />

          <LinearDisplayOptionsPopover
            viewMode={viewMode}
            onViewModeChange={onViewModeChange}
            grouping={grouping}
            onGroupingChange={onGroupingChange}
            ordering={ordering}
            onOrderingChange={onOrderingChange}
            showClosed={showClosed}
            onShowClosedChange={onShowClosedChange}
            displayProperties={displayProperties}
            onToggleDisplayProperty={onToggleDisplayProperty}
            availableViews={["list", "kanban", "timeline"]}
            entityType="tasks"
          />

          <ActionTooltip label={t("common.refresh")} shortcut="R">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRefresh}
              disabled={loading}
              aria-label={t("common.refresh")}
              className="h-7 px-2 border-border/80 bg-card hover:bg-accent text-muted-foreground cursor-pointer"
            >
              <RefreshCw
                className={cn("size-3.5", loading && "animate-spin text-primary")}
              />
            </Button>
          </ActionTooltip>
        </div>
      </div>
    </div>
  );
}
