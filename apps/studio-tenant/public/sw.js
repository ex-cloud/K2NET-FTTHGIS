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
const SHELL_CACHE_NAME = `${SHELL_CACHE_PREFIX}v4`;

const PRECACHE_SHELL_URLS = [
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

function extractShellAssetUrls(htmlText) {
  const urls = new Set();
  const regex = /(?:src|href)=["'](\/assets\/[^"'?#]+)["']/g;
  let match = regex.exec(htmlText);
  while (match) {
    if (match[1]) urls.add(match[1]);
    match = regex.exec(htmlText);
  }
  return Array.from(urls);
}

async function cacheStaticUrl(cache, urlPath) {
  try {
    const existing = await cache.match(urlPath);
    if (existing) return true;
    const resp = await fetch(urlPath, { credentials: "same-origin" });
    if (resp && resp.ok && resp.type === "basic") {
      await cache.put(urlPath, resp);
      return true;
    }
  } catch {
    // non-fatal for secondary asset
  }
  return false;
}

async function precacheShell() {
  const cache = await caches.open(SHELL_CACHE_NAME);
  // /index.html MUST succeed so a broken/offline install never wipes a working previous cache
  const indexResp = await fetch("/index.html", {
    cache: "reload",
    credentials: "same-origin",
  });
  if (!indexResp || !indexResp.ok || indexResp.type !== "basic") {
    throw new Error("Failed to precache /index.html shell");
  }
  const indexHtml = await indexResp.clone().text();
  await cache.put("/index.html", indexResp);

  const assetUrls = extractShellAssetUrls(indexHtml);
  await Promise.allSettled([
    ...PRECACHE_SHELL_URLS.map((u) => cacheStaticUrl(cache, u)),
    ...assetUrls.map((u) => cacheStaticUrl(cache, u)),
  ]);
}

async function warmFieldShellUrls(rawUrls) {
  const cache = await caches.open(SHELL_CACHE_NAME);
  const existingIndex = await cache.match("/index.html");
  if (!existingIndex) {
    await precacheShell().catch(() => {});
  }

  const safePaths = [];
  for (const raw of Array.isArray(rawUrls) ? rawUrls : []) {
    try {
      const parsed = new URL(raw, self.location.origin);
      if (
        parsed.origin === self.location.origin &&
        !isExcludedPath(parsed.pathname) &&
        (parsed.pathname === "/index.html" || isStaticAssetPath(parsed.pathname))
      ) {
        safePaths.push(parsed.pathname);
      }
    } catch {
      // ignore invalid URL
    }
  }

  const uniquePaths = Array.from(new Set([...PRECACHE_SHELL_URLS, ...safePaths]));
  await Promise.allSettled(uniquePaths.map((p) => cacheStaticUrl(cache, p)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheShell().then(() => self.skipWaiting()));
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
  if (!data) return;
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (data.type === "WARM_FIELD_SHELL") {
    event.waitUntil(warmFieldShellUrls(data.urls));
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
          const fallback = await cache.match("/index.html", { ignoreSearch: true });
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
