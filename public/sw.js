// TefLook Admin Console Service Worker (scoped to /tl-k9x4m-control-7v2p)
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "TefLook Admin",
    body: "Nouvelle activité sur votre boutique TefLook.",
    icon: "/logo-icon.png",
    badge: "/logo-icon.png",
    url: "/tl-k9x4m-control-7v2p/orders",
    data: { url: "/tl-k9x4m-control-7v2p/orders" },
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

  const targetUrl =
    (payload.data && payload.data.url) ||
    payload.url ||
    "/tl-k9x4m-control-7v2p/orders";

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon || "/logo-icon.png",
      badge: payload.badge || "/logo-icon.png",
      tag: payload.tag || "teflook-admin-alert",
      renotify: true,
      vibrate: Array.isArray(payload.vibrate) ? payload.vibrate : [200, 100, 200],
      actions: Array.isArray(payload.actions)
        ? payload.actions
        : [{ action: "view", title: "Voir la commande" }],
      data: { url: targetUrl },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const adminPath = "/tl-k9x4m-control-7v2p";
  const fallbackUrl = new URL(`${adminPath}/orders`, self.location.origin);
  const isAdminPath = (pathname) =>
    pathname === adminPath || pathname.startsWith(`${adminPath}/`);

  event.waitUntil(
    (async () => {
      let target = fallbackUrl;
      try {
        const rawUrl = event.notification.data?.url;
        if (rawUrl) {
          const parsed = new URL(rawUrl, self.location.origin);
          if (isAdminPath(parsed.pathname)) {
            target = new URL(
              `${parsed.pathname}${parsed.search}${parsed.hash}`,
              self.location.origin
            );
          }
        }
      } catch {
        // Fallback to /tl-k9x4m-control-7v2p/orders
      }

      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const exact = windows.find((client) => client.url === target.href);
      if (exact && "focus" in exact) return exact.focus();

      const adminWindow = windows.find((client) => {
        try {
          const u = new URL(client.url);
          return u.origin === self.location.origin && isAdminPath(u.pathname);
        } catch {
          return false;
        }
      });
      if (adminWindow) {
        const navigated = await adminWindow.navigate(target.href).catch(() => null);
        if (navigated && "focus" in navigated) return navigated.focus();
      }

      return self.clients.openWindow(target.href);
    })()
  );
});
