const DATA_CACHE = "teflook-admin-offline-v1";
const LOGIN_PATH = `${ADMIN_PATH}/login`;
const SESSION_PATH = "/api/admin/auth/session";
const OWNER_KEY = new URL(`${ADMIN_PATH}/__offline-owner`, self.location.origin).href;
const MAX_SESSION_AGE = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 180;
const CONNECTION_REQUIRED = "Connexion requise";

// Keep credentials, exports, diagnostics and automation out of the cache.
const PUBLIC_READS = new Set([
  "/api/checkout-fields", "/api/faqs", "/api/products", "/api/reviews", "/api/settings",
]);
const ADMIN_READS = new Set([
  SESSION_PATH, "/api/admin/ai-assistant/conversations", "/api/admin/customer-persona",
  "/api/admin/customer-persona/whatsapp", "/api/admin/design-hub", "/api/admin/finance",
  "/api/admin/instagram-preview", "/api/admin/staff", "/api/admin/whatsapp-inbox",
  "/api/admin/whatsapp-notifications", "/api/analytics/funnel", "/api/categories",
  "/api/contact", "/api/coupons", "/api/hunter", "/api/hunter/draft", "/api/newsletter",
  "/api/orders", "/api/research", "/api/research/settings", "/api/upsells",
]);

let generation = 0;
let cacheQueue = Promise.resolve();

function withCache(operation) {
  const result = cacheQueue.then(operation);
  cacheQueue = result.catch(() => {});
  return result;
}

function clearOfflineData() {
  generation++;
  return withCache(() => caches.delete(DATA_CACHE));
}

self.addEventListener("message", (event) => {
  if (event.data?.type !== "teflook-admin-clear-offline" ||
      !event.source?.url || !isAdminPath(new URL(event.source.url).pathname)) return;
  event.waitUntil(clearOfflineData().then(() => event.ports[0]?.postMessage(true)));
});

async function readOwner(cache) {
  return (await cache.match(OWNER_KEY))?.json();
}

function isPrefetch(request) {
  return request.headers.has("Next-Router-Prefetch") ||
    request.headers.has("Next-Router-Segment-Prefetch") ||
    /prefetch/i.test(request.headers.get("Sec-Purpose") || request.headers.get("Purpose") || "");
}

function isReadEndpoint(url) {
  return PUBLIC_READS.has(url.pathname) || ADMIN_READS.has(url.pathname) ||
    /^\/api\/admin\/ai-assistant\/conversations\/[^/]+$/.test(url.pathname) ||
    (url.pathname === "/api/admin/data-backup" && url.searchParams.get("format") === "counts");
}

function isCacheable(request, url, response) {
  const type = response.headers.get("content-type") || "";
  if (isAdminPath(url.pathname)) {
    return request.mode === "navigate" ? type.includes("text/html") :
      request.headers.has("RSC") && type.includes("text/x-component");
  }
  return isReadEndpoint(url) && type.includes("application/json") && request.mode !== "navigate";
}

function staticFlightKey(url) {
  const route = new URL(url);
  route.searchParams.delete("_rsc");
  const key = new URL(`${ADMIN_PATH}/__offline-flight`, self.location.origin);
  key.searchParams.set("route", route.pathname + route.search);
  return key.href;
}

async function rememberResponse(request, response, user, requestGeneration) {
  return withCache(async () => {
    if (requestGeneration !== generation) return false;
    let cache = await caches.open(DATA_CACHE);
    let owner = await readOwner(cache);
    if (user && owner?.user !== user) {
      await caches.delete(DATA_CACHE);
      cache = await caches.open(DATA_CACHE);
      owner = { user, syncedAt: 0 };
    }
    if (!owner || (!user && Date.now() - owner.syncedAt > MAX_SESSION_AGE)) return false;

    // A prerendered Flight payload contains the full route and can be reused
    // from different source pages. Dynamic patches need an exact request match.
    const isStaticFlight = request.headers.has("RSC") &&
      response.headers.get("x-nextjs-prerender") === "1" &&
      !/\bnext-url\b/i.test(response.headers.get("vary") || "");
    let key = request;
    if (isStaticFlight) {
      key = new Request(staticFlightKey(request.url));
    } else if (response.redirected) {
      key = new Request(response.url, { headers: request.headers });
    }
    await cache.put(key, response);
    if (user) {
      owner.syncedAt = Date.now();
      if (request.mode === "navigate") owner.lastDocument = key.url;
      await cache.put(OWNER_KEY, Response.json(owner));
    }
    const entries = await cache.keys();
    const evictable = entries.filter(({ url }) => url !== OWNER_KEY &&
      url !== owner.lastDocument && new URL(url).pathname !== SESSION_PATH);
    await Promise.all(evictable.slice(0, Math.max(0, entries.length - MAX_ENTRIES))
      .map((entry) => cache.delete(entry)));
    return true;
  });
}

async function tellClient(event, type) {
  if (!event.clientId) return;
  const client = await self.clients.get(event.clientId);
  client?.postMessage({ type });
}

function offlineJson() {
  return Response.json({ error: CONNECTION_REQUIRED }, {
    status: 503,
    headers: { "X-Teflook-Admin-Offline": "1", "Cache-Control": "no-store" },
  });
}

function offlineDocument() {
  return new Response(`<!doctype html><html lang="fr"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hors connexion · TefLook Admin</title>
<style>
:root{color-scheme:light dark}body{font:1rem system-ui;margin:0;min-height:100dvh;display:grid;place-items:center;background:#edf3f2;color:#182b2d}
main{padding:1.5rem}h1{font-size:1.25rem}a{color:#245c5e}a+a{margin-inline-start:1rem}
@media(prefers-color-scheme:dark){body{background:#0b0f10;color:#edf2f3}a{color:#87d7cb}}
</style>
<main><h1>Hors connexion</h1><p>Cette page est indisponible dans le cache.</p>
<a href="${ADMIN_PATH}">Ouvrir la console</a><a href="">Réessayer</a></main></html>`,
  { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

async function offlineRead(request, url) {
  const cache = await caches.open(DATA_CACHE);
  const owner = await readOwner(cache);
  if (!owner || Date.now() - owner.syncedAt > MAX_SESSION_AGE || url.pathname === LOGIN_PATH) return;
  const cached = await cache.match(request);
  if (cached) return cached;
  if (request.headers.has("RSC")) {
    return cache.match(staticFlightKey(url), { ignoreVary: true });
  }
  // The Android wrapper and installed PWA launch at the Admin root. Staff may
  // have been redirected to a different permitted landing page while online.
  if (request.mode === "navigate" && url.pathname === ADMIN_PATH &&
      owner.lastDocument && owner.lastDocument !== request.url &&
      await cache.match(owner.lastDocument)) {
    return Response.redirect(owner.lastDocument, 302);
  }
}

async function serveAdminRequest(event, url) {
  const { request } = event;
  const isRead = request.method === "GET" && !request.headers.has("range") && !isPrefetch(request);
  const isApi = url.pathname.startsWith("/api/");
  const isLogout = request.method === "POST" &&
    (url.pathname === "/api/admin/auth/logout" || url.pathname === "/api/admin/logout");
  if (isLogout) await clearOfflineData().catch(() => {});
  const requestGeneration = generation;

  let response;
  try {
    if (self.navigator.onLine === false) throw new TypeError(CONNECTION_REQUIRED);
    response = await fetch(request, { cache: "no-store" });
  } catch (error) {
    if (request.signal.aborted || error?.name === "AbortError") throw error;
    if (isPrefetch(request)) return offlineJson();
    await tellClient(event, "teflook-admin-offline").catch(() => {});
    if (isRead && (!isApi || isReadEndpoint(url))) {
      const cached = await withCache(() => offlineRead(request, url)).catch(() => null);
      if (cached) return cached;
    }
    return request.mode === "navigate" ? offlineDocument() : offlineJson();
  }

  const finalUrl = response.url ? new URL(response.url) : url;
  if (finalUrl.pathname === LOGIN_PATH || (url.pathname === SESSION_PATH && [401, 403].includes(response.status))) {
    await clearOfflineData().catch(() => {});
    return response;
  }

  const user = response.headers.get("X-Teflook-Admin-Cache-User");
  if (isRead && response.ok && finalUrl.origin === self.location.origin &&
      isCacheable(request, finalUrl, response) &&
      (user || (isApi && PUBLIC_READS.has(url.pathname))) &&
      (!response.redirected || request.mode === "navigate")) {
    const stored = await rememberResponse(request, response.clone(), user, requestGeneration).catch(() => false);
    if (stored) await tellClient(event, "teflook-admin-synced").catch(() => {});
  }
  return response;
}
