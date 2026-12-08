import { useMemo, useState } from "react";
import {
  EnterpriseToolbar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { type SpatialIndex } from "@/hooks/useDbPerformance";

type StatusFilter = "ALL" | "ACTIVE" | "IDLE";

/**
 * Client-side filter state for the Spatial Index Registries tab
 * (dataset is small: one row per GiST/SP-GiST/GIN index in schema public).
 */
export function useSpatialIndexFilters(spatialIndexes: SpatialIndex[]) {
  const [search, setSearch] = useState("");
  const [method, setMethod] = useState("ALL");
  const [status, setStatus] = useState<StatusFilter>("ALL");

  const availableMethods = useMemo(
    () => Array.from(new Set(spatialIndexes.map((idx) => idx.method))).sort(),
    [spatialIndexes]
  );

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return spatialIndexes.filter((idx) => {
      if (method !== "ALL" && idx.method !== method) return false;
      if (status !== "ALL" && idx.status !== status) return false;
      if (!keyword) return true;
      return (
        idx.tableName.toLowerCase().includes(keyword) ||
        idx.indexName.toLowerCase().includes(keyword) ||
        idx.indexDef.toLowerCase().includes(keyword)
      );
    });
  }, [spatialIndexes, search, method, status]);

  const hasActiveFilters = Boolean(search.trim()) || method !== "ALL" || status !== "ALL";

  const reset = () => {
    setSearch("");
    setMethod("ALL");
    setStatus("ALL");
  };

  return {
    search,
    setSearch,
    method,
    setMethod,
    status,
    setStatus,
    availableMethods,
    filtered,
    hasActiveFilters,
    reset,
  };
}

interface SpatialIndexToolbarProps {
  filters: ReturnType<typeof useSpatialIndexFilters>;
  compactView: boolean;
  onToggleCompactView: () => void;
  loading: boolean;
  refresh: () => void;
}

export function SpatialIndexToolbar({
  filters,
  compactView,
  onToggleCompactView,
  loading,
  refresh,
}: SpatialIndexToolbarProps) {
  const { t } = useTranslation();

  return (
    <EnterpriseToolbar
      searchValue={filters.search}
      onSearchChange={filters.setSearch}
      searchPlaceholder={t("observability.spatial_index_search_placeholder")}
      clearSearchLabel={t("common.clear_search")}
      hasActiveFilters={filters.hasActiveFilters}
      onResetFilters={filters.reset}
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
          <Select value={filters.method} onValueChange={filters.setMethod}>
            <SelectTrigger className="h-7 text-xs w-[140px] bg-card border-border/80">
              <SelectValue placeholder={t("observability.spatial_index_all_methods")} />
            </SelectTrigger>
            <SelectContent className="bg-popover border-border text-foreground text-xs">
              <SelectItem value="ALL">{t("observability.spatial_index_all_methods")}</SelectItem>
              {filters.availableMethods.map((m) => (
                <SelectItem key={m} value={m}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={filters.status}
            onValueChange={(v) => filters.setStatus(v as StatusFilter)}
          >
            <SelectTrigger className="h-7 text-xs w-[150px] bg-card border-border/80">
              <SelectValue placeholder={t("observability.spatial_index_all_statuses")} />
            </SelectTrigger>
            <SelectContent className="bg-popover border-border text-foreground text-xs">
              <SelectItem value="ALL">{t("observability.spatial_index_all_statuses")}</SelectItem>
              <SelectItem value="ACTIVE">{t("observability.spatial_index_status_active")}</SelectItem>
              <SelectItem value="IDLE">{t("observability.spatial_index_status_idle")}</SelectItem>
            </SelectContent>
          </Select>
        </>
      }
    />
  );
}
