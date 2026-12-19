import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiClient, getApiAuthToken, getImpersonationSessionId } from "../lib/api-client";
import { useTenantInfo } from "./useTenantInfo";
import { resolveTimeRangeBounds } from "../components/audit/audit-time-utils";
import type {
  PageResponse,
  TenantAuditEvent,
  TenantAuditFilterState,
  TenantAuditScope,
  TenantAuditStats,
} from "../types/tenant-audit";

export interface UseTenantAuditOptions {
  scope: TenantAuditScope;
  projectId?: string;
  initialCategory?: string;
  timeRange?: string;
  autoRefreshInterval?: number; // In ms: 0 (off), 15000, 30000, 60000
}

function createDefaultFilters(initialCategory?: string): TenantAuditFilterState {
  return {
    search: "",
    category: initialCategory || "ALL",
    severity: "ALL",
    action: "",
    actorId: "",
    dateRange: {},
    page: 0,
    pageSize: 50,
  };
}

function buildTenantAuditEndpoint(
  slug: string | null | undefined,
  scope: TenantAuditScope,
  projectId: string | undefined,
  suffix = ""
): string | null {
  if (!slug) return null;
  if (scope === "PROJECT") {
    if (!projectId) return null;
    return `/api/v1/tenants/${encodeURIComponent(slug)}/projects/${encodeURIComponent(projectId)}/audit-events${suffix}`;
  }
  return `/api/v1/tenants/${encodeURIComponent(slug)}/audit-events${suffix}`;
}

async function downloadTenantAuditCsv(
  exportBase: string,
  liveParams: Record<string, string | number | boolean | undefined>,
  scope: TenantAuditScope
): Promise<void> {
  const query = new URLSearchParams();
  Object.entries(liveParams).forEach(([k, v]) => {
    if (v !== undefined && v !== "" && k !== "page" && k !== "size" && k !== "sortDirection") {
      query.append(k, String(v));
    }
  });

  const headers: Record<string, string> = {};
  const token = getApiAuthToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const impersonationId = getImpersonationSessionId();
  if (impersonationId) headers["X-Impersonation-Session-Id"] = impersonationId;

  const response = await fetch(`${exportBase}?${query.toString()}`, { headers });
  if (!response.ok) {
    throw new Error(`Ekspor gagal dengan kode ${response.status}`);
  }

  const blob = await response.blob();
  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = downloadUrl;

  const contentDisposition = response.headers.get("content-disposition");
  let filename = `audit_logs_${scope.toLowerCase()}_${Date.now()}.csv`;
  const match = contentDisposition?.match(/filename="?([^"]+)"?/);
  if (match?.[1]) filename = match[1];

  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(downloadUrl);
}

export function useTenantAudit(options: UseTenantAuditOptions) {
  const { scope, projectId, initialCategory, timeRange = "24h", autoRefreshInterval = 30000 } = options;
  const { slug } = useTenantInfo();

  const [filters, setFilters] = React.useState<TenantAuditFilterState>(() =>
    createDefaultFilters(initialCategory)
  );
  const [isExporting, setIsExporting] = React.useState(false);

  const eventsEndpoint = React.useMemo(
    () => buildTenantAuditEndpoint(slug, scope, projectId),
    [slug, scope, projectId]
  );
  const statsEndpoint = React.useMemo(
    () => buildTenantAuditEndpoint(slug, scope, projectId, "/stats"),
    [slug, scope, projectId]
  );
  const exportEndpoint = React.useMemo(
    () => buildTenantAuditEndpoint(slug, scope, projectId, "/export"),
    [slug, scope, projectId]
  );

  // --------------------------------------------------------------------------
  // 2. Build Query Params (evaluated fresh per request so Live Tail never freezes endDate)
  // --------------------------------------------------------------------------
  const buildLiveRequestParams = React.useCallback(() => {
    const params: Record<string, string | number | boolean | undefined> = {
      page: filters.page,
      size: filters.pageSize,
      sortDirection: "DESC",
    };

    if (scope === "TEAM") params.scope = "TEAM";
    if (filters.search?.trim()) params.search = filters.search.trim();
    if (filters.category && filters.category !== "ALL") params.category = filters.category;
    if (filters.severity && filters.severity !== "ALL") params.severity = filters.severity;
    if (filters.action?.trim()) params.action = filters.action.trim();
    if (filters.actorId?.trim()) params.actorId = filters.actorId.trim();

    const bounds =
      filters.dateRange?.from && filters.dateRange?.to
        ? { from: filters.dateRange.from, to: filters.dateRange.to }
        : resolveTimeRangeBounds(timeRange);

    if (bounds.from) {
      params.startDate = bounds.from.toISOString();
    }
    if (bounds.to) {
      params.endDate = bounds.to.toISOString();
    }

    return params;
  }, [filters, scope, timeRange]);

  const queryFilterKey = React.useMemo(
    () => ({
      search: filters.search,
      category: filters.category,
      severity: filters.severity,
      action: filters.action,
      actorId: filters.actorId,
      page: filters.page,
      pageSize: filters.pageSize,
      timeRange,
      customFrom: filters.dateRange?.from?.toISOString(),
      customTo: filters.dateRange?.to?.toISOString(),
    }),
    [filters, timeRange]
  );

  // --------------------------------------------------------------------------
  // 3. React Query: Fetch Events Stream
  // --------------------------------------------------------------------------
  const {
    data: eventsPage,
    isLoading: isEventsLoading,
    isFetching,
    error: eventsError,
    refetch: refetchEvents,
  } = useQuery<PageResponse<TenantAuditEvent>>({
    queryKey: ["tenant-audit-events", eventsEndpoint, slug, scope, projectId, queryFilterKey, filters.pageSize],
    queryFn: async () => {
      if (!eventsEndpoint) {
        return {
          content: [],
          totalElements: 0,
          totalPages: 0,
          size: filters.pageSize,
          number: 0,
          first: true,
          last: true,
          empty: true,
        };
      }
      return await apiClient<PageResponse<TenantAuditEvent>>(eventsEndpoint, {
        params: buildLiveRequestParams(),
      });
    },
    enabled: !!slug && (scope !== "PROJECT" || !!projectId),
    refetchInterval: autoRefreshInterval > 0 ? autoRefreshInterval : false,
    staleTime: 10 * 1000,
  });

  // --------------------------------------------------------------------------
  // 4. React Query: Fetch Summary Statistics (synchronized with scope & timeRange)
  // --------------------------------------------------------------------------
  const {
    data: stats,
    isLoading: isStatsLoading,
    refetch: refetchStats,
  } = useQuery<TenantAuditStats | null>({
    queryKey: [
      "tenant-audit-stats",
      statsEndpoint,
      slug,
      scope,
      projectId,
      timeRange,
      filters.dateRange?.from?.toISOString(),
      filters.dateRange?.to?.toISOString(),
    ],
    queryFn: async () => {
      if (!statsEndpoint) return null;
      try {
        const bounds =
          filters.dateRange?.from && filters.dateRange?.to
            ? { from: filters.dateRange.from, to: filters.dateRange.to }
            : resolveTimeRangeBounds(timeRange);
        const statsParams: Record<string, string | undefined> = {};
        if (scope === "TEAM") statsParams.scope = "TEAM";
        if (bounds.from) statsParams.startDate = bounds.from.toISOString();
        if (bounds.to) statsParams.endDate = bounds.to.toISOString();
        return await apiClient<TenantAuditStats>(statsEndpoint, { params: statsParams });
      } catch (err) {
        console.warn("Failed to fetch tenant audit stats:", err);
        return null;
      }
    },
    enabled: !!slug && (scope !== "PROJECT" || !!projectId),
    refetchInterval: autoRefreshInterval > 0 ? autoRefreshInterval : false,
    staleTime: 15 * 1000,
  });

  // --------------------------------------------------------------------------
  // 5. CSV Export Action
  // --------------------------------------------------------------------------
  const exportCsv = React.useCallback(async () => {
    if (!exportEndpoint) {
      toast.error("Tidak dapat mengekspor log: Konteks tenant belum siap.");
      return;
    }
    setIsExporting(true);
    const toastId = toast.loading("Menyiapkan berkas audit CSV...");
    try {
      await downloadTenantAuditCsv(exportEndpoint, buildLiveRequestParams(), scope);
      toast.success("Berkas audit CSV berhasil diunduh.", { id: toastId });
    } catch (err) {
      console.error("Export CSV error:", err);
      toast.error("Gagal mengunduh berkas audit CSV.", { id: toastId });
    } finally {
      setIsExporting(false);
    }
  }, [exportEndpoint, buildLiveRequestParams, scope]);

  // --------------------------------------------------------------------------
  // 6. Action Handlers
  // --------------------------------------------------------------------------
  const refetchAll = React.useCallback(() => {
    refetchEvents();
    refetchStats();
  }, [refetchEvents, refetchStats]);

  const setPage = React.useCallback((newPage: number) => {
    setFilters((prev) => ({ ...prev, page: newPage }));
  }, []);

  const resetFilters = React.useCallback(() => {
    setFilters(createDefaultFilters(initialCategory));
  }, [initialCategory]);

  return {
    events: eventsPage?.content || [],
    stats: stats || null,
    totalElements: eventsPage?.totalElements || 0,
    totalPages: eventsPage?.totalPages || 0,
    currentPage: eventsPage?.number || 0,
    pageSize: eventsPage?.size || filters.pageSize,
    isLoading: isEventsLoading || isStatsLoading,
    isFetching,
    error: eventsError,
    filters,
    setFilters,
    setPage,
    resetFilters,
    refetch: refetchAll,
    exportCsv,
    isExporting,
  };
}
