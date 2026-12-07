import * as React from "react";
import {
  GanttChart,
  Kanban,
  LayoutGrid,
  List,
  Table2,
  type LucideIcon,
} from "lucide-react";
import { ActionTooltip } from "../tooltip";
import { cn } from "../../utils";
import type { EnterpriseViewMode } from "./use-view-mode";

/**
 * Locked canonical icon mapping per view mode (ADR-0037).
 * Prevents swapped-icon regressions such as table rendering a grid icon.
 */
const VIEW_MODE_ICON_MAP: Record<EnterpriseViewMode, LucideIcon> = {
  table: Table2,
  card: LayoutGrid,
  grid: LayoutGrid,
  list: List,
  kanban: Kanban,
  timeline: GanttChart,
};

const DEFAULT_FALLBACK_LABELS: Record<EnterpriseViewMode, string> = {
  table: "Table",
  card: "Card",
  grid: "Grid",
  list: "List",
  kanban: "Kanban",
  timeline: "Timeline",
};

export interface ViewModeSwitcherProps<T extends EnterpriseViewMode> {
  value: T;
  onChange: (mode: T) => void;
  modes: readonly T[];
  /** i18n-translated tooltip/aria labels keyed by mode */
  labels?: Partial<Record<EnterpriseViewMode, string>>;
  /** Optional keyboard shortcut hints shown inside ActionTooltip */
  shortcuts?: Partial<Record<EnterpriseViewMode, string>>;
  className?: string;
  ariaLabel?: string;
}

/**
 * ViewModeSwitcher
 * Reusable segmented icon switcher for Multi-View collections (ADR-0037).
 * Automatically hides itself when fewer than 2 modes are provided.
 */
export function ViewModeSwitcher<T extends EnterpriseViewMode>({
  value,
  onChange,
  modes,
  labels,
  shortcuts,
  className,
  ariaLabel = "View mode",
}: ViewModeSwitcherProps<T>) {
  if (!modes || modes.length <= 1) {
    return null;
  }

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        "flex items-center h-7 rounded-md border border-border/80 bg-card p-0.5 gap-0.5 shrink-0",
        className
      )}
    >
      {modes.map((mode) => {
        const Icon: LucideIcon = VIEW_MODE_ICON_MAP[mode];
        const label = labels?.[mode] ?? DEFAULT_FALLBACK_LABELS[mode];
        const shortcut = shortcuts?.[mode];
        const isActive = value === mode;

        return (
          <ActionTooltip key={mode} label={label} shortcut={shortcut}>
            <button
              type="button"
              aria-label={label}
              aria-pressed={isActive}
              onClick={() => onChange(mode)}
              className={cn(
                "flex items-center justify-center size-6 rounded-sm transition-all cursor-pointer",
                isActive
                  ? "bg-secondary text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
              )}
            >
              <Icon className="size-3.5" />
            </button>
          </ActionTooltip>
        );
      })}
    </div>
  );
}
