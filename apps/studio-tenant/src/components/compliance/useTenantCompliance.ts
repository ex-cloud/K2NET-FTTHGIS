import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import {
  apiClient,
  getApiAuthToken,
  getImpersonationSessionId,
} from "../../lib/api-client";
import { extractTenantSlug } from "../../lib/keycloak-config";
import type {
  ComplianceDocumentItem,
  OrganizationComplianceSummary,
} from "./compliance-types";

function buildBlobHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const token = getApiAuthToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const imp = getImpersonationSessionId();
  if (imp) headers["X-Impersonation-Session-Id"] = imp;
  if (typeof window !== "undefined") {
    const slug = extractTenantSlug();
    if (slug) headers["X-Tenant-Slug"] = slug;
  }
  return headers;
}

export async function fetchTenantComplianceBlob(
  documentId: string,
  mode: "preview" | "download",
  version?: number
): Promise<{ blob: Blob; contentType: string }> {
  const q = version ? `?version=${version}` : "";
  const url = `/api/v1/compliance-documents/${documentId}/${mode}${q}`;
  const res = await fetch(url, { headers: buildBlobHeaders() });
  if (!res.ok) {
    const text = await res.text().catch(() => `HTTP ${res.status}`);
    throw new Error(text || `HTTP ${res.status}`);
  }
  const blob = await res.blob();
  return {
    blob,
    contentType: res.headers.get("content-type") || blob.type || "application/octet-stream",
  };
}

export function useTenantCompliance(enabled = true) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const summaryQuery = useQuery<OrganizationComplianceSummary>({
    queryKey: ["tenant-compliance-documents"],
    enabled,
    queryFn: () => apiClient<OrganizationComplianceSummary>("/api/v1/compliance-documents"),
    staleTime: 30_000,
  });

  const uploadMutation = useMutation({
    mutationFn: async (payload: { documentId: string; file: File; notes?: string }) => {
      const fd = new FormData();
      fd.append("file", payload.file);
      if (payload.notes?.trim()) fd.append("notes", payload.notes.trim());
      return apiClient<ComplianceDocumentItem>(
        `/api/v1/compliance-documents/${payload.documentId}/upload`,
        { method: "POST", body: fd }
      );
    },
    onSuccess: () => {
      toast.success(t("workspace.kyc_toast_uploaded"));
      void queryClient.invalidateQueries({ queryKey: ["tenant-compliance-documents"] });
      void queryClient.invalidateQueries({ queryKey: ["tenant-file-manager-summary"] });
      void queryClient.invalidateQueries({ queryKey: ["tenant-file-manager-objects"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const downloadDocument = async (doc: ComplianceDocumentItem, version?: number) => {
    try {
      const { blob } = await fetchTenantComplianceBlob(doc.id, "download", version);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = doc.fileName || `${doc.docCode}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(t("workspace.fm_toast_download_failed"));
    }
  };

  return {
    summary: summaryQuery.data,
    isLoading: summaryQuery.isLoading,
    isFetching: summaryQuery.isFetching,
    refetch: () => void summaryQuery.refetch(),
    uploadMutation,
    downloadDocument,
  };
}
