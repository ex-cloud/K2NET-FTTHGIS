

import { useState, useEffect, useCallback, useRef } from "react";
import { useSession } from "@/lib/auth-compat";

export interface KeycloakEvent {
  time: number;
  type: string;
  userId: string;
  clientId: string;
  details?: { ipAddress?: string; [key: string]: string | undefined };
}

export interface ServiceConnection {
  service: string;
  status: "CONNECTED" | "DISCONNECTED";
  latency: string;
  detail: string;
}

export interface EdgeAuthTelemetry {
  loginSuccessCount: number;
  loginFailedCount: number;
  rateLimitedCount: number;
  avgLatencyMs: number;
}

export interface KeycloakStats {
  totalUsers: number;
  activeSessions: number;
  failedLogins24h: number;
  status: string;
  realm: string;
  connections: ServiceConnection[];
  edgeAuthTelemetry?: EdgeAuthTelemetry;
}

const DEFAULT_STATS: KeycloakStats = {
  totalUsers: 0,
  activeSessions: 0,
  failedLogins24h: 0,
  status: "loading",
  realm: "ftth-realm",
  connections: [],
};

import { memoryCache } from "@/lib/memoryCache";

const CACHE_KEY = "obs:keycloak_data";

interface KeycloakCacheData {
  events: KeycloakEvent[];
  stats: KeycloakStats;
}

export function useKeycloakObservability() {
  const { data: session } = useSession();
  const cached = memoryCache.get<KeycloakCacheData>(CACHE_KEY);
  const [events, setEvents] = useState<KeycloakEvent[]>(cached?.events || []);
  const [stats, setStats] = useState<KeycloakStats>(cached?.stats || DEFAULT_STATS);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  const fetchData = useCallback(async (isSilent = false) => {
    if (!session?.accessToken) {
      setLoading(false);
      return;
    }

    if (!isSilent && !memoryCache.get(CACHE_KEY)) setLoading(true);

    try {
      const headers = { Authorization: `Bearer ${session.accessToken}` };

      const [eventsRes, statsRes] = await Promise.all([
        fetch("/api/v1/system/keycloak/events", { headers, cache: "no-store" }),
        fetch("/api/v1/system/keycloak/stats", { headers, cache: "no-store" }),
      ]);

      if (!eventsRes.ok || !statsRes.ok) {
        throw new Error("Keycloak observability API unavailable");
      }

      const eventsData = await eventsRes.json();
      const statsData = await statsRes.json();

      if (mounted.current) {
        const ev = Array.isArray(eventsData) ? eventsData : [];
        memoryCache.set(CACHE_KEY, { events: ev, stats: statsData });
        setEvents(ev);
        setStats(statsData);
        setError(null);
      }
    } catch (err) {
      if (mounted.current) {
        setError(err instanceof Error ? err.message : "Keycloak API unavailable — showing estimates");
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [session?.accessToken]);

  useEffect(() => {
    mounted.current = true;
    const hasCached = Boolean(memoryCache.get(CACHE_KEY));
    if (memoryCache.isFresh(CACHE_KEY, 15_000)) {
      fetchData(true);
    } else {
      fetchData(hasCached);
    }
    const interval = setInterval(() => fetchData(true), 30_000);
    return () => {
      mounted.current = false;
      clearInterval(interval);
    };
  }, [fetchData]);

  // Format event type to readable label
  function formatEventType(type: string): { label: string; severity: "success" | "error" | "warning" | "info" } {
    const map: Record<string, { label: string; severity: "success" | "error" | "warning" | "info" }> = {
      LOGIN:           { label: "Login Success",           severity: "success" },
      LOGOUT:          { label: "Logout",                  severity: "info"    },
      REFRESH_TOKEN:   { label: "Token Refresh",           severity: "info"    },
      CODE_TO_TOKEN:   { label: "Code-to-Token Exchange",  severity: "info"    },
      LOGIN_ERROR:     { label: "Login Failed",            severity: "error"   },
      CLIENT_LOGIN:    { label: "Client Login",            severity: "info"    },
      INTROSPECT_TOKEN:{ label: "Token Introspection",     severity: "info"    },
      REGISTER:        { label: "New User Registration",   severity: "success" },
    };
    return map[type] ?? { label: type, severity: "info" };
  }

  // Format unix timestamp to readable string
  function formatEventTime(timestamp: number): string {
    return new Date(timestamp).toLocaleString("id-ID", {
      day: "2-digit", month: "2-digit", year: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
  }

  return {
    events,
    stats,
    loading,
    error,
    refresh: () => fetchData(false),
    formatEventType,
    formatEventTime,
  };
}
