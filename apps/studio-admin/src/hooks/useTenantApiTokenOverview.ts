import { useQuery } from "@tanstack/react-query";
import { httpClient } from "@/lib/httpClient";

export interface TenantApiTokenOverviewItem {
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  activeServiceAccountKeys: number;
  activePersonalTokens: number;
  expiringWithin14Days: number;
  revokedCount: number;
  lastUsedAt?: string | null;
}

export function useTenantApiTokenOverviewSection(
  baseUrl: string,
  token: string | null | undefined,
  status: string,
) {
  const apiTokenQuery = useQuery<TenantApiTokenOverviewItem[]>({
    queryKey: ["system-api-token-overview", baseUrl, token],
    queryFn: async () => {
      if (!token) return [];
      const res = await httpClient(`${baseUrl}/system/security/api-tokens/overview`, { token });
      if (!res.ok) throw new Error("Failed to fetch tenant API token overview");
      return res.json();
    },
    enabled: status === "authenticated" && !!token,
  });

  return {
    tenantApiTokenOverview: apiTokenQuery.data || [],
    loadingTenantApiTokenOverview: apiTokenQuery.isLoading,
    refetchTenantApiTokenOverview: apiTokenQuery.refetch,
  };
}
