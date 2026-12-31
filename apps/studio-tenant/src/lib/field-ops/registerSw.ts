export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt(): Promise<void>;
}

type InstallListener = (promptEvent: BeforeInstallPromptEvent | null) => void;

const FIELD_SHELL_CACHE_NAME = "k2net-field-shell-v4";

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
const installListeners = new Set<InstallListener>();
let swRegistered = false;

function notifyInstallListeners(): void {
  installListeners.forEach((listener) => listener(deferredInstallPrompt));
}

function registerServiceWorkerNow(): void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const isSecureOrigin =
    window.location.protocol === "https:" ||
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";
  if (!isSecureOrigin) return;

  navigator.serviceWorker
    .register("/sw.js", { scope: "/", updateViaCache: "none" })
    .then((reg) => {
      void reg.update().catch(() => {});
    })
    .catch(() => {
      // Non-fatal: PWA offline shell unavailable in this browser context
    });
}

export function initFieldPwaLifecycle(): void {
  if (typeof window === "undefined" || swRegistered) return;
  swRegistered = true;

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event as BeforeInstallPromptEvent;
    notifyInstallListeners();
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    notifyInstallListeners();
  });

  if (document.readyState === "complete") {
    registerServiceWorkerNow();
  } else {
    window.addEventListener("load", registerServiceWorkerNow, { once: true });
  }
}

function collectLoadedStaticAssetUrls(): string[] {
  if (typeof window === "undefined") return [];
  const origin = window.location.origin;
  const urls = new Set<string>([
    "/index.html",
    "/manifest.webmanifest",
    "/icons/field-icon.svg",
    "/icons/field-icon-192.png",
    "/icons/field-icon-512.png",
  ]);

  if (typeof performance !== "undefined" && typeof performance.getEntriesByType === "function") {
    const entries = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    for (const entry of entries) {
      if (!entry?.name || !entry.name.startsWith(origin)) continue;
      const pathname = entry.name.slice(origin.length).split("?")[0] || "";
      if (pathname.startsWith("/assets/") || pathname.startsWith("/icons/")) {
        urls.add(pathname);
      }
    }
  }
  return Array.from(urls);
}

/**
 * Ensures `/index.html` and all currently loaded static `/assets/*` bundles for `/field`
 * are cached inside `k2net-field-shell-v4` so offline cold reloads work on the very first visit.
 * Strictly NEVER caches `/api/*`, `/auth/*`, or `/webhooks/*`.
 */
export async function warmFieldOfflineShell(): Promise<void> {
  if (typeof window === "undefined" || navigator.onLine === false) return;
  const urls = collectLoadedStaticAssetUrls();

  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.ready;
      const worker = reg.active ?? navigator.serviceWorker.controller;
      if (worker) {
        worker.postMessage({ type: "WARM_FIELD_SHELL", urls });
        return;
      }
    }
  } catch {
    // fallback to direct Cache API warm-up below
  }

  if (typeof caches === "undefined") return;
  try {
    const cache = await caches.open(FIELD_SHELL_CACHE_NAME);
    await Promise.allSettled(
      urls.map(async (u) => {
        if (await cache.match(u)) return;
        const resp = await fetch(u, { credentials: "same-origin" });
        if (resp.ok && resp.type === "basic") {
          await cache.put(u, resp);
        }
      })
    );
  } catch {
    // non-fatal cache warm-up failure
  }
}

export function subscribeInstallPrompt(listener: InstallListener): () => void {
  installListeners.add(listener);
  listener(deferredInstallPrompt);
  return () => {
    installListeners.delete(listener);
  };
}

export async function triggerPwaInstallPrompt(): Promise<boolean> {
  if (!deferredInstallPrompt) return false;
  await deferredInstallPrompt.prompt();
  const choice = await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  notifyInstallListeners();
  return choice.outcome === "accepted";
}

export function isRunningAsStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  const standaloneMedia =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone = Boolean(
    (navigator as Navigator & { standalone?: boolean }).standalone
  );
  return standaloneMedia || iosStandalone;
}
