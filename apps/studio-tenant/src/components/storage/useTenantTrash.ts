import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslation } from "@k2net/i18n";
import { apiClient } from "../../lib/api-client";
import {
  formatBytes,
  type EmptyTrashResponse,
  type PurgeTrashResponse,
  type RestoreBatchResponse,
  type RestoreTrashResponse,
  type TrashListResponse,
  type UpdateVaultRetentionPolicyRequest,
  type VaultRetentionPolicyDto,
} from "./file-manager-types";

export function useTenantTrash(enabled: boolean, search: string) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["tenant-file-trash"] });
    void queryClient.invalidateQueries({ queryKey: ["tenant-file-manager-summary"] });
    void queryClient.invalidateQueries({ queryKey: ["tenant-file-manager-objects"] });
    void queryClient.invalidateQueries({ queryKey: ["tenant-file-manager-folders"] });
    void queryClient.invalidateQueries({ queryKey: ["tenant-subscription"] });
  };

  const trashQuery = useQuery({
    queryKey: ["tenant-file-trash", search],
    enabled,
    queryFn: () =>
      apiClient<TrashListResponse>("/api/v1/files/trash", {
        params: search.trim() ? { search: search.trim() } : undefined,
      }),
    staleTime: 15_000,
    placeholderData: (prev) => prev,
  });

  const retentionPolicyQuery = useQuery({
    queryKey: ["tenant-vault-retention-policy"],
    enabled,
    queryFn: () => apiClient<VaultRetentionPolicyDto>("/api/v1/files/retention-policy"),
    staleTime: 60_000,
  });

  const restoreItemMutation = useMutation({
    mutationFn: (trashId: string) =>
      apiClient<RestoreTrashResponse>(`/api/v1/files/trash/${trashId}/restore`, {
        method: "POST",
      }),
    onSuccess: (res) => {
      toast.success(
        res.renamed
          ? t("workspace.fm_trash_toast_restored_renamed", { name: res.fileName })
          : t("workspace.fm_trash_toast_restored", { name: res.fileName })
      );
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const restoreBatchMutation = useMutation({
    mutationFn: (batchId: string) =>
      apiClient<RestoreBatchResponse>(`/api/v1/files/trash/batches/${batchId}/restore`, {
        method: "POST",
      }),
    onSuccess: (res) => {
      toast.success(
        t("workspace.fm_trash_toast_batch_restored", {
          folder: res.batchRootFolder,
          count: res.restoredCount,
        })
      );
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const purgeItemMutation = useMutation({
    mutationFn: (trashId: string) =>
      apiClient<PurgeTrashResponse>(`/api/v1/files/trash/${trashId}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      toast.success(t("workspace.fm_trash_toast_purged"));
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const emptyTrashMutation = useMutation({
    mutationFn: () =>
      apiClient<EmptyTrashResponse>("/api/v1/files/trash/empty", {
        method: "DELETE",
      }),
    onSuccess: (res) => {
      toast.success(
        t("workspace.fm_trash_toast_emptied", {
          count: res.purgedCount,
          size: formatBytes(res.reclaimedBytes),
        })
      );
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const updateRetentionMutation = useMutation({
    mutationFn: (payload: UpdateVaultRetentionPolicyRequest) =>
      apiClient<VaultRetentionPolicyDto>("/api/v1/files/retention-policy", {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast.success(t("workspace.fm_trash_toast_retention_saved"));
      void queryClient.invalidateQueries({ queryKey: ["tenant-vault-retention-policy"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return {
    trashItems: trashQuery.data?.items ?? [],
    trashTotalCount: trashQuery.data?.totalCount ?? 0,
    trashTotalBytes: trashQuery.data?.totalBytes ?? 0,
    isLoadingTrash: trashQuery.isLoading,
    isFetchingTrash: trashQuery.isFetching,
    retentionPolicy: retentionPolicyQuery.data,
    refetchTrash: () => void trashQuery.refetch(),
    restoreItemMutation,
    restoreBatchMutation,
    purgeItemMutation,
    emptyTrashMutation,
    updateRetentionMutation,
  };
}
