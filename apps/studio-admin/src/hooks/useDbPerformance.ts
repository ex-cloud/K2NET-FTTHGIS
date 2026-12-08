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

interface QueryFilterState {
  searchQuery: string;
  includeSystem: boolean;
  selectedRoles: string[];
  minTotalTime: number | null;
  preset: QueryPreset;
  sourceFilter: "dashboard" | "nondashboard" | "";
}

function buildSharedFilterParams(f: QueryFilterState): URLSearchParams {
  const params = new URLSearchParams({
    search: f.searchQuery.trim(),
    includeSystem: String(f.includeSystem),
  });
  if (f.selectedRoles.length > 0) params.set("role", f.selectedRoles.join(","));
  if (f.minTotalTime !== null && f.minTotalTime > 0) {
    params.set("minTotalTime", String(f.minTotalTime));
  }
  if (f.preset === "slow") params.set("minMeanTime", "50");
  if (f.preset === "low_cache") params.set("maxCacheHitRate", "99");
  if (f.sourceFilter) params.set("source", f.sourceFilter);
  return params;
}

function normalizeStats(raw: Partial<DbPerfStats> | null | undefined): DbPerfStats {
  return {
    ...DEFAULT_STATS,
    ...raw,
    availableRoles: Array.isArray(raw?.availableRoles) ? raw.availableRoles : [],
    extensionAvailable: raw?.extensionAvailable ?? true,
  };
}

async function fetchSpatialIndexesApi(token: string): Promise<SpatialIndex[]> {
  const res = await fetch("/api/v1/system/db-performance/spatial-indexes", {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) throw new Error("Failed to fetch spatial indexes");
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

async function fetchQueriesBatchApi(
  token: string,
  filterState: QueryFilterState,
  limit: number,
  offset: number,
  sortBy: QuerySortBy,
  includeStats: boolean
): Promise<{ queries: SlowQuery[]; stats?: DbPerfStats }> {
  const opts: RequestInit = {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  };
  const qParams = buildSharedFilterParams(filterState);
  qParams.set("limit", String(limit));
  qParams.set("offset", String(offset));
  qParams.set("sort", sortBy);
  const queriesUrl = `/api/v1/system/db-performance/slow-queries?${qParams.toString()}`;

  if (!includeStats) {
    const res = await fetch(queriesUrl, opts);
    if (!res.ok) throw new Error("Failed to load more queries");
    const data = await res.json();
    return { queries: Array.isArray(data) ? data : [] };
  }

  const statsUrl = `/api/v1/system/db-performance/stats?${buildSharedFilterParams(filterState).toString()}`;
  const [qRes, sRes] = await Promise.all([fetch(queriesUrl, opts), fetch(statsUrl, opts)]);
  if (!qRes.ok || !sRes.ok) throw new Error("Failed to fetch database performance metrics");
  const [qData, sData] = await Promise.all([qRes.json(), sRes.json()]);
  return {
    queries: Array.isArray(qData) ? qData : [],
    stats: normalizeStats(sData),
  };
}

export function useDbPerformance() {
  const { data: session } = useSession();
  const [slowQueries, setSlowQueries] = useState<SlowQuery[]>([]);
  const [spatialIndexes, setSpatialIndexes] = useState<SpatialIndex[]>([]);
  const [stats, setStats] = useState<DbPerfStats>(DEFAULT_STATS);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [indexesLoading, setIndexesLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const fetchSpatialIndexes = useCallback(async () => {
    const token = session?.accessToken;
    if (!token) {
      setIndexesLoading(false);
      return;
    }
    setIndexesLoading(true);
    try {
      const list = await fetchSpatialIndexesApi(token);
      if (mounted.current) setSpatialIndexes(list);
    } catch (err) {
      if (mounted.current) {
        setError(err instanceof Error ? err.message : "Database API unavailable");
      }
    } finally {
      if (mounted.current) setIndexesLoading(false);
    }
  }, [session?.accessToken]);

  const fetchQueriesAndStats = useCallback(
    async (resetList = true) => {
      const token = session?.accessToken;
      if (!token) {
        setLoading(false);
        setInitialLoading(false);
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
        const filterState: QueryFilterState = {
          searchQuery,
          includeSystem,
          selectedRoles,
          minTotalTime,
          preset,
          sourceFilter,
        };
        const { queries, stats: nextStats } = await fetchQueriesBatchApi(
          token,
          filterState,
          limit,
          offsetRef.current,
          sortBy,
          resetList
        );
        if (mounted.current) {
          setSlowQueries((prev) => (resetList ? queries : [...prev, ...queries]));
          offsetRef.current = resetList ? queries.length : offsetRef.current + queries.length;
          setHasMore(queries.length === limit);
          if (nextStats) setStats(nextStats);
          setError(null);
        }
      } catch (err) {
        if (mounted.current) {
          setError(err instanceof Error ? err.message : "Database API unavailable");
        }
      } finally {
        if (mounted.current) {
          setLoading(false);
          setInitialLoading(false);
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

  const fetchQueriesRef = useRef(fetchQueriesAndStats);
  const fetchIndexesRef = useRef(fetchSpatialIndexes);
  useEffect(() => {
    fetchQueriesRef.current = fetchQueriesAndStats;
  }, [fetchQueriesAndStats]);
  useEffect(() => {
    fetchIndexesRef.current = fetchSpatialIndexes;
  }, [fetchSpatialIndexes]);

  const fetchMore = useCallback(async () => {
    if (loading || loadingMore || !hasMore) return;
    await fetchQueriesAndStats(false);
  }, [fetchQueriesAndStats, loading, loadingMore, hasMore]);

  const refresh = useCallback(() => {
    fetchQueriesRef.current(true);
    fetchIndexesRef.current();
  }, []);

  const resetPerformanceStats = useCallback(async () => {
    if (!session?.accessToken) return false;
    try {
      const res = await fetch("/api/v1/system/db-performance/reset", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.accessToken}` },
        cache: "no-store",
      });
      if (!res.ok) return false;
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
    } catch (err) {
      console.error("Failed to reset database statistics:", err);
      return false;
    }
  }, [session?.accessToken]);

  useEffect(() => {
    if (session?.accessToken) {
      fetchQueriesRef.current(true);
      fetchIndexesRef.current();
    }
  }, [session?.accessToken]);

  useEffect(() => () => { mounted.current = false; }, []);

  useEffect(() => {
    if (!isFilterEffectMounted.current) {
      isFilterEffectMounted.current = true;
      return;
    }
    if (session?.accessToken) fetchQueriesRef.current(true);
  }, [searchQuery, sortBy, selectedRoles, minTotalTime, preset, includeSystem, sourceFilter, session?.accessToken]);

  return {
    slowQueries,
    spatialIndexes,
    stats,
    initialLoading,
    loading,
    indexesLoading,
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
