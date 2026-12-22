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
  BulkDeleteFilesResponse,
  ProjectOption,
  StorageVaultSummaryResponse,
  UpdateFileMetadataRequest,
  VaultFileItemResponse,
  VaultObjectListResponse,
} from "./file-manager-types";

function buildAuthBlobHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const token = getApiAuthToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const impSession = getImpersonationSessionId();
  if (impSession) headers["X-Impersonation-Session-Id"] = impSession;
  if (typeof window !== "undefined") {
    const slug = extractTenantSlug();
    if (slug) headers["X-Tenant-Slug"] = slug;
  }
  return headers;
}

export async function fetchAuthenticatedFileBlob(
  endpoint: "/api/v1/files/download" | "/api/v1/files/preview",
  key: string
): Promise<{ blob: Blob; contentType: string }> {
  const url = `${endpoint}?key=${encodeURIComponent(key)}`;
  const res = await fetch(url, { headers: buildAuthBlobHeaders() });
  if (!res.ok) {
    const errText = await res.text().catch(() => `HTTP ${res.status}`);
    throw new Error(errText || `HTTP ${res.status}`);
  }
  const blob = await res.blob();
  return {
    blob,
    contentType: res.headers.get("content-type") || blob.type || "application/octet-stream",
  };
}

function useFolderMutations(invalidateAll: () => void) {
  const { t } = useTranslation();

  const createFolderMutation = useMutation({
    mutationFn: (payload: { parentFolder: string; folderName: string }) =>
      apiClient<{ folder: string; category: string }>("/api/v1/files/folders", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      toast.success(t("workspace.fm_toast_folder_created", { folder: res.folder }));
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const renameFolderMutation = useMutation({
    mutationFn: (payload: { folder: string; newName: string }) =>
      apiClient<{ oldFolder: string; newFolder: string; movedFiles: number }>("/api/v1/files/folders/rename", {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      toast.success(t("workspace.fm_toast_folder_renamed", { folder: res.newFolder }));
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteFolderMutation = useMutation({
    mutationFn: (folder: string) =>
      apiClient<{ folder: string; deletedFiles: number }>("/api/v1/files/folders", {
        method: "DELETE",
        params: { folder },
      }),
    onSuccess: (res) => {
      toast.success(t("workspace.fm_toast_folder_deleted", { folder: res.folder }));
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return { createFolderMutation, renameFolderMutation, deleteFolderMutation };
}

export function useTenantFileManager(filters: {
  folder?: string;
  category: string;
  projectId: string;
  search: string;
  orphanOnly: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["tenant-file-manager-summary"] });
    void queryClient.invalidateQueries({ queryKey: ["tenant-file-manager-objects"] });
    void queryClient.invalidateQueries({ queryKey: ["tenant-file-manager-folders"] });
    void queryClient.invalidateQueries({ queryKey: ["tenant-file-trash"] });
    void queryClient.invalidateQueries({ queryKey: ["tenant-subscription"] });
  };

  const summaryQuery = useQuery({
    queryKey: ["tenant-file-manager-summary"],
    queryFn: () => apiClient<StorageVaultSummaryResponse>("/api/v1/files/summary"),
    staleTime: 20_000,
  });

  const foldersQuery = useQuery({
    queryKey: ["tenant-file-manager-folders"],
    queryFn: async () => {
      const res = await apiClient<{ folders?: string[] }>("/api/v1/files/folders");
      return Array.isArray(res?.folders) ? res.folders : [];
    },
    staleTime: 30_000,
  });

  const objectsQuery = useQuery({
    queryKey: ["tenant-file-manager-objects", filters],
    queryFn: () => {
      const params: Record<string, string | boolean> = {};
      if (filters.folder && filters.folder !== "all") params.folder = filters.folder;
      if (filters.category && filters.category !== "all") params.category = filters.category;
      if (filters.projectId && filters.projectId !== "all") params.projectId = filters.projectId;
      if (filters.search.trim()) params.search = filters.search.trim();
      if (filters.orphanOnly) params.orphanOnly = true;
      return apiClient<VaultObjectListResponse>("/api/v1/files/objects", { params });
    },
    staleTime: 15_000,
    placeholderData: (prev) => prev,
  });

  const orgSlug = typeof window !== "undefined" ? extractTenantSlug() : "";

  const projectsQuery = useQuery({
    queryKey: ["tenant-file-manager-projects", orgSlug],
    enabled: Boolean(orgSlug),
    queryFn: async () => {
      const raw = await apiClient<ProjectOption[] | { content?: ProjectOption[] }>(
        `/api/v1/organizations/${encodeURIComponent(orgSlug)}/projects`
      );
      if (Array.isArray(raw)) return raw;
      return Array.isArray(raw?.content) ? raw.content : [];
    },
    staleTime: 60_000,
  });

  const uploadMutation = useMutation({
    mutationFn: async (payload: {
      file: File;
      folder: string;
      projectId: string;
      displayName: string;
      description: string;
      tags: string;
    }) => {
      const formData = new FormData();
      formData.append("file", payload.file);
      formData.append("folder", payload.folder);
      if (payload.projectId && payload.projectId !== "none") {
        formData.append("projectId", payload.projectId);
      }
      if (payload.displayName.trim()) formData.append("displayName", payload.displayName.trim());
      if (payload.description.trim()) formData.append("description", payload.description.trim());
      if (payload.tags.trim()) formData.append("tags", payload.tags.trim());
      return apiClient<VaultFileItemResponse>("/api/v1/files/objects/upload", {
        method: "POST",
        body: formData,
      });
    },
    onSuccess: () => {
      toast.success(t("workspace.fm_toast_uploaded"));
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const updateMetadataMutation = useMutation({
    mutationFn: (payload: UpdateFileMetadataRequest) =>
      apiClient<VaultFileItemResponse>("/api/v1/files/objects/metadata", {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast.success(t("workspace.fm_toast_updated"));
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteSingleMutation = useMutation({
    mutationFn: ({ key, force }: { key: string; force: boolean }) =>
      apiClient<void>("/api/v1/files/objects", {
        method: "DELETE",
        params: { key, force },
      }),
    onSuccess: () => {
      toast.success(t("workspace.fm_toast_deleted"));
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: ({ keys, force }: { keys: string[]; force: boolean }) =>
      apiClient<BulkDeleteFilesResponse>("/api/v1/files/objects/bulk-delete", {
        method: "POST",
        body: JSON.stringify({ keys, force }),
      }),
    onSuccess: (res) => {
      toast.success(t("workspace.fm_toast_bulk_deleted", { count: res.deletedCount }));
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const { createFolderMutation, renameFolderMutation, deleteFolderMutation } =
    useFolderMutations(invalidateAll);

  const moveObjectsMutation = useMutation({
    mutationFn: (payload: { keys: string[]; targetFolder: string }) =>
      apiClient<{ movedCount: number; newKeys: string[]; skippedInUseKeys: string[]; targetFolder: string }>(
        "/api/v1/files/objects/move",
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      ),
    onSuccess: (res) => {
      toast.success(t("workspace.fm_toast_moved", { count: res.movedCount, folder: res.targetFolder }));
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const downloadFile = async (item: VaultFileItemResponse) => {
    try {
      const { blob } = await fetchAuthenticatedFileBlob("/api/v1/files/download", item.key);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = item.displayName || item.fileName || "download";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(t("workspace.fm_toast_download_failed"));
    }
  };

  return {
    summary: summaryQuery.data,
    isLoadingSummary: summaryQuery.isLoading,
    folders: foldersQuery.data ?? [],
    objects: objectsQuery.data?.items ?? [],
    isLoadingObjects: objectsQuery.isLoading,
    isFetchingObjects: objectsQuery.isFetching,
    projects: projectsQuery.data ?? [],
    refetchAll: () => {
      void summaryQuery.refetch();
      void foldersQuery.refetch();
      void objectsQuery.refetch();
    },
    uploadMutation,
    updateMetadataMutation,
    deleteSingleMutation,
    bulkDeleteMutation,
    createFolderMutation,
    renameFolderMutation,
    deleteFolderMutation,
    moveObjectsMutation,
    downloadFile,
  };
}
