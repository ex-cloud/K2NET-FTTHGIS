export type FieldActionType =
  | "CHECK_IN"
  | "OPTICAL_MEASUREMENT"
  | "ONT_SCAN_INSTALL"
  | "SURVEY_PHOTO"
  | "STATUS_UPDATE"
  | "CHECK_OUT"
  | "CUSTOMER_SIGNOFF"
  | "MATERIAL_USAGE";

export interface FieldOfflineProjectItem {
  id: string;
  name: string;
  code: string | null;
  status: string;
}

export interface FieldOfflineTaskItem {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  ticketSource: string | null;
  assigneeId: string | null;
  latitude: number | null;
  longitude: number | null;
  dueDate: string | null;
  createdAt: string | null;
}

export interface FieldOfflineOdpItem {
  id: string;
  projectId: string;
  code: string;
  status: string;
  address: string | null;
  totalPort: number | null;
  usedPort: number | null;
  availablePort: number | null;
  latitude: number | null;
  longitude: number | null;
}

export interface FieldOfflineOntItem {
  id: string;
  serialNumber: string;
  macAddress: string | null;
  vendor: string | null;
  model: string | null;
  status: string;
  assignedTechnician: string | null;
  projectId: string | null;
  warehouseLocation: string | null;
}

export interface FieldOfflineSubscriptionItem {
  id: string;
  projectId: string | null;
  contractNumber: string;
  customerName: string;
  planName: string | null;
  status: string;
  ontSerialNumber: string | null;
}

export interface FieldOfflineConsumableItem {
  id: string;
  projectId: string | null;
  sku: string;
  name: string;
  category: string;
  unit: string;
  quantityOnHand: number;
  unitCostIdr: number;
  warehouseLocation: string | null;
}

export interface FieldOfflinePackDto {
  organizationId: string;
  organizationSlug: string;
  organizationName: string;
  selectedProjectId: string | null;
  generatedAt: string;
  geofenceWarningMeters: number;
  projects: FieldOfflineProjectItem[];
  tasks: FieldOfflineTaskItem[];
  odps: FieldOfflineOdpItem[];
  onts: FieldOfflineOntItem[];
  subscriptions?: FieldOfflineSubscriptionItem[];
  consumables?: FieldOfflineConsumableItem[];
}

export interface FieldMaterialLineRequest {
  warehouseItemId: string;
  quantityUsed: number;
}

export type FieldMeasurementSource = "MANUAL" | "BLE_OPM" | "BLE_OTDR";

export interface FieldSyncMutationRequest {
  clientMutationId: string;
  projectId: string;
  taskId?: string | null;
  actionType: FieldActionType;
  latitude?: number | null;
  longitude?: number | null;
  gpsAccuracyMeters?: number | null;
  targetLatitude?: number | null;
  targetLongitude?: number | null;
  opticalRxDbm?: number | null;
  measurementSource?: FieldMeasurementSource | null;
  measurementDeviceName?: string | null;
  mockLocationDetected?: boolean | null;
  targetStatus?: string | null;
  ontSerialNumber?: string | null;
  ontTargetStatus?: string | null;
  subscriptionId?: string | null;
  photoObjectKey?: string | null;
  surveyCategory?: string | null;
  surveyTitle?: string | null;
  notes?: string | null;
  deviceRecordedAt: string;
  signerName?: string | null;
  signerRelation?: string | null;
  signatureObjectKey?: string | null;
  materials?: FieldMaterialLineRequest[] | null;
}

export interface FieldSyncBatchRequest {
  mutations: FieldSyncMutationRequest[];
}

export interface FieldSyncMutationResult {
  clientMutationId: string;
  actionType: string;
  status: "APPLIED" | "CONFLICT_PRESERVED" | "REJECTED";
  duplicate: boolean;
  workLogId: string | null;
  targetResourceId: string | null;
  distanceToTargetMeters: number | null;
  geofenceWarning: boolean;
  message: string | null;
}

export interface FieldSyncBatchResponse {
  totalReceived: number;
  appliedCount: number;
  conflictPreservedCount: number;
  duplicateCount: number;
  rejectedCount: number;
  serverTime: string;
  results: FieldSyncMutationResult[];
}

export interface FieldWorkLogDto {
  id: string;
  projectId: string;
  taskId: string | null;
  technicianUserId: string;
  actionType: FieldActionType | string;
  latitude: number | null;
  longitude: number | null;
  gpsAccuracyMeters: number | null;
  distanceToTargetMeters: number | null;
  geofenceWarning: boolean;
  opticalRxDbm: number | null;
  measurementSource?: FieldMeasurementSource | string | null;
  measurementDeviceName?: string | null;
  mockLocationDetected?: boolean | null;
  ontSerialNumber: string | null;
  photoObjectKey: string | null;
  notes: string | null;
  deviceRecordedAt: string;
  syncedAt: string;
  syncStatus: "APPLIED" | "CONFLICT_PRESERVED" | string;
  clientMutationId: string;
}

export interface FieldOntLookupDto {
  found: boolean;
  id: string | null;
  serialNumber: string;
  macAddress: string | null;
  vendor: string | null;
  model: string | null;
  status: string | null;
  assignedTechnician: string | null;
  projectId: string | null;
  customerId: string | null;
  subscriptionId: string | null;
  warehouseLocation: string | null;
  notes: string | null;
}

export interface FieldWorkOrderMaterialDto {
  id: string;
  projectId: string;
  taskId: string;
  warehouseItemId: string;
  itemSku: string;
  itemName: string;
  unit: string;
  quantityUsed: number;
  unitCostIdr: number;
  totalCostIdr: number;
  notes: string | null;
  recordedByUserId: string;
  recordedAt: string;
}

export interface FieldCustomerSignoffDto {
  id: string;
  projectId: string;
  taskId: string | null;
  subscriptionId: string | null;
  signerName: string;
  signerRelation: string;
  signatureObjectKey: string;
  signatureSha256: string;
  baaPdfObjectKey: string | null;
  latitude: number | null;
  longitude: number | null;
  notes: string | null;
  signedAt: string;
  recordedByUserId: string;
}

export interface FieldTaskSummaryDto {
  taskId: string;
  workLogs: FieldWorkLogDto[];
  materials: FieldWorkOrderMaterialDto[];
  totalMaterialCostIdr: number;
  signoffs: FieldCustomerSignoffDto[];
}

export type OutboxSyncState =
  | "PENDING"
  | "SYNCING"
  | "SYNCED"
  | "CONFLICT_PRESERVED"
  | "FAILED";

export interface OutboxMutationRecord {
  clientMutationId: string;
  scopeKey: string;
  payload: FieldSyncMutationRequest;
  pendingPhotoId?: string | null;
  summaryLabel?: string;
  syncState: OutboxSyncState;
  attemptCount: number;
  nextRetryAt: number | null;
  lastError: string | null;
  serverMessage: string | null;
  serverWorkLogId: string | null;
  serverTargetResourceId: string | null;
  geofenceWarning: boolean;
  distanceToTargetMeters: number | null;
  createdAt: number;
  syncedAt: number | null;
}

export interface PendingPhotoRecord {
  photoId: string;
  scopeKey: string;
  clientMutationId: string;
  projectId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  uploadedObjectKey: string | null;
  createdAt: number;
}

export interface OfflinePackRecord {
  scopeKey: string;
  pack: FieldOfflinePackDto;
  downloadedAt: number;
  selectedProjectId: string | null;
}

export interface FieldSyncMetaRecord {
  scopeKey: string;
  lastSyncedAt: number | null;
  lastError: string | null;
  reauthRequired: boolean;
  syncedCountTotal: number;
  conflictCountTotal: number;
}

/** Pluggable offline storage driver (IndexedDB in browser, Native SQLite in Capacitor). */
export interface FieldStorageDriver {
  readonly driverName: string;
  saveOfflinePack(record: OfflinePackRecord): Promise<void>;
  getOfflinePack(scopeKey: string): Promise<OfflinePackRecord | null>;
  listAllOfflinePacks(): Promise<OfflinePackRecord[]>;
  putOutboxMutation(record: OutboxMutationRecord): Promise<void>;
  listOutboxMutations(scopeKey: string): Promise<OutboxMutationRecord[]>;
  getOutboxMutation(clientMutationId: string): Promise<OutboxMutationRecord | null>;
  deleteOutboxMutation(clientMutationId: string): Promise<void>;
  savePendingPhoto(record: PendingPhotoRecord): Promise<void>;
  getPendingPhoto(photoId: string): Promise<PendingPhotoRecord | null>;
  listPendingPhotos(scopeKey: string): Promise<PendingPhotoRecord[]>;
  deletePendingPhoto(photoId: string): Promise<void>;
  getSyncMeta(scopeKey: string): Promise<FieldSyncMetaRecord | null>;
  saveSyncMeta(record: FieldSyncMetaRecord): Promise<void>;
  purgeScope(scopeKey: string): Promise<void>;
  clearAll(): Promise<void>;
}

export interface PhotoWatermarkOptions {
  organizationName?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
  workOrderRef?: string | null;
  label?: string | null;
  recordedAt?: Date;
  maxWidth?: number;
  maxBytes?: number;
  applyWatermark?: boolean;
}

export interface CompressedPhotoResult {
  blob: Blob;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  watermarked: boolean;
}

export interface FieldSyncRunSummary {
  processed: number;
  applied: number;
  conflictPreserved: number;
  rejected: number;
  rejectedMessages?: string[];
  reauthRequired: boolean;
  offlineSkipped: boolean;
  error: string | null;
}

export interface FieldStorageEstimate {
  outboxCount: number;
  pendingCount: number;
  pendingPhotoCount: number;
  pendingPhotoBytes: number;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
}
