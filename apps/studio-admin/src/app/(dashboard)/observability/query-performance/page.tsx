import { useState, useEffect, useRef } from "react";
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
  EnterpriseToolbar,
  RichKpiCard,
} from "@k2net/ui";
import { useTranslation } from "@k2net/i18n";
import { useDbPerformance, type SlowQuery } from "@/hooks/useDbPerformance";
import { QueryPerformanceTable } from "@/components/observability/query-performance-table";
import { SpatialIndexTable } from "@/components/observability/spatial-index-table";
import { QueryDetailPanel } from "@/components/observability/query-detail-panel";
import { ResetConfirmModal } from "@/components/observability/reset-confirm-modal";
import { QueryPerformanceBanner } from "@/components/observability/query-performance-banner";
import { QueryPerformanceToolbar } from "@/components/observability/query-performance-toolbar";

export default function QueryPerformancePage() {
  const { t } = useTranslation();
  const {
    slowQueries,
    spatialIndexes,
    stats,
    loading,
    loadingMore,
    hasMore,
    error,
    searchQuery,
    setSearchQuery,
    sortBy,
    setSortBy,
    minTotalTime,
    setMinTotalTime,
    selectedRoles,
    setSelectedRoles,
    sourceFilter,
    setSourceFilter,
    fetchMore,
    refresh,
    resetPerformanceStats,
  } = useDbPerformance();

  const [activeTab, setActiveTab] = useState<"queries" | "indexes">("queries");
  const [compactView, setCompactView] = useState(false);
  const [selectedQuery, setSelectedQuery] = useState<SlowQuery | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [showFooterBanner, setShowFooterBanner] = useState(true);

  const observerRef = useRef<IntersectionObserver | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const handleCopy = (text: string, idx: number) => {
    navigator.clipboard.writeText(text);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 2000);
  };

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

  return (
    <>
      <EnterpriseCommandCenterShell
        icon={<Database className="h-5 w-5" />}
        title={t("observability.query_perf_title")}
        description={t("observability.query_perf_subtitle")}
        compactView={compactView}
        badge={
          error ? (
            <Badge
              variant="outline"
              className="text-[10px] font-mono border-amber-500/40 text-amber-500 bg-amber-500/10 gap-1"
            >
              <AlertCircle className="size-3" />
              {error}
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
            <a
              href="https://supabase.com/docs/guides/platform/performance"
              target="_blank"
              rel="noreferrer"
            >
              <FileText className="size-3.5" />
              {t("observability.query_perf_docs_btn")}
            </a>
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
            label: t("observability.query_perf_kpi_rows"),
            count: stats.avgRowsPerCall.toFixed(1),
            variant: "muted",
          },
        ]}
        kpiGrid={
          <EnterpriseKpiGrid columns={4}>
            <RichKpiCard
              title={t("observability.query_perf_kpi_slow")}
              icon={<Gauge className="size-3.5" />}
              value={loading ? "..." : stats.slowQueriesCount}
              description={t("observability.query_perf_kpi_slow_sub")}
            />
            <RichKpiCard
              title={t("observability.query_perf_kpi_cache")}
              icon={<HardDrive className="size-3.5" />}
              value={loading ? "..." : `${stats.cacheHitRate.toFixed(2)}%`}
              description={t("observability.query_perf_kpi_cache_sub")}
            />
            <RichKpiCard
              title={t("observability.query_perf_kpi_rows")}
              icon={<Rows3 className="size-3.5" />}
              value={loading ? "..." : stats.avgRowsPerCall.toFixed(1)}
              description={t("observability.query_perf_kpi_rows_sub")}
            />
            <RichKpiCard
              title={t("observability.query_perf_kpi_indexes")}
              icon={<Layers className="size-3.5" />}
              value={loading ? "..." : spatialIndexes.length}
              description={t("observability.query_perf_kpi_indexes_sub")}
            />
          </EnterpriseKpiGrid>
        }
        toolbar={
          <div className="flex flex-col gap-2.5 w-full">
            <div className="flex items-center justify-between gap-2">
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
                  {t("observability.query_perf_tab_indexes")} (
                  {spatialIndexes.length})
                </button>
              </div>
            </div>

            {activeTab === "queries" ? (
              <QueryPerformanceToolbar
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                sortBy={sortBy}
                setSortBy={setSortBy}
                minTotalTime={minTotalTime}
                setMinTotalTime={setMinTotalTime}
                selectedRoles={selectedRoles}
                setSelectedRoles={setSelectedRoles}
                sourceFilter={sourceFilter}
                setSourceFilter={setSourceFilter}
                compactView={compactView}
                onToggleCompactView={() => setCompactView((v) => !v)}
                loading={loading}
                refresh={refresh}
                onOpenResetModal={() => setResetConfirmOpen(true)}
                slowQueries={slowQueries}
              />
            ) : (
              <EnterpriseToolbar
                compactView={compactView}
                onToggleCompactView={() => setCompactView((v) => !v)}
                compactViewLabel={
                  compactView
                    ? t("common.show_kpi_strip")
                    : t("common.hide_kpi_strip")
                }
                onRefresh={refresh}
                isRefreshing={loading}
                refreshLabel={t("observability.query_perf_refresh")}
              />
            )}
          </div>
        }
        footer={
          <QueryPerformanceBanner
            show={showFooterBanner}
            onClose={() => setShowFooterBanner(false)}
            onOpenResetModal={() => setResetConfirmOpen(true)}
          />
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
          <div className="p-4">
            <SpatialIndexTable spatialIndexes={spatialIndexes} />
          </div>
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
