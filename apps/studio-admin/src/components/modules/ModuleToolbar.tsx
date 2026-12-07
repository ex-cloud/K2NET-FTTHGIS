import * as React from "react";
import {
  EnterpriseToolbar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";

const MODULE_VIEW_MODES = ["table", "card"] as const;
export type ModuleViewMode = (typeof MODULE_VIEW_MODES)[number];

interface ModuleToolbarProps {
  urlTab: string;
  scopeFilter: string;
  onScopeChange: (scope: string) => void;
  statusFilter: string;
  onStatusChange: (status: string) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  compactView: boolean;
  onToggleCompactView: () => void;
  viewMode: ModuleViewMode;
  onViewModeChange: (mode: ModuleViewMode) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
}

export function ModuleToolbar({
  urlTab,
  scopeFilter,
  onScopeChange,
  statusFilter,
  onStatusChange,
  searchQuery,
  onSearchChange,
  compactView,
  onToggleCompactView,
  viewMode,
  onViewModeChange,
  onRefresh,
  isRefreshing,
}: ModuleToolbarProps) {
  const { t } = useTranslation();
  const hasActiveFilters =
    scopeFilter !== "ALL" || statusFilter !== "ALL" || searchQuery.trim() !== "";

  return (
    <EnterpriseToolbar
      searchValue={searchQuery}
      onSearchChange={onSearchChange}
      searchPlaceholder={t("modules.search_placeholder")}
      clearSearchLabel={t("common.clear_search")}
      filters={
        <>
          <div className="flex items-center h-7 gap-0.5 p-0.5 rounded-md bg-muted/60 border border-border/80">
            {(["ALL", "SYSTEM", "TENANT"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onScopeChange(s)}
                className={`px-2.5 h-6 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                  scopeFilter === s
                    ? "bg-background text-foreground shadow-xs font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {s === "ALL"
                  ? t("modules.scope_all")
                  : s === "SYSTEM"
                  ? t("modules.scope_system")
                  : t("modules.scope_tenant")}
              </button>
            ))}
          </div>

          {(urlTab === "directory" || urlTab === "toggles") && (
            <Select value={statusFilter} onValueChange={onStatusChange}>
              <SelectTrigger className="h-7 text-xs w-[140px] bg-card border-border/80">
                <SelectValue placeholder={t("modules.status_all")} />
              </SelectTrigger>
              <SelectContent className="bg-popover border-border text-foreground text-xs">
                <SelectItem value="ALL">{t("modules.status_all")}</SelectItem>
                <SelectItem value="ACTIVE">{t("modules.status_active")}</SelectItem>
                <SelectItem value="IN_DEVELOPMENT">{t("modules.status_in_development")}</SelectItem>
                <SelectItem value="MAINTENANCE">{t("modules.status_maintenance")}</SelectItem>
                <SelectItem value="DEPRECATED">{t("modules.status_deprecated")}</SelectItem>
                <SelectItem value="DISABLED">{t("modules.status_disabled")}</SelectItem>
              </SelectContent>
            </Select>
          )}
        </>
      }
      hasActiveFilters={hasActiveFilters}
      onResetFilters={() => {
        onScopeChange("ALL");
        onStatusChange("ALL");
        onSearchChange("");
      }}
      resetLabel={t("common.reset")}
      compactView={compactView}
      onToggleCompactView={onToggleCompactView}
      compactViewLabel={
        compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
      }
      viewMode={viewMode}
      onViewModeChange={onViewModeChange}
      viewModes={urlTab === "directory" ? MODULE_VIEW_MODES : undefined}
      viewModeLabels={{
        table: t("common.view_mode_table"),
        card: t("common.view_mode_card"),
      }}
      onRefresh={onRefresh}
      isRefreshing={isRefreshing}
      refreshLabel={t("modules.action_refresh")}
    />
  );
}
