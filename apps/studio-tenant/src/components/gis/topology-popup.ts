import type { maplibregl } from "@k2net/map";
import { getApiAuthToken, getImpersonationSessionId } from "../../lib/api-client";
import { extractTenantSlug } from "../../lib/keycloak-config";

function featureKey(feat: maplibregl.MapGeoJSONFeature, idx: number): string {
  const p = feat.properties || {};
  const kind = String(p.category || p.zone_type || p.node_type || p.cable_type || "ASSET");
  return `${kind}:${String(p.code || feat.id || idx)}`;
}

function appendMetricRow(card: HTMLDivElement, label: string, value: string, valueClass = "font-mono font-semibold text-foreground") {
  const row = document.createElement("div");
  row.className = "flex items-center justify-between gap-3 text-[10px]";
  const lbl = document.createElement("span");
  lbl.className = "text-muted-foreground";
  lbl.textContent = label;
  const val = document.createElement("span");
  val.className = valueClass;
  val.textContent = value;
  row.appendChild(lbl);
  row.appendChild(val);
  card.appendChild(row);
}

function appendAnnotationPhoto(
  card: HTMLDivElement,
  photoKey: string,
  title: string,
  signal: AbortSignal,
  blobUrls: string[]
) {
  const imgWrap = document.createElement("div");
  imgWrap.className = "mt-1.5 rounded-md overflow-hidden border border-border bg-muted/40 min-h-[72px] flex items-center justify-center";
  const loading = document.createElement("span");
  loading.className = "text-[10px] text-muted-foreground";
  loading.textContent = "Loading photo…";
  imgWrap.appendChild(loading);
  card.appendChild(imgWrap);

  const headers: Record<string, string> = {};
  const token = getApiAuthToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const slug = extractTenantSlug();
  if (slug) headers["X-Tenant-ID"] = slug;
  const imp = getImpersonationSessionId();
  if (imp) headers["X-Impersonation-Session-Id"] = imp;

  void fetch(`/api/v1/network/cad/annotations/photo?key=${encodeURIComponent(photoKey)}`, {
    credentials: "include",
    headers,
    signal,
  })
    .then((res) => (res.ok ? res.blob() : null))
    .then((blob) => {
      if (signal.aborted || !blob || !blob.type.startsWith("image/")) {
        if (!signal.aborted) imgWrap.remove();
        return;
      }
      const url = URL.createObjectURL(blob);
      blobUrls.push(url);
      imgWrap.replaceChildren();
      const img = document.createElement("img");
      img.src = url;
      img.alt = title;
      img.className = "w-full max-h-36 object-cover cursor-pointer";
      img.addEventListener("click", () => window.open(url, "_blank", "noopener,noreferrer"));
      imgWrap.appendChild(img);
    })
    .catch(() => {
      if (!signal.aborted) imgWrap.remove();
    });
}

function renderAnnotationCard(
  card: HTMLDivElement,
  props: Record<string, unknown>,
  code: string,
  signal: AbortSignal,
  blobUrls: string[],
  onDeleteAnnotation?: (id: string, code: string) => void
) {
  const title = props.title ? String(props.title) : "";
  const body = props.body ? String(props.body) : "";
  const photoKey = props.photo_object_key ? String(props.photo_object_key) : "";
  const annotationId = props.id ? String(props.id) : "";
  if (title && title !== code) {
    const titleEl = document.createElement("div");
    titleEl.className = "text-[11px] font-medium text-foreground";
    titleEl.textContent = title;
    card.appendChild(titleEl);
  }
  if (body) {
    const bodyEl = document.createElement("div");
    bodyEl.className = "text-[11px] text-muted-foreground whitespace-pre-wrap break-words";
    bodyEl.textContent = body;
    card.appendChild(bodyEl);
  }
  if (photoKey) {
    appendAnnotationPhoto(card, photoKey, title || code, signal, blobUrls);
  }
  if (onDeleteAnnotation && annotationId) {
    const actions = document.createElement("div");
    actions.className = "pt-1.5 mt-1.5 border-t border-border/60 flex justify-end";
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className =
      "h-6 px-2 text-[11px] font-medium rounded-md border border-destructive/40 text-destructive hover:bg-destructive/10 transition-colors cursor-pointer";
    delBtn.textContent = "Delete Pin";
    delBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onDeleteAnnotation(annotationId, code);
    });
    actions.appendChild(delBtn);
    card.appendChild(actions);
  }
}

function renderAssetCard(card: HTMLDivElement, props: Record<string, unknown>) {
  const name = props.name ? String(props.name) : "";
  if (name) {
    const nameEl = document.createElement("div");
    nameEl.className = "text-[11px] font-medium text-muted-foreground truncate";
    nameEl.textContent = name;
    card.appendChild(nameEl);
  }

  const status = props.zone_type ? "ZONE" : String(props.status || "ACTIVE");
  const isPositive = ["ACTIVE", "COVERED", "LEAD"].includes(status.toUpperCase());
  appendMetricRow(card, "Status", status, isPositive ? "font-mono font-semibold text-primary" : "font-mono font-semibold text-muted-foreground");

  const areaSqm = props.area_sqm != null && props.area_sqm !== "" ? Number(props.area_sqm) : null;
  if (areaSqm !== null && Number.isFinite(areaSqm)) {
    const label = areaSqm >= 10000 ? `${(areaSqm / 10000).toFixed(2)} Ha` : `${Math.round(areaSqm).toLocaleString()} m²`;
    appendMetricRow(card, "Area", label);
  }

  const signalDb = props.signal_db != null && props.signal_db !== "" ? Number(props.signal_db) : null;
  if (signalDb !== null && Number.isFinite(signalDb)) {
    appendMetricRow(card, "Signal", `${signalDb.toFixed(2)} dBm`);
  }
}

export function buildTopologyPopup(
  rendered: maplibregl.MapGeoJSONFeature[],
  options?: {
    onDeleteAnnotation?: (id: string, code: string) => void;
    deleteLabel?: string;
  }
): { element: HTMLDivElement; cleanup: () => void } {
  const controller = new AbortController();
  const blobUrls: string[] = [];

  const uniqueFeatures = rendered.filter((feat, idx, arr) => {
    const key = featureKey(feat, idx);
    return arr.findIndex((other, oIdx) => featureKey(other, oIdx) === key) === idx;
  });

  const popupEl = document.createElement("div");
  popupEl.className = "min-w-[200px] max-h-[300px] overflow-y-auto space-y-2 text-[11px] font-sans text-foreground pr-1";

  uniqueFeatures.forEach((f, idx) => {
    const props = (f.properties || {}) as Record<string, unknown>;
    const isAnnotation = f.layer?.id === "ftth-annotations" || Boolean(props.category && !props.node_type && !props.zone_type);
    const type = String(props.category || props.zone_type || props.node_type || props.cable_type || "Asset");
    const code = String(props.code || f.id || "N/A");

    const card = document.createElement("div");
    card.className = idx > 0 ? "space-y-1 border-t border-border pt-2" : "space-y-1";

    const header = document.createElement("div");
    header.className = "flex items-center justify-between gap-2";
    const codeEl = document.createElement("div");
    codeEl.className = "font-mono text-xs font-semibold text-foreground";
    codeEl.textContent = code;
    const typeBadge = document.createElement("span");
    typeBadge.className = "font-mono text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground";
    typeBadge.textContent = type;
    header.appendChild(codeEl);
    header.appendChild(typeBadge);
    card.appendChild(header);

    if (isAnnotation) {
      renderAnnotationCard(card, props, code, controller.signal, blobUrls, options?.onDeleteAnnotation);
      if (options?.deleteLabel) {
        const lastBtn = card.querySelector("button");
        if (lastBtn) lastBtn.textContent = options.deleteLabel;
      }
    } else {
      renderAssetCard(card, props);
    }
    popupEl.appendChild(card);
  });

  return {
    element: popupEl,
    cleanup: () => {
      controller.abort();
      for (const url of blobUrls) URL.revokeObjectURL(url);
      blobUrls.length = 0;
    },
  };
}
