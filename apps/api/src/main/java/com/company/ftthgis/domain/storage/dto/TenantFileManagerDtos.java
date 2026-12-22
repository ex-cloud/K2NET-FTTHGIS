package com.company.ftthgis.domain.storage.dto;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class TenantFileManagerDtos {

    private TenantFileManagerDtos() {}

    public record FolderUsageBreakdown(
            String folder,
            String category,
            int fileCount,
            long totalBytes
    ) {}

    public record StorageVaultSummaryResponse(
            String tenantSlug,
            String bucket,
            long totalBytes,
            double totalSizeMb,
            int effectiveMaxStorageGb,
            long effectiveMaxStorageBytes,
            int packageBoosterStorageGb,
            double usedPercentage,
            int totalFiles,
            int inUseFiles,
            int orphanFiles,
            long orphanBytes,
            int trashFiles,
            long trashBytes,
            List<FolderUsageBreakdown> folderBreakdown
    ) {}

    public record VaultFileItemResponse(
            UUID metadataId,
            String key,
            String fileName,
            String displayName,
            String folder,
            String category,
            String contentType,
            long sizeBytes,
            String sha256Checksum,
            String description,
            List<String> tags,
            UUID projectId,
            String projectName,
            boolean inUse,
            String referencedBy,
            boolean orphan,
            boolean previewable,
            String uploadedBy,
            Instant lastModified
    ) {}

    public record VaultObjectListResponse(
            String tenantSlug,
            int totalCount,
            long totalBytes,
            List<VaultFileItemResponse> items
    ) {}

    public record UpdateFileMetadataRequest(
            String key,
            String displayName,
            String description,
            List<String> tags,
            UUID projectId
    ) {}

    public record BulkDeleteFilesRequest(
            List<String> keys,
            boolean force
    ) {}

    public record BulkDeleteFilesResponse(
            int deletedCount,
            List<String> deletedKeys,
            List<String> skippedInUseKeys
    ) {}

    public record CreateFolderRequest(
            String parentFolder,
            String folderName
    ) {}

    public record CreateFolderResponse(
            String folder,
            String category
    ) {}

    public record VaultFolderListResponse(
            String tenantSlug,
            List<String> folders
    ) {}

    public record MoveFilesRequest(
            List<String> keys,
            String targetFolder
    ) {}

    public record MoveFilesResponse(
            int movedCount,
            List<String> newKeys,
            List<String> skippedInUseKeys,
            String targetFolder
    ) {}

    public record RenameFolderRequest(
            String folder,
            String newName
    ) {}

    public record RenameFolderResponse(
            String oldFolder,
            String newFolder,
            int movedFiles
    ) {}

    public record DeleteFolderResponse(
            String folder,
            int deletedFiles
    ) {}

    public record FileBinaryPayload(
            byte[] bytes,
            String contentType,
            String fileName
    ) {}

    public record TrashItemDto(
            UUID id,
            UUID trashBatchId,
            String batchRootFolder,
            String itemType,
            String originalObjectKey,
            String trashObjectKey,
            String originalFolder,
            String displayName,
            String fileName,
            String category,
            String contentType,
            long sizeBytes,
            String sha256Checksum,
            List<String> tags,
            String description,
            UUID projectId,
            String projectName,
            String deletedBy,
            Instant deletedAt,
            String deleteReason,
            int retentionDays,
            Instant purgeAfterAt,
            long daysRemaining
    ) {}

    public record TrashListResponse(
            String tenantSlug,
            int totalCount,
            long totalBytes,
            List<TrashItemDto> items
    ) {}

    public record RestoreTrashResponse(
            UUID trashId,
            String restoredKey,
            String restoredFolder,
            String fileName,
            String sha256Checksum,
            boolean sha256Verified,
            boolean renamed
    ) {}

    public record RestoreBatchResponse(
            UUID batchId,
            String batchRootFolder,
            int restoredCount,
            List<RestoreTrashResponse> items
    ) {}

    public record PurgeTrashResponse(
            UUID trashId,
            String purgedKey,
            long reclaimedBytes
    ) {}

    public record EmptyTrashResponse(
            int purgedCount,
            long reclaimedBytes
    ) {}

    public record VaultRetentionPolicyDto(
            int legalComplianceDays,
            int technicalBillingDays,
            int mediaExportsDays,
            String updatedBy,
            Instant updatedAt
    ) {}

    public record UpdateVaultRetentionPolicyRequest(
            int legalComplianceDays,
            int technicalBillingDays,
            int mediaExportsDays
    ) {}
}
