/* ============================================================================
 * K2NET Field Ops — Safe Static App-Shell Service Worker (ADR-0046)
 *
 * SECURITY INVARIANTS (ZERO-TRUST):
 * 1. ONLY caches static app-shell assets from self.location.origin.
 * 2. NEVER intercepts or caches /api/*, /webhooks/*, /silent-check-sso.html,
 *    /auth/*, /get_mvt_data, /tiles/*, /catalog/*, /cdn-cgi/*, or cross-origin.
 * 3. NEVER caches responses carrying Authorization headers or Cache-Control: no-store
 *    for non-shell resources; SPA HTML shell (/index.html) is static public markup
 *    with zero user/tenant secrets and is stored strictly for offline navigation fallback.
 * 4. All operational tenant data lives strictly in scoped IndexedDB (idb),
 *    which is automatically purged on Sign Out or workspace/account switch.
 * ============================================================================ */

const SHELL_CACHE_PREFIX = "k2net-field-shell-";
const SHELL_CACHE_NAME = `${SHELL_CACHE_PREFIX}v3`;

const PRECACHE_SHELL_URLS = [
  "/index.html",
  "/manifest.webmanifest",
  "/icons/field-icon-192.png",
  "/icons/field-icon-512.png",
  "/icons/field-icon.svg",
];

const NEVER_CACHE_PATH_PREFIXES = [
  "/api/",
  "/webhooks/",
  "/silent-check-sso.html",
  "/auth/",
  "/get_mvt_data",
  "/tiles/",
  "/catalog/",
  "/cdn-cgi/",
];

function isExcludedPath(pathname) {
  return NEVER_CACHE_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function isStaticAssetPath(pathname) {
  return (
    pathname.startsWith("/assets/") ||
    pathname.startsWith("/icons/") ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/favicon.ico"
  );
}

function isSafeToCache(request, response) {
  if (!response || !response.ok || response.status !== 200) return false;
  if (response.type !== "basic") return false;
  if (request.headers && request.headers.has("Authorization")) return false;
  const cc = (response.headers.get("Cache-Control") || "").toLowerCase();
  if (cc.includes("no-store") || cc.includes("private")) return false;
  return true;
}

function isSafeHtmlShell(request, response) {
  if (!response || !response.ok || response.status !== 200) return false;
  if (response.type !== "basic") return false;
  if (request.headers && request.headers.has("Authorization")) return false;
  const ct = (response.headers.get("Content-Type") || "").toLowerCase();
  return ct.includes("text/html");
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_SHELL_URLS.map((url) =>
            fetch(url, { cache: "reload", credentials: "same-origin" }).then((resp) => {
              if (resp && resp.ok && resp.type === "basic") {
                return cache.put(url, resp);
              }
              return undefined;
            })
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(SHELL_CACHE_PREFIX) && k !== SHELL_CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  const data = event && event.data;
  if (data && data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isExcludedPath(url.pathname)) return;

  // 1. SPA HTML Navigation: Network-first, always refresh /index.html shell & fallback offline
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (isSafeHtmlShell(request, response)) {
            const copy = response.clone();
            caches.open(SHELL_CACHE_NAME).then((cache) => cache.put("/index.html", copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE_NAME);
          const fallback = await cache.match("/index.html");
          if (fallback) return fallback;
          return new Response("Offline — please reconnect to load Field Operations.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        })
    );
    return;
  }

  // 2. Hashed Static Bundles & Icons: Cache-first with safe offline fallback (never rejects promise)
  if (isStaticAssetPath(url.pathname)) {
    event.respondWith(
      caches.open(SHELL_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) {
          return cached;
        }
        try {
          const networkResponse = await fetch(request);
          if (isSafeToCache(request, networkResponse)) {
            cache.put(request, networkResponse.clone());
          }
          return networkResponse;
        } catch {
          if (url.pathname === "/favicon.ico") {
            const iconFallback = await cache.match("/icons/field-icon.svg");
            if (iconFallback) return iconFallback;
          }
          return new Response("", { status: 404 });
        }
      })
    );
  }
});
