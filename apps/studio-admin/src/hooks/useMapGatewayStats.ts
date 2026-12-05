import { useState, useEffect, useCallback, useRef } from "react";
import { useSession } from "@/lib/auth-compat";
import { memoryCache } from "@/lib/memoryCache";

export interface MapGatewayStats {
  tileRps: number;
  cacheHitPct: number;
  geocodingAvgMs: number;
  spatialDbPoolUsed: number;
  spatialDbPoolMax: number;
  quotaUsed: number;
  quotaMax: number;
  errorRate: number;
  status: string;
}

export interface MapTilePoint {
  hour: string;
  tiles: number;
  cacheHit: number;
  geocoding: number;
}

const DEFAULT_STATS: MapGatewayStats = {
  tileRps: 0,
  cacheHitPct: 0,
  geocodingAvgMs: 0,
  spatialDbPoolUsed: 0,
  spatialDbPoolMax: 20,
  quotaUsed: 0,
  quotaMax: 0,
  errorRate: 0,
  status: "loading",
};

const CACHE_KEY = "obs:map_stats";

interface MapStatsCacheData {
  stats: MapGatewayStats;
  chartData: MapTilePoint[];
}

export function useMapGatewayStats() {
  const { data: session } = useSession();
  const cached = memoryCache.get<MapStatsCacheData>(CACHE_KEY);
  const [stats, setStats] = useState<MapGatewayStats>(cached?.stats || DEFAULT_STATS);
  const [chartData, setChartData] = useState<MapTilePoint[]>(cached?.chartData || []);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  const fetchStats = useCallback(async (isSilent = false) => {
    if (!session?.accessToken) { setLoading(false); return; }
    if (!isSilent && !memoryCache.get(CACHE_KEY)) setLoading(true);

    try {
      const res = await fetch("/api/v1/observability/map-stats", {
        headers: { Authorization: `Bearer ${session.accessToken}` },
        cache: "no-store",
      });

      if (!res.ok) throw new Error(`map-stats: ${res.status}`);
      const data = await res.json();

      const mapped: MapGatewayStats = {
        tileRps:            Number(data.tileRps ?? 0),
        cacheHitPct:        Number(data.cacheHitPct ?? 0),
        geocodingAvgMs:     Number(data.geocodingAvgMs ?? 0),
        spatialDbPoolUsed:  Number(data.spatialDbPoolUsed ?? 0),
        spatialDbPoolMax:   Number(data.spatialDbPoolMax ?? 20),
        quotaUsed:          Number(data.quotaUsed ?? 0),
        quotaMax:           Number(data.quotaMax ?? 0),
        errorRate:          Number(data.errorRate ?? 0),
        status:             String(data.status ?? "OFFLINE"),
      };

      const liveHistory: MapTilePoint[] = Array.isArray(data.history)
        ? data.history.map((pt: Record<string, unknown>) => ({
            hour: String(pt.hour ?? ""),
            tiles: Number(pt.tiles ?? 0),
            cacheHit: Number(pt.cacheHit ?? 0),
            geocoding: Number(pt.geocoding ?? 0),
          }))
        : [];

      if (mounted.current) {
        memoryCache.set(CACHE_KEY, { stats: mapped, chartData: liveHistory });
        setStats(mapped);
        setChartData(liveHistory);
        if (mapped.status === "OFFLINE" || mapped.status === "degraded") {
          setError("map-gateway unreachable");
        } else {
          setError(null);
        }
      }
    } catch {
      if (mounted.current) {
        setError("map-gateway stats unavailable");
        setStats({ ...DEFAULT_STATS, status: "OFFLINE" });
        setChartData([]);
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [session?.accessToken]);

  useEffect(() => {
    mounted.current = true;
    const hasCached = Boolean(memoryCache.get(CACHE_KEY));
    if (memoryCache.isFresh(CACHE_KEY, 15_000)) {
      fetchStats(true);
    } else {
      fetchStats(hasCached);
    }
    const interval = setInterval(() => fetchStats(true), 30_000);
    return () => {
      mounted.current = false;
      clearInterval(interval);
    };
  }, [fetchStats]);

  return { stats, chartData, loading, error, refresh: () => fetchStats(false) };
}
