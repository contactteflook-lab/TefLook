const ADMIN_PATH = "/tl-k9x4m-control-7v2p";
importScripts("/admin-offline-sw.js");
const DEFAULT_URL = new URL(`${ADMIN_PATH}/orders`, self.location.origin);
const CACHE_PREFIX = "teflook-admin-static-";
const STATIC_CACHE = `${CACHE_PREFIX}v1`;

function isAdminPath(pathname) {
  return pathname === ADMIN_PATH || pathname.startsWith(`${ADMIN_PATH}/`);
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      await Promise.all(
        keys
          .filter((key) => (key.startsWith(CACHE_PREFIX) && key !== STATIC_CACHE) ||
            (key.startsWith(DATA_CACHE_PREFIX) && key !== DATA_CACHE))
          .map((key) => caches.delete(key))
      );
    }).catch(() => {}).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (isAdminPath(url.pathname) || url.pathname.startsWith("/api/")) {
    event.respondWith(serveAdminRequest(event, url));
    return;
  }

  if (
    request.method !== "GET" ||
    request.mode === "navigate" ||
    request.headers.has("range") ||
    url.search ||
    !url.pathname.startsWith("/_next/static/")
  ) return;

  event.respondWith((async () => {
    const cache = await caches.open(STATIC_CACHE).catch(() => null);
    const cached = await cache?.match(request).catch(() => null);
    if (cached) return cached;

    const response = await fetch(request);
    // Production Next.js serves fingerprinted build assets as immutable.
    if (cache && response.ok && !response.redirected &&
        /\bimmutable\b/i.test(response.headers.get("cache-control") || "")) {
      await cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  })());
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "TefLook Admin",
    body: "Nouvelle activité sur votre boutique TefLook.",
    icon: "/logo-icon.png",
    badge: "/logo-icon.png",
    tag: "teflook-admin-alert",
    vibrate: [200, 100, 200],
    actions: [{ action: "view", title: "Voir la commande" }],
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  event.waitUntil((async () => {
    const data = payload.data;
    const hasSound = data?.soundProfile === "default" ||
      (data?.soundProfile === "order" && typeof data.orderId === "string" && data.orderId.trim());
    const windows = hasSound ? await self.clients.matchAll({ type: "window" }).catch(() => []) : [];
    const foreground = windows.find((client) => client.focused && isAdminPath(new URL(client.url).pathname));
    const usesPageAudio = foreground ? await requestPageAudio(foreground, data) : false;

    await Promise.all([
      self.registration.showNotification(payload.title, {
        body: payload.body,
        icon: payload.icon || "/logo-icon.png",
        badge: payload.badge || "/logo-icon.png",
        tag: payload.tag || "teflook-admin-alert",
        renotify: true,
        ...(usesPageAudio
          ? { silent: true }
          : { vibrate: Array.isArray(payload.vibrate) ? payload.vibrate : [200, 100, 200] }),
        actions: Array.isArray(payload.actions)
          ? payload.actions
          : [{ action: "view", title: "Voir la commande" }],
        data: { ...payload.data, url: payload.data?.url || payload.url || DEFAULT_URL.href },
      }),
      navigator.setAppBadge?.().catch(() => {}),
    ]);
  })());
});

function requestPageAudio(client, notification) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const finish = (handled) => {
      clearTimeout(timeout);
      channel.port1.close();
      resolve(handled);
    };
    const timeout = setTimeout(() => finish(false), 200);
    channel.port1.onmessage = (event) => finish(event.data === true);
    try {
      client.postMessage({ type: "teflook-admin-push-sound", notification }, [channel.port2]);
    } catch {
      finish(false);
    }
  });
}

function notificationTarget(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return DEFAULT_URL;
  try {
    const url = new URL(rawUrl, self.location.origin);
    // Existing push senders also use absolute URLs on the production origin.
    if ((url.origin === self.location.origin || url.origin === "https://teflook.com") &&
        isAdminPath(url.pathname)) {
      return new URL(`${url.pathname}${url.search}${url.hash}`, self.location.origin);
    }
  } catch {}
  return DEFAULT_URL;
}

function getClientState(client) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const finish = (state) => {
      clearTimeout(timeout);
      channel.port1.close();
      resolve(state);
    };
    const timeout = setTimeout(() => finish(null), 200);
    channel.port1.onmessage = (event) => finish(event.data);
    try {
      client.postMessage({ type: "teflook-admin-client-state" }, [channel.port2]);
    } catch {
      finish(null);
    }
  });
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  event.waitUntil(
    (async () => {
      const target = notificationTarget(event.notification.data?.url);
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const adminWindows = windows.filter(({ url }) => {
        const clientUrl = new URL(url);
        return clientUrl.origin === self.location.origin && isAdminPath(clientUrl.pathname);
      });
      // WindowClient.url can lag behind client-side navigation. Ask the page
      // for its current URL and display mode before choosing an app window.
      const clients = await Promise.all(adminWindows.map(async (client) => ({
        client,
        state: await getClientState(client),
      })));
      const installed = clients.filter(({ state }) => state?.standalone);
      const match = installed.find(({ state }) => state.url === target.href) || installed[0];

      let focused;
      if (match) {
        const client = match.state.url === target.href
          ? match.client
          : await match.client.navigate(target.href).catch(() => null);
        focused = await client?.focus().catch(() => null);
      }
      if (!focused) {
        // Let the browser launch the installed PWA when it owns this URL.
        focused = await self.clients.openWindow(target.href).catch(() => null);
      }
      if (!focused && adminWindows[0]) {
        const client = await adminWindows[0].navigate(target.href).catch(() => null);
        focused = await client?.focus().catch(() => null);
      }
      if (focused) {
        await navigator.clearAppBadge?.().catch(() => {});
      }
    })()
  );
});
