import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { httpClient } from "@/lib/httpClient";
import { getBackendBaseUrl } from "@/lib/api-config";
import { useSession } from "@/lib/auth-compat";
import type {
  ComplianceCategory,
  ComplianceDocumentItem,
  ComplianceSourceParty,
  OrganizationComplianceSummary,
} from "./compliance-types";

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const data = await res.json();
    return data?.message || data?.error || `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

export async function fetchAdminComplianceBlob(
  slug: string,
  documentId: string,
  mode: "preview" | "download",
  token?: string,
  version?: number
): Promise<{ blob: Blob; contentType: string }> {
  const baseUrl = getBackendBaseUrl();
  const q = version ? `?version=${version}` : "";
  const url = `${baseUrl}/api/v1/system/organizations/${encodeURIComponent(slug)}/compliance-documents/${documentId}/${mode}${q}`;
  const res = await httpClient(url, { method: "GET", token });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }
  const blob = await res.blob();
  return {
    blob,
    contentType: res.headers.get("content-type") || blob.type || "application/octet-stream",
  };
}

export function useAdminComplianceDocuments(slug: string) {
  const { t } = useTranslation();
  const { data: session } = useSession();
  const token = (session as { accessToken?: string } | null)?.accessToken;
  const queryClient = useQueryClient();
  const baseUrl = getBackendBaseUrl();

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-org-compliance", slug] });
    void queryClient.invalidateQueries({ queryKey: ["organizations"] });
  };

  const summaryQuery = useQuery<OrganizationComplianceSummary>({
    queryKey: ["admin-org-compliance", slug, baseUrl, token],
    enabled: Boolean(slug),
    queryFn: async () => {
      const res = await httpClient(
        `${baseUrl}/api/v1/system/organizations/${encodeURIComponent(slug)}/compliance-documents`,
        { method: "GET", token }
      );
      if (!res.ok) throw new Error(await parseErrorMessage(res));
      return (await res.json()) as OrganizationComplianceSummary;
    },
    staleTime: 20_000,
  });

  const requestDocumentMutation = useMutation({
    mutationFn: async (payload: {
      docCode: string;
      title: string;
      category: ComplianceCategory;
      mandatory: boolean;
      sourceParty: ComplianceSourceParty;
      requestInstructions?: string;
      dueDate?: string;
      expiryDate?: string;
    }) => {
      const res = await httpClient(
        `${baseUrl}/api/v1/system/organizations/${encodeURIComponent(slug)}/compliance-documents/request`,
        {
          method: "POST",
          token,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      if (!res.ok) throw new Error(await parseErrorMessage(res));
      return (await res.json()) as ComplianceDocumentItem;
    },
    onSuccess: () => {
      toast.success(t("workspace.kyc_toast_requested"));
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const uploadOfficialMutation = useMutation({
    mutationFn: async (payload: {
      documentId?: string;
      docCode?: string;
      title?: string;
      category: ComplianceCategory;
      mandatory?: boolean;
      expiryDate?: string;
      notes?: string;
      file: File;
    }) => {
      const fd = new FormData();
      fd.append("file", payload.file);
      if (payload.documentId) fd.append("documentId", payload.documentId);
      if (payload.docCode) fd.append("docCode", payload.docCode);
      if (payload.title) fd.append("title", payload.title);
      fd.append("category", payload.category);
      fd.append("mandatory", String(payload.mandatory ?? true));
      if (payload.expiryDate) fd.append("expiryDate", payload.expiryDate);
      if (payload.notes) fd.append("notes", payload.notes);

      const res = await httpClient(
        `${baseUrl}/api/v1/system/organizations/${encodeURIComponent(slug)}/compliance-documents/upload`,
        { method: "POST", token, body: fd }
      );
      if (!res.ok) throw new Error(await parseErrorMessage(res));
      return (await res.json()) as ComplianceDocumentItem;
    },
    onSuccess: () => {
      toast.success(t("workspace.kyc_toast_official_published"));
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const verifyMutation = useMutation({
    mutationFn: async (payload: { documentId: string; expiryDate?: string; notes?: string }) => {
      const res = await httpClient(
        `${baseUrl}/api/v1/system/organizations/${encodeURIComponent(slug)}/compliance-documents/${payload.documentId}/verify`,
        {
          method: "POST",
          token,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            expiryDate: payload.expiryDate || null,
            notes: payload.notes || null,
          }),
        }
      );
      if (!res.ok) throw new Error(await parseErrorMessage(res));
      return (await res.json()) as ComplianceDocumentItem;
    },
    onSuccess: () => {
      toast.success(t("workspace.kyc_toast_verified"));
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const requestRevisionMutation = useMutation({
    mutationFn: async (payload: { documentId: string; reason: string; dueDate?: string }) => {
      const res = await httpClient(
        `${baseUrl}/api/v1/system/organizations/${encodeURIComponent(slug)}/compliance-documents/${payload.documentId}/request-revision`,
        {
          method: "POST",
          token,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reason: payload.reason,
            dueDate: payload.dueDate || null,
          }),
        }
      );
      if (!res.ok) throw new Error(await parseErrorMessage(res));
      return (await res.json()) as ComplianceDocumentItem;
    },
    onSuccess: () => {
      toast.success(t("workspace.kyc_toast_revision_sent"));
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteSlotMutation = useMutation({
    mutationFn: async (documentId: string) => {
      const res = await httpClient(
        `${baseUrl}/api/v1/system/organizations/${encodeURIComponent(slug)}/compliance-documents/${documentId}`,
        { method: "DELETE", token }
      );
      if (!res.ok) throw new Error(await parseErrorMessage(res));
    },
    onSuccess: () => {
      toast.success(t("workspace.kyc_toast_deleted"));
      invalidate();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const downloadDocument = async (doc: ComplianceDocumentItem, version?: number) => {
    try {
      const { blob } = await fetchAdminComplianceBlob(slug, doc.id, "download", token, version);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = doc.fileName || `${doc.docCode}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("workspace.fm_toast_download_failed"));
    }
  };

  return {
    token,
    summary: summaryQuery.data,
    isLoading: summaryQuery.isLoading,
    isFetching: summaryQuery.isFetching,
    refetch: () => void summaryQuery.refetch(),
    requestDocumentMutation,
    uploadOfficialMutation,
    verifyMutation,
    requestRevisionMutation,
    deleteSlotMutation,
    downloadDocument,
  };
}
