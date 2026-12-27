import { ADMIN_BASE_PATH, ADMIN_LOGIN_PATH } from "@/lib/admin-config";
import { playPushNotificationSound } from "@/lib/notification-sound";

type AdminFcmBridge = {
  registerToken(token: string): Promise<void>;
  openNotification(url: string): boolean;
  receiveNotification(data: unknown): void;
};

declare global {
  interface Window {
    teflookAdminFcm?: AdminFcmBridge;
  }
}

async function updateToken(method: "POST" | "DELETE", token: string) {
  const response = await fetch("/api/admin/push/fcm", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`Admin FCM registration request failed (${response.status})`);
}

export function connectAdminFcmBridge(navigate: (url: string) => void) {
  let accepting = true;
  let pending = Promise.resolve();
  const registeredTokens = new Set<string>();

  const bridge: AdminFcmBridge = {
    receiveNotification(data) {
      if (accepting) playPushNotificationSound(data);
    },
    registerToken(token) {
      if (!accepting) return Promise.reject(new Error("Admin FCM bridge is unavailable"));
      const operation = pending.then(async () => {
        if (!accepting) throw new Error("Admin FCM bridge is unavailable");
        await updateToken("POST", token);
        registeredTokens.add(token);
        for (const previousToken of registeredTokens) {
          if (previousToken === token) continue;
          await updateToken("DELETE", previousToken);
          registeredTokens.delete(previousToken);
        }
      });
      pending = operation.catch(() => {});
      return operation;
    },
    openNotification(url) {
      if (!accepting) return false;
      let target: URL;
      try {
        target = new URL(url, window.location.origin);
      } catch {
        return false;
      }
      if ((target.origin !== window.location.origin && target.origin !== "https://teflook.com") ||
          (target.pathname !== ADMIN_BASE_PATH && !target.pathname.startsWith(`${ADMIN_BASE_PATH}/`)) ||
          target.pathname === ADMIN_LOGIN_PATH) return false;

      navigate(`${target.pathname}${target.search}${target.hash}`);
      return true;
    },
  };

  function disconnect() {
    accepting = false;
    if (window.teflookAdminFcm === bridge) delete window.teflookAdminFcm;
  }

  window.teflookAdminFcm = bridge;
  window.dispatchEvent(new Event("teflook:admin-fcm-ready"));

  return {
    disconnect,
    async unregister() {
      disconnect();
      await pending;
      await Promise.all([...registeredTokens].map((token) => updateToken("DELETE", token)));
    },
  };
}
