import { apiClient, getApiAuthToken, getImpersonationSessionId } from "../api-client";
import { extractTenantSlug } from "../keycloak-config";
import type {
  FieldCustomerSignoffDto,
  FieldOfflinePackDto,
  FieldOntLookupDto,
  FieldSyncBatchRequest,
  FieldSyncBatchResponse,
  FieldTaskSummaryDto,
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

export async function fetchFieldTaskSummary(
  taskId: string
): Promise<FieldTaskSummaryDto> {
  return apiClient<FieldTaskSummaryDto>(`/api/v1/field/tasks/${taskId}/summary`, {
    method: "GET",
  });
}

export async function regenerateFieldSignoffBaa(
  signoffId: string
): Promise<FieldCustomerSignoffDto> {
  return apiClient<FieldCustomerSignoffDto>(
    `/api/v1/field/signoffs/${signoffId}/regenerate-baa`,
    { method: "POST" }
  );
}

export function buildFieldAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const token = getApiAuthToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const imp = getImpersonationSessionId();
  if (imp) headers["X-Impersonation-Session-Id"] = imp;
  const slug = extractTenantSlug();
  if (slug && slug !== "__invalid_reserved__") headers["X-Tenant-Slug"] = slug;
  return headers;
}

export async function fetchFieldPhotoBlob(objectKey: string): Promise<Blob | null> {
  const res = await fetch(
    `/api/v1/network/cad/annotations/photo?key=${encodeURIComponent(objectKey)}`,
    {
      method: "GET",
      headers: buildFieldAuthHeaders(),
    }
  );
  if (!res.ok) return null;
  return res.blob();
}

export async function downloadFieldSignoffBaaPdf(signoffId: string): Promise<{ blob: Blob; fileName: string }> {
  const res = await fetch(`/api/v1/field/signoffs/${encodeURIComponent(signoffId)}/baa-pdf`, {
    method: "GET",
    headers: buildFieldAuthHeaders(),
  });
  if (!res.ok) {
    throw new Error(`Failed to download BAA PDF (HTTP ${res.status})`);
  }
  const cd = res.headers.get("Content-Disposition") || "";
  const match = cd.match(/filename="?([^";]+)"?/i);
  const fileName = match?.[1] || `BAA-${signoffId.slice(0, 8)}.pdf`;
  return { blob: await res.blob(), fileName };
}
