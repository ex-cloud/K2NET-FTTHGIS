import * as React from "react";
import { Layers, RefreshCw, Search, X } from "lucide-react";
import { Button } from "../button";
import { ActionTooltip } from "../tooltip";
import { cn } from "../../utils";
import { ViewModeSwitcher } from "./view-mode-switcher";
import type { EnterpriseViewMode } from "./use-view-mode";

export interface EnterpriseToolbarProps<
  T extends EnterpriseViewMode = EnterpriseViewMode,
> {
  // Zone 1: Left (Search + Filters + Reset)
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  searchShortcutHint?: string;
  searchInputId?: string;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  searchWidthClassName?: string;
  clearSearchLabel?: string;
  filters?: React.ReactNode;
  hasActiveFilters?: boolean;
  onResetFilters?: () => void;
  resetLabel?: string;

  // Zone 2: Center-Right (Compact KPI Toggle + View Switcher + Extra View Controls)
  compactView?: boolean;
  onToggleCompactView?: () => void;
  compactViewLabel?: string;
  compactViewShortcut?: string;
  viewMode?: T;
  onViewModeChange?: (mode: T) => void;
  viewModes?: readonly T[];
  viewModeLabels?: Partial<Record<EnterpriseViewMode, string>>;
  viewModeShortcuts?: Partial<Record<EnterpriseViewMode, string>>;
  extraViewControls?: React.ReactNode;

  // Zone 3: Right (Refresh + Secondary & Primary Actions)
  onRefresh?: () => void;
  isRefreshing?: boolean;
  refreshLabel?: string;
  refreshShortcut?: string;
  secondaryActions?: React.ReactNode;
  primaryAction?: React.ReactNode;

  className?: string;
}

/**
 * EnterpriseToolbar
 * Canonical 3-zone toolbar for EnterpriseDataShell & EnterpriseCommandCenterShell (ADR-0037).
 * Strictly enforces h-7 / size="sm" control anatomy with size-3.5 icons and semantic tokens.
 */
export function EnterpriseToolbar<
  T extends EnterpriseViewMode = EnterpriseViewMode,
>({
  searchValue,
  onSearchChange,
  searchPlaceholder = "Search...",
  searchShortcutHint,
  searchInputId,
  searchInputRef,
  searchWidthClassName = "w-full sm:w-[260px]",
  clearSearchLabel = "Clear search",
  filters,
  hasActiveFilters = false,
  onResetFilters,
  resetLabel = "Reset",
  compactView = false,
  onToggleCompactView,
  compactViewLabel = "Toggle KPI Strip",
  compactViewShortcut = "Alt+V",
  viewMode,
  onViewModeChange,
  viewModes,
  viewModeLabels,
  viewModeShortcuts,
  extraViewControls,
  onRefresh,
  isRefreshing = false,
  refreshLabel = "Refresh",
  refreshShortcut = "R",
  secondaryActions,
  primaryAction,
  className,
}: EnterpriseToolbarProps<T>) {
  const showSearch = typeof onSearchChange === "function";
  const showViewSwitcher =
    Boolean(viewMode) &&
    typeof onViewModeChange === "function" &&
    Boolean(viewModes && viewModes.length > 1);

  const hasRightZone = Boolean(
    onToggleCompactView ||
      showViewSwitcher ||
      extraViewControls ||
      onRefresh ||
      secondaryActions ||
      primaryAction
  );

  return (
    <div
      className={cn(
        "flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between w-full",
        className
      )}
    >
      {/* Zone 1: Left — Search, Filters & Auto-Reset */}
      <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
        {showSearch && (
          <div className={cn("relative", searchWidthClassName)}>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <input
              ref={searchInputRef}
              id={searchInputId}
              type="text"
              placeholder={searchPlaceholder}
              value={searchValue ?? ""}
              onChange={(e) => onSearchChange(e.target.value)}
              className="w-full h-7 pl-8 pr-7 text-xs rounded-md border border-border/80 bg-card text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/50 focus:border-primary transition-all"
            />
            {searchValue && searchValue.length > 0 ? (
              <button
                type="button"
                aria-label={clearSearchLabel}
                onClick={() => onSearchChange("")}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
              >
                <X className="size-3" />
              </button>
            ) : searchShortcutHint ? (
              <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 px-1 text-[9px] font-mono text-muted-foreground/60 rounded bg-muted border border-border/60">
                {searchShortcutHint}
              </kbd>
            ) : null}
          </div>
        )}

        {filters}

        {hasActiveFilters && onResetFilters && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onResetFilters}
            className="text-muted-foreground hover:text-foreground px-2 cursor-pointer"
          >
            {resetLabel}
          </Button>
        )}
      </div>

      {/* Zone 2 & 3: Center-Right View Controls + Right Actions */}
      {hasRightZone && (
        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto justify-end shrink-0">
          {onToggleCompactView && (
            <ActionTooltip
              label={compactViewLabel}
              shortcut={compactViewShortcut}
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={compactViewLabel}
                aria-pressed={compactView}
                onClick={onToggleCompactView}
                className={cn(
                  "px-2 border-border/80 bg-card hover:bg-accent text-muted-foreground",
                  compactView && "text-primary border-primary/40 bg-primary/5"
                )}
              >
                <Layers className="size-3.5" />
              </Button>
            </ActionTooltip>
          )}

          {showViewSwitcher && viewMode && onViewModeChange && viewModes && (
            <ViewModeSwitcher
              value={viewMode}
              onChange={onViewModeChange}
              modes={viewModes}
              labels={viewModeLabels}
              shortcuts={viewModeShortcuts}
            />
          )}

          {extraViewControls}

          {onRefresh && (
            <ActionTooltip label={refreshLabel} shortcut={refreshShortcut}>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={refreshLabel}
                onClick={onRefresh}
                disabled={isRefreshing}
                className="px-2 border-border/80 bg-card hover:bg-accent text-muted-foreground"
              >
                <RefreshCw
                  className={cn(
                    "size-3.5",
                    isRefreshing && "animate-spin text-primary"
                  )}
                />
              </Button>
            </ActionTooltip>
          )}

          {secondaryActions}
          {primaryAction}
        </div>
      )}
    </div>
  );
}
