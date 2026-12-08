import React from "react";
import { Search, ChevronDown, RefreshCw, X } from "lucide-react";
import {
  ActionTooltip,
  Button,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  ViewModeSwitcher,
} from "@k2net/ui";
import {
  LinearDisplayOptionsPopover,
  type DisplayPropertiesState,
  type ViewGrouping,
  type ViewOrdering,
  type ShowClosedFilter,
} from "@/components/tasks/LinearDisplayOptionsPopover";
import { useTranslation } from "@k2net/i18n";
import { cn } from "@/lib/utils";

interface ProjectsHubToolbarProps {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  statusFilter?: string;
  setStatusFilter?: (status: string) => void;
  priorityFilter: string;
  setPriorityFilter: (priority: string) => void;
  viewMode: "table" | "timeline";
  setViewMode: (mode: "table" | "timeline") => void;
  grouping: ViewGrouping;
  setGrouping: (grouping: ViewGrouping) => void;
  ordering: ViewOrdering;
  setOrdering: (ordering: ViewOrdering) => void;
  showClosed: ShowClosedFilter;
  setShowClosed: (filter: ShowClosedFilter) => void;
  displayProperties: DisplayPropertiesState;
  onToggleDisplayProperty: (prop: keyof DisplayPropertiesState) => void;
  loading: boolean;
  refresh: () => void;
}

export const ProjectsHubToolbar: React.FC<ProjectsHubToolbarProps> = ({
  searchQuery,
  setSearchQuery,
  statusFilter: _statusFilter,
  setStatusFilter: _setStatusFilter,
  priorityFilter,
  setPriorityFilter,
  viewMode,
  setViewMode,
  grouping,
  setGrouping,
  ordering,
  setOrdering,
  showClosed,
  setShowClosed,
  displayProperties,
  onToggleDisplayProperty,
  loading,
  refresh,
}) => {
  const { t } = useTranslation();

  return (
    <div className="relative z-30 bg-background/50 backdrop-blur-sm py-2.5 shrink-0 border-b border-border/60 overflow-visible">
      <div className="flex flex-col sm:flex-row gap-2.5 items-center justify-between px-4 md:px-6">
        {/* LEFT GROUP: Search + Priority filter */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-[220px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <input
              type="text"
              placeholder={t("workspace.search_placeholder")}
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

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 text-xs border rounded-md font-medium h-7 transition-colors cursor-pointer outline-hidden",
                  priorityFilter !== "ALL"
                    ? "bg-primary/10 border-primary/40 text-primary"
                    : "bg-card border-border/80 hover:bg-muted/30 text-foreground"
                )}
              >
                <span>
                  {priorityFilter === "ALL"
                    ? t("workspace.priority_filter")
                    : priorityFilter}
                </span>
                <ChevronDown className="size-3 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="bg-popover border border-border shadow-xl rounded-xl p-1 min-w-36 z-50"
            >
              <DropdownMenuItem
                onClick={() => setPriorityFilter("ALL")}
                className={cn(
                  "text-xs py-1.5 px-2.5 rounded-lg cursor-pointer",
                  priorityFilter === "ALL" &&
                    "bg-primary/10 text-primary font-semibold"
                )}
              >
                <span>{t("tasks.priority")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setPriorityFilter("URGENT")}
                className={cn(
                  "text-xs py-1.5 px-2.5 rounded-lg cursor-pointer",
                  priorityFilter === "URGENT" &&
                    "bg-primary/10 text-primary font-semibold"
                )}
              >
                <span className="text-destructive font-semibold">
                  {t("tasks.priority_urgent")}
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setPriorityFilter("HIGH")}
                className={cn(
                  "text-xs py-1.5 px-2.5 rounded-lg cursor-pointer",
                  priorityFilter === "HIGH" &&
                    "bg-primary/10 text-primary font-semibold"
                )}
              >
                <span className="font-semibold text-foreground">
                  {t("tasks.priority_high")}
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setPriorityFilter("NORMAL")}
                className={cn(
                  "text-xs py-1.5 px-2.5 rounded-lg cursor-pointer",
                  priorityFilter === "NORMAL" &&
                    "bg-primary/10 text-primary font-semibold"
                )}
              >
                <span>{t("tasks.priority_normal")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setPriorityFilter("LOW")}
                className={cn(
                  "text-xs py-1.5 px-2.5 rounded-lg cursor-pointer",
                  priorityFilter === "LOW" &&
                    "bg-primary/10 text-primary font-semibold"
                )}
              >
                <span className="text-muted-foreground">
                  {t("tasks.priority_low")}
                </span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* RIGHT GROUP: Canonical ViewModeSwitcher + Linear Display Options + Refresh */}
        <div className="flex items-center gap-1.5 shrink-0">
          <ViewModeSwitcher
            value={viewMode === "timeline" ? "timeline" : "list"}
            onChange={(m) =>
              setViewMode(m === "timeline" ? "timeline" : "table")
            }
            modes={["list", "timeline"] as const}
            labels={{
              list: t("common.view_mode_list"),
              timeline: t("common.view_mode_timeline"),
            }}
          />

          <LinearDisplayOptionsPopover
            viewMode={viewMode === "timeline" ? "timeline" : "list"}
            onViewModeChange={(m) =>
              setViewMode(m === "timeline" ? "timeline" : "table")
            }
            grouping={grouping}
            onGroupingChange={setGrouping}
            ordering={ordering}
            onOrderingChange={setOrdering}
            showClosed={showClosed}
            onShowClosedChange={setShowClosed}
            displayProperties={displayProperties}
            onToggleDisplayProperty={onToggleDisplayProperty}
            availableViews={["list", "timeline"]}
            entityType="projects"
          />

          <ActionTooltip label={t("common.refresh")} shortcut="R">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={refresh}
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
};
