export interface FolderUsageBreakdown {
  folder: string;
  category: string;
  fileCount: number;
  totalBytes: number;
}

export interface StorageVaultSummaryResponse {
  tenantSlug: string;
  bucket: string;
  totalBytes: number;
  totalSizeMb: number;
  effectiveMaxStorageGb: number;
  effectiveMaxStorageBytes: number;
  packageBoosterStorageGb: number;
  usedPercentage: number;
  totalFiles: number;
  inUseFiles: number;
  orphanFiles: number;
  orphanBytes: number;
  trashFiles?: number;
  trashBytes?: number;
  folderBreakdown: FolderUsageBreakdown[];
}

export interface VaultFileItemResponse {
  metadataId: string | null;
  key: string;
  fileName: string;
  displayName: string;
  folder: string;
  category: string;
  contentType: string;
  sizeBytes: number;
  sha256Checksum: string | null;
  description: string | null;
  tags: string[];
  projectId: string | null;
  projectName: string | null;
  inUse: boolean;
  referencedBy: string | null;
  orphan: boolean;
  previewable: boolean;
  uploadedBy: string | null;
  lastModified: string | null;
}

export interface VaultObjectListResponse {
  tenantSlug: string;
  totalCount: number;
  totalBytes: number;
  items: VaultFileItemResponse[];
}

export interface UpdateFileMetadataRequest {
  key: string;
  displayName: string;
  description: string | null;
  tags: string[];
  projectId: string | null;
}

export interface BulkDeleteFilesResponse {
  deletedCount: number;
  deletedKeys: string[];
  skippedInUseKeys: string[];
}

export interface ProjectOption {
  id: string;
  name: string;
}

export interface TrashItemDto {
  id: string;
  trashBatchId: string | null;
  batchRootFolder: string | null;
  itemType: "FILE" | "FOLDER_ITEM";
  originalObjectKey: string;
  trashObjectKey: string;
  originalFolder: string;
  displayName: string;
  fileName: string;
  category: string;
  contentType: string;
  sizeBytes: number;
  sha256Checksum: string | null;
  tags: string[];
  description: string | null;
  projectId: string | null;
  projectName: string | null;
  deletedBy: string;
  deletedAt: string;
  deleteReason: string | null;
  retentionDays: number;
  purgeAfterAt: string;
  daysRemaining: number;
}

export interface TrashListResponse {
  tenantSlug: string;
  totalCount: number;
  totalBytes: number;
  items: TrashItemDto[];
}

export interface RestoreTrashResponse {
  trashId: string;
  restoredKey: string;
  restoredFolder: string;
  fileName: string;
  sha256Checksum: string | null;
  sha256Verified: boolean;
  renamed: boolean;
}

export interface RestoreBatchResponse {
  batchId: string;
  batchRootFolder: string;
  restoredCount: number;
  items: RestoreTrashResponse[];
}

export interface PurgeTrashResponse {
  trashId: string;
  purgedKey: string;
  reclaimedBytes: number;
}

export interface EmptyTrashResponse {
  purgedCount: number;
  reclaimedBytes: number;
}

export interface VaultRetentionPolicyDto {
  legalComplianceDays: number;
  technicalBillingDays: number;
  mediaExportsDays: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface UpdateVaultRetentionPolicyRequest {
  legalComplianceDays: number;
  technicalBillingDays: number;
  mediaExportsDays: number;
}

export const CANONICAL_UPLOAD_FOLDERS: ReadonlyArray<{ value: string; labelKey: string }> = [
  { value: "documents/legal", labelKey: "workspace.fm_cat_legal" },
  { value: "documents/technical", labelKey: "workspace.fm_cat_technical" },
  { value: "documents/compliance", labelKey: "workspace.fm_cat_compliance" },
  { value: "documents/billing", labelKey: "workspace.fm_cat_billing" },
  { value: "network/assets", labelKey: "workspace.fm_cat_network_assets" },
  { value: "tasks/attachments", labelKey: "workspace.fm_cat_tasks" },
  { value: "cad-annotations", labelKey: "workspace.fm_cat_survey_photos" },
  { value: "exports", labelKey: "workspace.fm_cat_exports" },
];

export const CATEGORY_FILTER_OPTIONS: ReadonlyArray<{ value: string; labelKey: string }> = [
  { value: "all", labelKey: "workspace.fm_cat_all" },
  { value: "LEGAL", labelKey: "workspace.fm_cat_legal" },
  { value: "TECHNICAL", labelKey: "workspace.fm_cat_technical" },
  { value: "COMPLIANCE", labelKey: "workspace.fm_cat_compliance" },
  { value: "BILLING", labelKey: "workspace.fm_cat_billing" },
  { value: "SURVEY_PHOTOS", labelKey: "workspace.fm_cat_survey_photos" },
  { value: "NETWORK_ASSETS", labelKey: "workspace.fm_cat_network_assets" },
  { value: "TASKS", labelKey: "workspace.fm_cat_tasks" },
  { value: "EXPORTS", labelKey: "workspace.fm_cat_exports" },
  { value: "BRANDING", labelKey: "workspace.fm_cat_branding" },
];

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(2)} ${units[idx]}`;
}

export function getCategoryLabelKey(category: string): string {
  const found = CATEGORY_FILTER_OPTIONS.find((c) => c.value === category);
  return found ? found.labelKey : "workspace.fm_cat_technical";
}
