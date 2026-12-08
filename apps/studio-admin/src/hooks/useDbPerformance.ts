import { useSession } from "@/lib/auth-compat";
import { useState, useEffect, useCallback, useRef } from "react";

export type QuerySortBy =
  | "total_time"
  | "mean_time"
  | "max_time"
  | "calls"
  | "rows"
  | "cache_hit_rate";

export type QueryPreset = "all" | "slow" | "low_cache";

export interface SlowQuery {
  query: string;
  calls: number;
  totalTimeMs: number;
  meanTimeMs: number;
  minTimeMs: number;
  maxTimeMs: number;
  rows: number;
  role: string;
  cacheHitRate: number;
  totalTimePercent?: number;
  category?: string;
}

export interface SpatialIndex {
  tableName: string;
  indexName: string;
  method: string;
  indexDef: string;
  scans: number;
  tuplesRead: number;
  sizeBytes: number;
  size: string;
  status: string;
}

export interface DbPerfStats {
  slowQueriesCount: number;
  totalStatements: number;
  cacheHitRate: number;
  avgRowsPerCall: number;
  availableRoles: string[];
  extensionAvailable: boolean;
}

const DEFAULT_STATS: DbPerfStats = {
  slowQueriesCount: 0,
  totalStatements: 0,
  cacheHitRate: 100.0,
  avgRowsPerCall: 0.0,
  availableRoles: [],
  extensionAvailable: true,
};

interface SlowQueryFilterParams {
  limit: number;
  offset: number;
  searchQuery: string;
  sortBy: QuerySortBy;
  includeSystem: boolean;
  selectedRoles: string[];
  minTotalTime: number | null;
  preset: QueryPreset;
  sourceFilter: "dashboard" | "nondashboard" | "";
}

function buildSlowQueriesUrl(f: SlowQueryFilterParams): string {
  const params = new URLSearchParams({
    limit: String(f.limit),
    offset: String(f.offset),
    search: f.searchQuery.trim(),
    sort: f.sortBy,
    includeSystem: String(f.includeSystem),
  });
  if (f.selectedRoles.length > 0) params.set("role", f.selectedRoles.join(","));
  if (f.minTotalTime !== null && f.minTotalTime > 0) {
    params.set("minTotalTime", String(f.minTotalTime));
  }
  if (f.preset === "slow") params.set("minMeanTime", "50");
  if (f.preset === "low_cache") params.set("maxCacheHitRate", "99");
  if (f.sourceFilter) params.set("source", f.sourceFilter);
  return `/api/v1/system/db-performance/slow-queries?${params.toString()}`;
}

function normalizeStats(raw: Partial<DbPerfStats> | null | undefined): DbPerfStats {
  return {
    ...DEFAULT_STATS,
    ...raw,
    availableRoles: Array.isArray(raw?.availableRoles) ? raw.availableRoles : [],
    extensionAvailable: raw?.extensionAvailable ?? true,
  };
}

export function useDbPerformance() {
  const { data: session } = useSession();
  const [slowQueries, setSlowQueries] = useState<SlowQuery[]>([]);
  const [spatialIndexes, setSpatialIndexes] = useState<SpatialIndex[]>([]);
  const [stats, setStats] = useState<DbPerfStats>(DEFAULT_STATS);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Server-side pagination & filter state
  const [hasMore, setHasMore] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<QuerySortBy>("total_time");
  const [minTotalTime, setMinTotalTime] = useState<number | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [sourceFilter, setSourceFilter] = useState<"dashboard" | "nondashboard" | "">("");
  const [preset, setPreset] = useState<QueryPreset>("all");
  const [includeSystem, setIncludeSystem] = useState(false);
  const limit = 20;

  const mounted = useRef(true);
  const offsetRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const isFilterEffectMounted = useRef(false);

  const fetchData = useCallback(
    async (resetList = true) => {
      if (!session?.accessToken) {
        setLoading(false);
        return;
      }

      if (resetList) {
        setLoading(true);
        offsetRef.current = 0;
      } else {
        if (loadingMoreRef.current) return;
        loadingMoreRef.current = true;
        setLoadingMore(true);
      }

      try {
        const headers = { Authorization: `Bearer ${session.accessToken}` };
        const currentOffset = offsetRef.current;

        const slowQueriesUrl = buildSlowQueriesUrl({
          limit,
          offset: currentOffset,
          searchQuery,
          sortBy,
          includeSystem,
          selectedRoles,
          minTotalTime,
          preset,
          sourceFilter,
        });

        const opts = { headers, cache: "no-store" as RequestCache };
        const [queriesRes, indexesRes, statsRes] = await Promise.all([
          fetch(slowQueriesUrl, opts),
          fetch("/api/v1/system/db-performance/spatial-indexes", opts),
          fetch("/api/v1/system/db-performance/stats", opts),
        ]);

        if (!queriesRes.ok || !indexesRes.ok || !statsRes.ok) {
          throw new Error("Failed to fetch database performance metrics");
        }

        const [queriesData, indexesData, statsData] = await Promise.all([
          queriesRes.json(),
          indexesRes.json(),
          statsRes.json(),
        ]);

        if (mounted.current) {
          const normalizedQueries = Array.isArray(queriesData) ? queriesData : [];
          if (resetList) {
            setSlowQueries(normalizedQueries);
            offsetRef.current = normalizedQueries.length;
          } else {
            setSlowQueries((prev) => [...prev, ...normalizedQueries]);
            offsetRef.current += normalizedQueries.length;
          }

          setHasMore(normalizedQueries.length === limit);
          setSpatialIndexes(Array.isArray(indexesData) ? indexesData : []);
          setStats(normalizeStats(statsData));
          setError(null);
        }
      } catch (err) {
        if (mounted.current) {
          setError(
            err instanceof Error ? err.message : "Database API unavailable"
          );
        }
      } finally {
        if (mounted.current) {
          setLoading(false);
          setLoadingMore(false);
          loadingMoreRef.current = false;
        }
      }
    },
    [
      session?.accessToken,
      searchQuery,
      sortBy,
      selectedRoles,
      minTotalTime,
      preset,
      includeSystem,
      sourceFilter,
    ]
  );

  const fetchDataRef = useRef(fetchData);

  useEffect(() => {
    fetchDataRef.current = fetchData;
  }, [fetchData]);

  const fetchMore = useCallback(async () => {
    if (loading || loadingMore || !hasMore) return;
    await fetchData(false);
  }, [fetchData, loading, loadingMore, hasMore]);

  const refresh = useCallback(() => {
    fetchDataRef.current(true);
  }, []);

  const resetPerformanceStats = useCallback(async () => {
    if (!session?.accessToken) return false;
    try {
      const res = await fetch("/api/v1/system/db-performance/reset", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.accessToken}` },
        cache: "no-store",
      });
      if (res.ok) {
        setSearchQuery("");
        setSortBy("total_time");
        setMinTotalTime(null);
        setSelectedRoles([]);
        setSourceFilter("");
        setPreset("all");
        setIncludeSystem(false);
        setSlowQueries([]);
        setStats(DEFAULT_STATS);
        offsetRef.current = 0;
        setHasMore(false);
        setError(null);
        return true;
      }
      return false;
    } catch (err) {
      console.error("Failed to reset database statistics:", err);
      return false;
    }
  }, [session?.accessToken]);

  useEffect(() => {
    if (session?.accessToken) {
      fetchDataRef.current(true);
    }
  }, [session?.accessToken]);

  useEffect(() => {
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isFilterEffectMounted.current) {
      isFilterEffectMounted.current = true;
      return;
    }
    if (session?.accessToken) {
      refresh();
    }
  }, [
    searchQuery,
    sortBy,
    selectedRoles,
    minTotalTime,
    preset,
    includeSystem,
    sourceFilter,
    session?.accessToken,
    refresh,
  ]);

  return {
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
    preset,
    setPreset,
    includeSystem,
    setIncludeSystem,
    fetchMore,
    refresh,
    resetPerformanceStats,
  };
}
