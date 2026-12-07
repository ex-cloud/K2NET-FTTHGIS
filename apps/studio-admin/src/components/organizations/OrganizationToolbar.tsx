import * as React from "react";
import { EnterpriseToolbar } from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { OrgToolbarFilters } from "./toolbar/OrgToolbarFilters";
import { OrgToolbarActions } from "./toolbar/OrgToolbarActions";

const ORG_VIEW_MODES = ["grid", "list", "table"] as const;

interface OrganizationToolbarProps {
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  statusFilter: string;
  setStatusFilter: (v: string) => void;
  planFilter: string;
  setPlanFilter: (v: string) => void;
  viewMode: "grid" | "list" | "table";
  setViewMode: (v: "grid" | "list" | "table") => void;
  compactView: boolean;
  setCompactView: (v: boolean | ((prev: boolean) => boolean)) => void;
  loading: boolean;
  onRefresh: () => void;
  onNewOrganization: () => void;
  onImportBackup?: () => void;
}

export function OrganizationToolbar({
  searchQuery,
  setSearchQuery,
  statusFilter,
  setStatusFilter,
  planFilter,
  setPlanFilter,
  viewMode,
  setViewMode,
  compactView,
  setCompactView,
  loading,
  onRefresh,
  onNewOrganization,
  onImportBackup,
}: OrganizationToolbarProps) {
  const { t } = useTranslation();
  const hasActiveFilters =
    statusFilter !== "ALL" || planFilter !== "ALL" || searchQuery.trim() !== "";

  return (
    <EnterpriseToolbar
      searchValue={searchQuery}
      onSearchChange={setSearchQuery}
      searchPlaceholder={t("organizations.filter_placeholder")}
      searchShortcutHint="/"
      clearSearchLabel={t("common.clear_search")}
      filters={
        <OrgToolbarFilters
          statusFilter={statusFilter}
          setStatusFilter={setStatusFilter}
          planFilter={planFilter}
          setPlanFilter={setPlanFilter}
        />
      }
      hasActiveFilters={hasActiveFilters}
      onResetFilters={() => {
        setSearchQuery("");
        setStatusFilter("ALL");
        setPlanFilter("ALL");
      }}
      resetLabel={t("common.reset")}
      compactView={compactView}
      onToggleCompactView={() => setCompactView((prev) => !prev)}
      compactViewLabel={
        compactView
          ? t("organizations.show_metric_strip")
          : t("organizations.hide_metric_strip")
      }
      compactViewShortcut="Alt+V"
      viewMode={viewMode}
      onViewModeChange={setViewMode}
      viewModes={ORG_VIEW_MODES}
      viewModeLabels={{
        grid: t("organizations.grid_view"),
        list: t("organizations.list_view"),
        table: t("organizations.table_view"),
      }}
      viewModeShortcuts={{ grid: "1", list: "2", table: "3" }}
      onRefresh={onRefresh}
      isRefreshing={loading}
      refreshLabel={t("organizations.refresh_data")}
      refreshShortcut="R"
      primaryAction={
        <OrgToolbarActions
          onNewOrganization={onNewOrganization}
          onImportBackup={onImportBackup}
        />
      }
    />
  );
}
