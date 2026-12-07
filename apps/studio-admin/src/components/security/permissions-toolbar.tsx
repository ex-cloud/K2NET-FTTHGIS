import * as React from "react";
import { Plus } from "lucide-react";
import { ActionTooltip, Button, EnterpriseToolbar } from "@k2net/ui";
import { usePermissions } from "@/hooks/use-permissions";
import { useTranslation } from "@k2net/i18n";

const PERMISSION_VIEW_MODES = ["table", "card"] as const;
export type PermissionViewMode = (typeof PERMISSION_VIEW_MODES)[number];

interface PermissionsToolbarProps {
  onRefresh: () => void;
  isRefreshing: boolean;
  onOpenCreate: () => void;
  search: string;
  onSearchChange: (val: string) => void;
  scopeFilter: string;
  onScopeFilterChange: (val: string) => void;
  compactView: boolean;
  onToggleCompactView: () => void;
  viewMode: PermissionViewMode;
  onViewModeChange: (mode: PermissionViewMode) => void;
}

export function PermissionsToolbar({
  onRefresh,
  isRefreshing,
  onOpenCreate,
  search,
  onSearchChange,
  scopeFilter,
  onScopeFilterChange,
  compactView,
  onToggleCompactView,
  viewMode,
  onViewModeChange,
}: PermissionsToolbarProps) {
  const { t } = useTranslation();
  const { canAccess } = usePermissions();
  const canManageSecurity = canAccess("system.security.manage");
  const hasActiveFilters = scopeFilter !== "ALL" || search.trim() !== "";

  return (
    <EnterpriseToolbar
      searchValue={search}
      onSearchChange={onSearchChange}
      searchPlaceholder={t("common.search")}
      searchInputId="input-permission-search"
      clearSearchLabel={t("common.clear_search")}
      filters={
        <div className="flex items-center h-7 gap-0.5 bg-muted/50 p-0.5 rounded-md border border-border/80">
          {(["ALL", "SYSTEM", "TENANT"] as const).map((s) => (
            <button
              key={s}
              type="button"
              id={`filter-scope-${s.toLowerCase()}`}
              onClick={() => onScopeFilterChange(s)}
              className={`px-2.5 h-6 rounded-sm text-xs font-medium transition-all cursor-pointer ${
                scopeFilter === s
                  ? "bg-background text-foreground shadow-xs font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {s === "ALL" ? t("common.all") : s}
            </button>
          ))}
        </div>
      }
      hasActiveFilters={hasActiveFilters}
      onResetFilters={() => {
        onSearchChange("");
        onScopeFilterChange("ALL");
      }}
      resetLabel={t("common.reset")}
      compactView={compactView}
      onToggleCompactView={onToggleCompactView}
      compactViewLabel={
        compactView ? t("common.show_kpi_strip") : t("common.hide_kpi_strip")
      }
      viewMode={viewMode}
      onViewModeChange={onViewModeChange}
      viewModes={PERMISSION_VIEW_MODES}
      viewModeLabels={{
        table: t("common.view_mode_table"),
        card: t("common.view_mode_card"),
      }}
      onRefresh={onRefresh}
      isRefreshing={isRefreshing}
      refreshLabel={t("common.refresh")}
      primaryAction={
        <ActionTooltip
          label={
            canManageSecurity
              ? t("security.create_permission")
              : t("security.readonly_perm_tooltip")
          }
          shortcut={canManageSecurity ? "C" : undefined}
        >
          <Button
            type="button"
            id="btn-add-permission"
            size="sm"
            onClick={onOpenCreate}
            disabled={!canManageSecurity}
            className="shadow-xs disabled:opacity-50"
          >
            <Plus className="size-3.5" />
            <span>{t("security.create_permission")}</span>
          </Button>
        </ActionTooltip>
      }
    />
  );
}
