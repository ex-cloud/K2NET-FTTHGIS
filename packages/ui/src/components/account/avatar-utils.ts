import * as React from "react";

const ALLOWED_AVATAR_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_RAW_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB pre-crop limit; output is ~30-60 KB (<= 2 MB server limit)
const AVATAR_UPDATED_EVENT = "k2net-avatar-updated";

export interface AvatarAuthResolver {
  getAuthToken: () => string | null;
  resolveApiUrl?: (path: string) => string;
}

let activeAuthResolver: AvatarAuthResolver | null = null;
const avatarBlobCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 64;

/**
 * Registers the active app's Bearer token + API base origin resolver so shared Avatar
 * components across studio-admin, studio-tenant, and mobile-field can securely stream
 * tenant-isolated `/api/v1/users/{id}/avatar` images without leaking tokens in query strings.
 */
export function registerAvatarAuthResolver(resolver: AvatarAuthResolver | null): void {
  activeAuthResolver = resolver;
}

/**
 * Revokes and clears all in-memory authenticated avatar Blob URLs (called on Sign Out / Wipe
 * so switching accounts or tenants leaves zero cached avatar images in memory).
 */
export function clearAvatarBlobCache(): void {
  if (typeof URL !== "undefined") {
    for (const blobUrl of avatarBlobCache.values()) {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {
        // ignore revoke errors in non-DOM test environments
      }
    }
  }
  avatarBlobCache.clear();
}

export function emitAvatarUpdatedEvent(avatarUrl: string | null): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<{ avatarUrl: string | null }>(AVATAR_UPDATED_EVENT, {
      detail: { avatarUrl },
    })
  );
}

export function subscribeAvatarUpdatedEvent(
  listener: (avatarUrl: string | null) => void
): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => {
    const custom = event as CustomEvent<{ avatarUrl?: string | null }>;
    listener(custom.detail?.avatarUrl ?? null);
  };
  window.addEventListener(AVATAR_UPDATED_EVENT, handler);
  return () => window.removeEventListener(AVATAR_UPDATED_EVENT, handler);
}

/**
 * Client-side Layer-1 avatar optimizer:
 * - Rejects non-raster / SVG / GIF files before touching canvas.
 * - Center-crops to 1:1 square and scales down to maxDimension x maxDimension (default 512px).
 * - Exports clean JPEG (~30-60 KB) so Go storage-gateway decodes & converts to WebP (EXIF stripped).
 */
export async function optimizeAvatarImageFile(
  file: File,
  maxDimension = 512
): Promise<File> {
  const mime = (file.type || "").toLowerCase();
  if (!ALLOWED_AVATAR_MIME_TYPES.has(mime)) {
    throw new Error("INVALID_AVATAR_TYPE");
  }
  if (file.size === 0 || file.size > MAX_RAW_UPLOAD_BYTES) {
    throw new Error("AVATAR_FILE_TOO_LARGE");
  }
  if (typeof document === "undefined" || typeof URL === "undefined") {
    return file;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("AVATAR_DECODE_FAILED"));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (srcW <= 0 || srcH <= 0) {
      throw new Error("AVATAR_DECODE_FAILED");
    }

    const cropSize = Math.min(srcW, srcH);
    const offsetX = Math.floor((srcW - cropSize) / 2);
    const offsetY = Math.floor((srcH - cropSize) / 2);
    const targetSize = Math.min(cropSize, maxDimension);

    const canvas = document.createElement("canvas");
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return file;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, offsetX, offsetY, cropSize, cropSize, 0, 0, targetSize, targetSize);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), "image/jpeg", 0.9);
    });
    if (!blob) {
      return file;
    }
    return new File([blob], "avatar.jpg", { type: "image/jpeg" });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function storeCachedBlobUrl(key: string, blobUrl: string): void {
  if (avatarBlobCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = avatarBlobCache.keys().next().value;
    if (oldestKey) {
      const oldUrl = avatarBlobCache.get(oldestKey);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      avatarBlobCache.delete(oldestKey);
    }
  }
  avatarBlobCache.set(key, blobUrl);
}

/**
 * Resolves either a direct HTTPS avatar URL or a tenant-isolated `/api/v1/users/{id}/avatar`
 * proxy endpoint (fetched with Bearer JWT and cached as a local Blob URL).
 */
export function useAuthenticatedAvatarSrc(
  avatarUrl?: string | null,
  explicitToken?: string | null
): string {
  const cleanUrl = (avatarUrl || "").trim();
  const isProtectedApiPath = cleanUrl.startsWith("/api/v1/");

  const [resolvedSrc, setResolvedSrc] = React.useState<string>(() => {
    if (!cleanUrl) return "";
    if (!isProtectedApiPath) return cleanUrl;
    return avatarBlobCache.get(cleanUrl) || "";
  });

  React.useEffect(() => {
    if (!cleanUrl) {
      setResolvedSrc("");
      return;
    }
    if (!isProtectedApiPath) {
      setResolvedSrc(cleanUrl);
      return;
    }

    const cached = avatarBlobCache.get(cleanUrl);
    if (cached) {
      setResolvedSrc(cached);
      return;
    }

    const token = explicitToken || activeAuthResolver?.getAuthToken() || null;
    if (!token) {
      setResolvedSrc("");
      return;
    }

    let active = true;
    const controller = new AbortController();
    const requestUrl = activeAuthResolver?.resolveApiUrl
      ? activeAuthResolver.resolveApiUrl(cleanUrl)
      : cleanUrl;

    void fetch(requestUrl, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!active || !blob || blob.size === 0) return;
        const blobUrl = URL.createObjectURL(blob);
        storeCachedBlobUrl(cleanUrl, blobUrl);
        setResolvedSrc(blobUrl);
      })
      .catch(() => {
        if (active) setResolvedSrc("");
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [cleanUrl, isProtectedApiPath, explicitToken]);

  return resolvedSrc;
}
