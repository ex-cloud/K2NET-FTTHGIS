import { useState, useEffect, useRef, useCallback } from "react";
import {
  AlertCircle,
  RefreshCw,
  FileText,
  Database,
  Gauge,
  HardDrive,
  Rows3,
  Layers,
} from "lucide-react";
import {
  Badge,
  Button,
  EnterpriseCommandCenterShell,
  EnterpriseKpiGrid,
  RichKpiCard,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { Link } from "@/lib/navigation-compat";
import { useDbPerformance, type SlowQuery } from "@/hooks/useDbPerformance";
import { QueryPerformanceTable } from "@/components/observability/query-performance-table";
import { SpatialIndexTable } from "@/components/observability/spatial-index-table";
import {
  SpatialIndexToolbar,
  useSpatialIndexFilters,
} from "@/components/observability/spatial-index-toolbar";
import { QueryDetailPanel } from "@/components/observability/query-detail-panel";
import { ResetConfirmModal } from "@/components/observability/reset-confirm-modal";
import { QueryPerformanceBanner } from "@/components/observability/query-performance-banner";
import {
  QueryPerformanceToolbar,
  QueryPresetBar,
} from "@/components/observability/query-performance-toolbar";

export default function QueryPerformancePage() {
  const { t } = useTranslation();
  const perf = useDbPerformance();
  const {
    slowQueries,
    spatialIndexes,
    stats,
    initialLoading,
    loading,
    indexesLoading,
    loadingMore,
    hasMore,
    error,
    fetchMore,
    refresh,
    resetPerformanceStats,
  } = perf;

  const spatialFilters = useSpatialIndexFilters(spatialIndexes);

  const [activeTab, setActiveTab] = useState<"queries" | "indexes">("queries");
  const [compactView, setCompactView] = useState(false);
  const [selectedQuery, setSelectedQuery] = useState<SlowQuery | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [showFooterBanner, setShowFooterBanner] = useState(true);

  const observerRef = useRef<IntersectionObserver | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const handleCopy = useCallback((text: string, idx: number) => {
    navigator.clipboard.writeText(text);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 2000);
  }, []);

  const toggleCompactView = useCallback(() => setCompactView((v) => !v), []);

  const handleResetReport = async () => {
    const success = await resetPerformanceStats();
    if (success) {
      setResetConfirmOpen(false);
      setTimeout(() => {
        refresh();
      }, 50);
    }
  };

  useEffect(() => {
    if (observerRef.current) observerRef.current.disconnect();

    observerRef.current = new IntersectionObserver(
      (entries) => {
        if (
          entries[0].isIntersecting &&
          hasMore &&
          !loadingMore &&
          !loading &&
          slowQueries.length >= 20
        ) {
          fetchMore();
        }
      },
      { threshold: 0.1 }
    );

    if (sentinelRef.current) {
      observerRef.current.observe(sentinelRef.current);
    }

    return () => {
      if (observerRef.current) observerRef.current.disconnect();
    };
  }, [fetchMore, hasMore, loadingMore, loading, activeTab, slowQueries.length]);

  const activeIndexCount = spatialIndexes.filter((idx) => idx.status === "ACTIVE").length;
  const filteredActiveIndexCount = spatialFilters.filtered.filter(
    (idx) => idx.status === "ACTIVE"
  ).length;
  const showFilteredSpatialCount =
    activeTab === "indexes" && spatialFilters.hasActiveFilters;
  const displayedIndexValue = showFilteredSpatialCount
    ? `${spatialFilters.filtered.length} / ${spatialIndexes.length}`
    : spatialIndexes.length;
  const displayedIndexActiveCount = showFilteredSpatialCount
    ? filteredActiveIndexCount
    : activeIndexCount;

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Database className="h-5 w-5" />}
        title={t("observability.query_perf_title")}
        description={t("observability.query_perf_subtitle")}
        compactView={compactView}
        badge={
          error || !stats.extensionAvailable ? (
            <Badge
              variant="outline"
              className="text-[10px] font-mono border-destructive/40 text-destructive bg-destructive/10 gap-1"
            >
              <AlertCircle className="size-3" />
              {error ?? t("observability.query_perf_extension_missing")}
            </Badge>
          ) : undefined
        }
        actions={
          <Button
            variant="outline"
            size="sm"
            asChild
            className="h-7 px-2.5 text-xs font-medium gap-1.5"
          >
            <Link href="/ai/templates">
              <FileText className="size-3.5" />
              {t("observability.query_perf_docs_btn")}
            </Link>
          </Button>
        }
        metaChips={[
          {
            label: t("observability.query_perf_kpi_slow"),
            count: stats.slowQueriesCount,
          },
          {
            label: t("observability.query_perf_kpi_cache"),
            count: `${stats.cacheHitRate.toFixed(2)}%`,
          },
          {
            label: t("observability.query_perf_kpi_indexes"),
            count: displayedIndexValue,
            variant: "muted",
          },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("observability.query_perf_kpi_slow")}
              icon={<Gauge className="size-3.5" />}
              value={initialLoading ? "..." : stats.slowQueriesCount}
              subValue={t("observability.query_perf_kpi_statements_sub", {
                total: stats.totalStatements,
              })}
              description={t("observability.query_perf_kpi_slow_sub")}
            />
            <RichKpiCard
              title={t("observability.query_perf_kpi_cache")}
              icon={<HardDrive className="size-3.5" />}
              value={initialLoading ? "..." : `${stats.cacheHitRate.toFixed(2)}%`}
              description={t("observability.query_perf_kpi_cache_sub")}
            />
            <RichKpiCard
              title={t("observability.query_perf_kpi_rows")}
              icon={<Rows3 className="size-3.5" />}
              value={initialLoading ? "..." : stats.avgRowsPerCall.toFixed(1)}
              description={t("observability.query_perf_kpi_rows_sub")}
            />
            <RichKpiCard
              title={t("observability.query_perf_kpi_indexes")}
              icon={<Layers className="size-3.5" />}
              value={initialLoading && indexesLoading ? "..." : displayedIndexValue}
              subValue={`${displayedIndexActiveCount} ACTIVE`}
              description={t("observability.query_perf_kpi_indexes_sub")}
              onClick={() => setActiveTab("indexes")}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <div className="flex flex-col gap-2.5 w-full">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center rounded-md border border-border/80 bg-card p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveTab("queries")}
                  className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                    activeTab === "queries"
                      ? "bg-foreground text-background shadow-2xs font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("observability.query_perf_tab_queries")}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("indexes")}
                  className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                    activeTab === "indexes"
                      ? "bg-foreground text-background shadow-2xs font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("observability.query_perf_tab_indexes")} ({spatialIndexes.length})
                </button>
              </div>

              {activeTab === "queries" && (
                <QueryPresetBar
                  preset={perf.preset}
                  setPreset={perf.setPreset}
                  includeSystem={perf.includeSystem}
                  setIncludeSystem={perf.setIncludeSystem}
                />
              )}
            </div>

            {activeTab === "queries" ? (
              <QueryPerformanceToolbar
                searchQuery={perf.searchQuery}
                setSearchQuery={perf.setSearchQuery}
                sortBy={perf.sortBy}
                setSortBy={perf.setSortBy}
                minTotalTime={perf.minTotalTime}
                setMinTotalTime={perf.setMinTotalTime}
                selectedRoles={perf.selectedRoles}
                setSelectedRoles={perf.setSelectedRoles}
                availableRoles={stats.availableRoles}
                sourceFilter={perf.sourceFilter}
                setSourceFilter={perf.setSourceFilter}
                preset={perf.preset}
                setPreset={perf.setPreset}
                includeSystem={perf.includeSystem}
                setIncludeSystem={perf.setIncludeSystem}
                compactView={compactView}
                onToggleCompactView={toggleCompactView}
                loading={loading}
                refresh={refresh}
                onOpenResetModal={() => setResetConfirmOpen(true)}
                slowQueries={slowQueries}
              />
            ) : (
              <SpatialIndexToolbar
                filters={spatialFilters}
                compactView={compactView}
                onToggleCompactView={toggleCompactView}
                loading={indexesLoading}
                refresh={refresh}
              />
            )}
          </div>
        }
        footer={
          activeTab === "queries" ? (
            <QueryPerformanceBanner
              show={showFooterBanner}
              onClose={() => setShowFooterBanner(false)}
              onOpenResetModal={() => setResetConfirmOpen(true)}
            />
          ) : undefined
        }
      >
        {activeTab === "queries" ? (
          <div className="flex flex-col">
            <QueryPerformanceTable
              data={slowQueries}
              loading={loading}
              onSelectQuery={setSelectedQuery}
              onCopy={handleCopy}
              copiedIdx={copiedIdx}
            />

            <div
              ref={sentinelRef}
              className="h-10 w-full flex justify-center items-center py-4"
            >
              {loadingMore && (
                <div className="flex items-center gap-2">
                  <RefreshCw className="size-3.5 animate-spin text-primary" />
                  <span className="text-xs text-muted-foreground">
                    {t("observability.query_perf_loading_more")}
                  </span>
                </div>
              )}
              {!hasMore && slowQueries.length > 0 && (
                <span className="text-xs text-muted-foreground">
                  {t("observability.query_perf_all_loaded")}
                </span>
              )}
            </div>
          </div>
        ) : (
          <SpatialIndexTable
            spatialIndexes={spatialFilters.filtered}
            loading={indexesLoading}
          />
        )}
      </EnterpriseCommandCenterShell>

      <QueryDetailPanel
        selectedQuery={selectedQuery}
        onClose={() => setSelectedQuery(null)}
      />

      <ResetConfirmModal
        open={resetConfirmOpen}
        onOpenChange={setResetConfirmOpen}
        onConfirm={handleResetReport}
      />
    </>
  );
}
