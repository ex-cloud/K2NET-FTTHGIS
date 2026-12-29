import type { CompressedPhotoResult, PhotoWatermarkOptions } from "./types";

export const DEFAULT_MAX_PHOTO_WIDTH = 1600;
export const DEFAULT_MAX_PHOTO_BYTES = 800 * 1024; // 800 KB target per ADR-0046
const QUALITY_LADDER = [0.84, 0.72, 0.6, 0.48, 0.36];
const EARTH_RADIUS_METERS = 6_371_000;

export function calculateScaledDimensions(
  sourceWidth: number,
  sourceHeight: number,
  maxWidth: number = DEFAULT_MAX_PHOTO_WIDTH
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(sourceWidth));
  const safeH = Math.max(1, Math.round(sourceHeight));
  const safeMax = Math.max(320, Math.round(maxWidth));
  if (safeW <= safeMax && safeH <= safeMax) {
    return { width: safeW, height: safeH };
  }
  const scale = Math.min(safeMax / safeW, safeMax / safeH);
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

export function formatPhotoWatermarkLines(options: PhotoWatermarkOptions): string[] {
  const lines: string[] = [];
  const recorded = options.recordedAt ?? new Date();
  const isoStamp = recorded.toISOString().replace("T", " ").slice(0, 19) + " UTC";

  const orgTag =
    options.organizationName && options.organizationName.trim()
      ? options.organizationName.trim().toUpperCase().slice(0, 40)
      : "FIELD OPS";
  const headerParts: string[] = [orgTag];
  if (options.workOrderRef && options.workOrderRef.trim()) {
    headerParts.push(`WO ${options.workOrderRef.trim().slice(0, 32)}`);
  }
  if (options.label && options.label.trim()) {
    headerParts.push(options.label.trim().slice(0, 48));
  }
  lines.push(headerParts.join("  |  "));

  const metaParts: string[] = [isoStamp];
  if (
    typeof options.latitude === "number" &&
    typeof options.longitude === "number" &&
    Number.isFinite(options.latitude) &&
    Number.isFinite(options.longitude)
  ) {
    const acc =
      typeof options.accuracyMeters === "number" && Number.isFinite(options.accuracyMeters)
        ? ` (±${Math.round(options.accuracyMeters)}m)`
        : "";
    metaParts.push(
      `GPS ${options.latitude.toFixed(6)}, ${options.longitude.toFixed(6)}${acc}`
    );
  } else {
    metaParts.push("GPS unavailable");
  }
  lines.push(metaParts.join("  |  "));
  return lines;
}

export function computeHaversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

async function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Failed to decode image for field compression."));
    };
    img.src = objectUrl;
  });
}

async function canvasToJpegBlob(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (!result) {
          reject(new Error("Canvas failed to encode compressed JPEG."));
          return;
        }
        resolve(result);
      },
      "image/jpeg",
      quality
    );
  });
}

function drawWatermarkBanner(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  lines: string[]
): void {
  if (lines.length === 0) return;
  const fontSize = Math.max(14, Math.min(26, Math.round(width * 0.02)));
  const lineHeight = Math.round(fontSize * 1.45);
  const paddingX = Math.max(12, Math.round(width * 0.018));
  const paddingY = Math.max(10, Math.round(fontSize * 0.65));
  const bannerHeight = paddingY * 2 + lineHeight * lines.length;

  ctx.save();
  ctx.fillStyle = "rgba(9, 9, 11, 0.72)";
  ctx.fillRect(0, height - bannerHeight, width, bannerHeight);
  ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillStyle = "#fafafa";
  ctx.textBaseline = "top";
  lines.forEach((line, idx) => {
    ctx.fillText(line, paddingX, height - bannerHeight + paddingY + idx * lineHeight);
  });
  ctx.restore();
}

/**
 * Compresses a captured camera image to JPEG <= 800 KB and stamps a plain-text
 * GPS + timestamp + work-order audit watermark via HTML5 Canvas.
 */
export async function compressAndWatermarkPhoto(
  sourceBlob: Blob,
  options: PhotoWatermarkOptions = {}
): Promise<CompressedPhotoResult> {
  const maxWidth = options.maxWidth ?? DEFAULT_MAX_PHOTO_WIDTH;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_PHOTO_BYTES;
  const applyWatermark = options.applyWatermark ?? true;

  const img = await loadImageFromBlob(sourceBlob);
  let target = calculateScaledDimensions(
    img.naturalWidth || img.width,
    img.naturalHeight || img.height,
    maxWidth
  );

  const lines = applyWatermark ? formatPhotoWatermarkLines(options) : [];
  let bestBlob: Blob | null = null;
  let finalWidth = target.width;
  let finalHeight = target.height;

  for (let pass = 0; pass < 3; pass += 1) {
    const canvas = document.createElement("canvas");
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D canvas context unavailable for photo compression.");
    }

    ctx.drawImage(img, 0, 0, target.width, target.height);
    if (applyWatermark) {
      drawWatermarkBanner(ctx, target.width, target.height, lines);
    }

    for (const quality of QUALITY_LADDER) {
      const encoded = await canvasToJpegBlob(canvas, quality);
      bestBlob = encoded;
      finalWidth = target.width;
      finalHeight = target.height;
      if (encoded.size <= maxBytes) {
        break;
      }
    }

    if (bestBlob && bestBlob.size <= maxBytes) {
      break;
    }

    // Downscale by 25% if still over budget
    target = {
      width: Math.max(480, Math.round(target.width * 0.75)),
      height: Math.max(360, Math.round(target.height * 0.75)),
    };
  }

  if (!bestBlob) {
    throw new Error("Unable to produce compressed field photo.");
  }

  const stamp = (options.recordedAt ?? new Date()).toISOString().replace(/[:.]/g, "-");
  return {
    blob: bestBlob,
    fileName: `field-evidence-${stamp}.jpg`,
    mimeType: "image/jpeg",
    sizeBytes: bestBlob.size,
    width: finalWidth,
    height: finalHeight,
    watermarked: applyWatermark,
  };
}
