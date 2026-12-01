import { useState, useCallback, useEffect } from "react";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { httpClient } from "@/lib/httpClient";

export interface TenantApiKeyInventoryItem {
  id: string;
  name: string;
  tokenType: "SERVICE_ACCOUNT" | "PAT" | string;
  ownerUserId?: string | null;
  ownerEmail?: string | null;
  organizationSlug?: string | null;
  keyPrefix: string;
  tokenLast4?: string | null;
  maskedKey?: string | null;
  scopes: string[];
  allowedCidrs?: string | null;
  isActive: boolean;
  lastUsedAt?: string | null;
  lastUsedIp?: string | null;
  expiresAt?: string | null;
  revokedAt?: string | null;
  revokedBy?: string | null;
  revokeReason?: string | null;
  createdAt?: string | null;
  expiringSoon?: boolean;
  daysUntilExpiry?: number | null;
}

export function useOrgTenantApiKeys(orgIdentifier: string) {
  const { t } = useTranslation();
  const [tenantApiKeys, setTenantApiKeys] = useState<TenantApiKeyInventoryItem[]>([]);
  const [loadingTenantApiKeys, setLoadingTenantApiKeys] = useState(false);

  const fetchTenantApiKeys = useCallback(async () => {
    if (!orgIdentifier) return;
    try {
      setLoadingTenantApiKeys(true);
      const res = await httpClient(
        `/api/v1/system/security/api-tokens/organizations/${encodeURIComponent(orgIdentifier)}`
      );
      if (!res.ok) {
        throw new Error(t("security.tenant_api_inventory.toast_load_error"));
      }
      const raw = await res.json();
      const normalized: TenantApiKeyInventoryItem[] = (Array.isArray(raw) ? raw : []).map(
        (item: Record<string, unknown>) => ({
          id: String(item.id || ""),
          name: String(item.name || ""),
          tokenType: String(item.tokenType || "SERVICE_ACCOUNT"),
          ownerUserId: item.ownerUserId ? String(item.ownerUserId) : null,
          ownerEmail: item.ownerEmail ? String(item.ownerEmail) : null,
          organizationSlug: item.organizationSlug ? String(item.organizationSlug) : null,
          keyPrefix: String(item.keyPrefix || "k2_live"),
          tokenLast4: item.tokenLast4 ? String(item.tokenLast4) : null,
          maskedKey: item.maskedKey ? String(item.maskedKey) : null,
          scopes: Array.isArray(item.scopes) ? (item.scopes as string[]) : [],
          allowedCidrs: item.allowedCidrs ? String(item.allowedCidrs) : null,
          isActive: Boolean(item.isActive ?? item.active),
          lastUsedAt: item.lastUsedAt ? String(item.lastUsedAt) : null,
          lastUsedIp: item.lastUsedIp ? String(item.lastUsedIp) : null,
          expiresAt: item.expiresAt ? String(item.expiresAt) : null,
          revokedAt: item.revokedAt ? String(item.revokedAt) : null,
          revokedBy: item.revokedBy ? String(item.revokedBy) : null,
          revokeReason: item.revokeReason ? String(item.revokeReason) : null,
          createdAt: item.createdAt ? String(item.createdAt) : null,
          expiringSoon: Boolean(item.expiringSoon),
          daysUntilExpiry: typeof item.daysUntilExpiry === "number" ? item.daysUntilExpiry : null,
        })
      );
      setTenantApiKeys(normalized);
    } catch (err: unknown) {
      console.error("Failed to fetch tenant API keys inventory:", err);
      toast.error(err instanceof Error ? err.message : t("security.tenant_api_inventory.toast_load_error"));
    } finally {
      setLoadingTenantApiKeys(false);
    }
  }, [orgIdentifier, t]);

  useEffect(() => {
    void fetchTenantApiKeys();
  }, [fetchTenantApiKeys]);

  const handleEmergencyRevoke = useCallback(
    async (tokenId: string, reason: string) => {
      const res = await httpClient(
        `/api/v1/system/security/api-tokens/organizations/${encodeURIComponent(orgIdentifier)}/${encodeURIComponent(tokenId)}/emergency-revoke`,
        {
          method: "POST",
          body: JSON.stringify({ reason: reason.trim() }),
        }
      );

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        const msg = (errBody as { message?: string }).message || t("security.tenant_api_inventory.toast_revoked_error");
        toast.error(msg);
        throw new Error(msg);
      }

      toast.success(t("security.tenant_api_inventory.toast_revoked_success"));
      await fetchTenantApiKeys();
    },
    [orgIdentifier, fetchTenantApiKeys, t]
  );

  return {
    tenantApiKeys,
    loadingTenantApiKeys,
    fetchTenantApiKeys,
    handleEmergencyRevoke,
  };
}
