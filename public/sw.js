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
    url: "/tl-k9x4m-control-7v2p/orders",
    tag: "teflook-admin-alert",
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/logo-icon.png",
      badge: "/logo-icon.png",
      tag: payload.tag,
      renotify: true,
      data: { url: payload.url || "/tl-k9x4m-control-7v2p" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const adminPath = "/tl-k9x4m-control-7v2p";
  const fallbackUrl = new URL(`${adminPath}/orders`, self.location.origin);
  const isAdminUrl = (url) =>
    url.origin === fallbackUrl.origin &&
    (url.pathname === adminPath || url.pathname.startsWith(`${adminPath}/`));

  event.waitUntil((async () => {
    let target = fallbackUrl;
    try {
      const url = new URL(event.notification.data?.url, fallbackUrl);
      if (isAdminUrl(url)) target = url;
    } catch {
      // Use the orders page if the payload URL is malformed.
    }

    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const exact = windows.find((client) => client.url === target.href);
    if (exact) return exact.focus();

    const adminWindow = windows.find((client) => isAdminUrl(new URL(client.url)));
    if (adminWindow) {
      const navigated = await adminWindow.navigate(target.href).catch(() => null);
      if (navigated) return navigated.focus();
    }

    return self.clients.openWindow(target.href);
  })());
});
