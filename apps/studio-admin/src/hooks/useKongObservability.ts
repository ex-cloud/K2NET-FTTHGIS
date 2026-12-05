import { useState, useEffect, useCallback, useRef } from "react";
import { useSession } from "@/lib/auth-compat";
import { memoryCache } from "@/lib/memoryCache";
import type { KongRouteDisplay, KongTrafficPoint } from "@/types/kong-observability";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface KongMetrics {
  totalRequests: number;
  activeConnections: number;
  dbReachable: boolean;
  configHash: string;
  workerCount: number;
  workerMemoryMiB: number;
  trafficHistory: KongTrafficPoint[];
  source: "kong-admin" | "unavailable";
  error?: string;
}

const CACHE_ROUTES_KEY = "obs:kong_routes";
const CACHE_TRAFFIC_KEY = "obs:kong_traffic";

// ─── useKongRoutes ────────────────────────────────────────────────────────────

export function useKongRoutes() {
  const { data: session } = useSession();
  const initialCached = useRef(memoryCache.get<KongRouteDisplay[]>(CACHE_ROUTES_KEY));
  const [routes, setRoutes] = useState<KongRouteDisplay[]>(initialCached.current || []);
  const [loading, setLoading] = useState(!initialCached.current);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  const fetchRoutes = useCallback(async (isSilent = false) => {
    if (!session?.accessToken) {
      if (mounted.current) setLoading(false);
      return;
    }
    if (!isSilent && !memoryCache.get(CACHE_ROUTES_KEY)) setLoading(true);
    try {
      const res = await fetch("/api/v1/observability/kong-routes", {
        headers: { Authorization: `Bearer ${session.accessToken}` },
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      if (mounted.current) {
        if (data.data?.length > 0) {
          memoryCache.set(CACHE_ROUTES_KEY, data.data);
          setRoutes(data.data);
          setError(null);
        } else if (data.error) {
          setError(`Kong Admin: ${data.error}`);
          setRoutes([]);
        }
      }
    } catch {
      if (mounted.current) {
        setError("Kong Admin API unreachable");
        setRoutes([]);
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [session?.accessToken]);

  useEffect(() => {
    mounted.current = true;
    const hasCached = Boolean(memoryCache.get(CACHE_ROUTES_KEY));
    if (memoryCache.isFresh(CACHE_ROUTES_KEY, 15_000)) {
      fetchRoutes(true);
    } else {
      fetchRoutes(hasCached);
    }
    const interval = setInterval(() => fetchRoutes(true), 30_000);
    return () => {
      mounted.current = false;
      clearInterval(interval);
    };
  }, [fetchRoutes]);

  return { routes, loading, error, refresh: () => fetchRoutes(false) };
}

// ─── useKongTraffic ───────────────────────────────────────────────────────────

export function useKongTraffic() {
  const { data: session } = useSession();
  const initialCached = useRef(memoryCache.get<KongMetrics>(CACHE_TRAFFIC_KEY));
  const [metrics, setMetrics] = useState<KongMetrics | null>(initialCached.current);
  const [loading, setLoading] = useState(!initialCached.current);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  const fetchTraffic = useCallback(async (isSilent = false) => {
    if (!session?.accessToken) {
      if (mounted.current) setLoading(false);
      return;
    }
    if (!isSilent && !memoryCache.get(CACHE_TRAFFIC_KEY)) setLoading(true);
    try {
      const res = await fetch("/api/v1/observability/kong-traffic", {
        headers: { Authorization: `Bearer ${session.accessToken}` },
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data: KongMetrics = await res.json();
      if (mounted.current) {
        memoryCache.set(CACHE_TRAFFIC_KEY, data);
        setMetrics(data);
        setError(data.error ?? null);
      }
    } catch {
      if (mounted.current) {
        setError("Kong traffic API unavailable");
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [session?.accessToken]);

  useEffect(() => {
    mounted.current = true;
    const hasCached = Boolean(memoryCache.get(CACHE_TRAFFIC_KEY));
    if (memoryCache.isFresh(CACHE_TRAFFIC_KEY, 10_000)) {
      fetchTraffic(true);
    } else {
      fetchTraffic(hasCached);
    }
    const interval = setInterval(() => fetchTraffic(true), 15_000);
    return () => {
      mounted.current = false;
      clearInterval(interval);
    };
  }, [fetchTraffic]);

  return { metrics, loading, error, refresh: () => fetchTraffic(false) };
}
