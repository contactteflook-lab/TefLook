"use client";

export const ADMIN_CONNECTION_REQUIRED = "Connexion requise";
export const ADMIN_OFFLINE_ACTION_EVENT = "teflook:admin-connection-required";
export const ADMIN_LAST_SYNC_KEY = "teflook_admin_last_online_sync";

export function requireAdminConnection() {
  if (navigator.onLine) return true;
  window.dispatchEvent(new Event(ADMIN_OFFLINE_ACTION_EVENT));
  return false;
}

export async function clearAdminOfflineData() {
  const worker = navigator.serviceWorker?.controller;
  if (worker) {
    const cleared = await new Promise<boolean>((resolve) => {
      const channel = new MessageChannel();
      const finish = (success: boolean) => {
        clearTimeout(timeout);
        channel.port1.close();
        resolve(success);
      };
      const timeout = setTimeout(() => finish(false), 500);
      channel.port1.onmessage = (event) => finish(event.data === true);
      try {
        worker.postMessage({ type: "teflook-admin-clear-offline" }, [channel.port2]);
      } catch {
        finish(false);
      }
    });
    if (cleared) return;
  }
  await Promise.all(["teflook-admin-offline-v1", "teflook-admin-offline-v2"].map(
    (key) => window.caches?.delete(key).catch(() => {})
  ));
}

function offlineResponse() {
  return Response.json({ error: ADMIN_CONNECTION_REQUIRED }, {
    status: 503,
    headers: { "X-Teflook-Admin-Offline": "1" },
  });
}

// Use this for actions issued directly by the Admin UI, including WebViews
// where no service worker is controlling the page yet.
export async function adminFetch(url: string | URL, options?: RequestInit) {
  const isMutation = !["GET", "HEAD"].includes((options?.method ?? "GET").toUpperCase());
  if (isMutation && !requireAdminConnection()) return offlineResponse();
  try {
    const response = await fetch(url, options);
    if (isMutation && response.headers.has("X-Teflook-Admin-Offline")) {
      window.dispatchEvent(new Event(ADMIN_OFFLINE_ACTION_EVENT));
    }
    return response;
  } catch (error) {
    if (options?.signal?.aborted) throw error;
    if (isMutation) window.dispatchEvent(new Event(ADMIN_OFFLINE_ACTION_EVENT));
    return offlineResponse();
  }
}
