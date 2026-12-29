import { apiClient } from "../api-client";
import type {
  FieldOfflinePackDto,
  FieldOntLookupDto,
  FieldSyncBatchRequest,
  FieldSyncBatchResponse,
  FieldWorkLogDto,
} from "./types";

export interface UploadedFieldPhotoResponse {
  photoObjectKey: string;
  photoPreviewUrl: string;
  size: number;
}

export async function fetchFieldOfflinePack(
  projectId?: string
): Promise<FieldOfflinePackDto> {
  return apiClient<FieldOfflinePackDto>("/api/v1/field/offline-pack", {
    method: "GET",
    params: projectId ? { projectId } : undefined,
  });
}

export async function submitFieldSyncBatch(
  request: FieldSyncBatchRequest
): Promise<FieldSyncBatchResponse> {
  return apiClient<FieldSyncBatchResponse>("/api/v1/field/sync/batch", {
    method: "POST",
    body: JSON.stringify(request),
  });
}

export async function fetchFieldWorkLogs(params: {
  projectId?: string;
  taskId?: string;
  limit?: number;
}): Promise<FieldWorkLogDto[]> {
  return apiClient<FieldWorkLogDto[]>("/api/v1/field/work-logs", {
    method: "GET",
    params: {
      projectId: params.projectId,
      taskId: params.taskId,
      limit: params.limit,
    },
  });
}

export async function lookupFieldOntBySerial(
  serial: string
): Promise<FieldOntLookupDto> {
  return apiClient<FieldOntLookupDto>("/api/v1/field/ont/lookup", {
    method: "GET",
    params: { serial: serial.trim() },
  });
}

export async function uploadFieldSurveyPhoto(
  projectId: string,
  blob: Blob,
  fileName: string
): Promise<UploadedFieldPhotoResponse> {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_") || "field-photo.jpg";
  const formData = new FormData();
  formData.append("file", blob, safeName);

  return apiClient<UploadedFieldPhotoResponse>(
    "/api/v1/network/cad/annotations/photo",
    {
      method: "POST",
      params: { projectId },
      body: formData,
    }
  );
}
