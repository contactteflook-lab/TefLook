"use client";

import { useEffect } from "react";

const STORAGE_VERSION_KEY = "teflook_storage_version";
const CURRENT_STORAGE_VERSION = "v2_reset_2026";

function clearAllCookies() {
  if (typeof document === "undefined" || !document.cookie) return;
  const cookies = document.cookie.split(";");
  const hostname = window.location.hostname;
  const domainParts = hostname.split(".");
  const domains = [
    "",
    hostname,
    domainParts.length >= 2 ? `.${domainParts.slice(-2).join(".")}` : "",
  ].filter((d, i, arr) => arr.indexOf(d) === i);

  for (const rawCookie of cookies) {
    const eqIndex = rawCookie.indexOf("=");
    const name = (eqIndex > -1 ? rawCookie.slice(0, eqIndex) : rawCookie).trim();
    if (!name) continue;

    for (const domain of domains) {
      const domainAttr = domain ? `; domain=${domain}` : "";
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domainAttr}`;
    }
  }
}

export function StorageResetter() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    let cancelled = false;

    async function runResetIfNeeded() {
      try {
        const storedVersion = window.localStorage.getItem(STORAGE_VERSION_KEY);
        if (storedVersion === CURRENT_STORAGE_VERSION) return;

        // Detect stale auth tokens before clearing so we know whether to reload
        let hadStaleAuth = false;
        if (document.cookie.includes("sb-") || document.cookie.includes("teflook_admin")) {
          hadStaleAuth = true;
        }
        try {
          for (let i = 0; i < window.localStorage.length; i++) {
            const k = window.localStorage.key(i) || "";
            if (k.startsWith("sb-") || k.startsWith("teflook_admin")) {
              hadStaleAuth = true;
              break;
            }
          }
        } catch {}

        // 1. Clear cookies, localStorage, and sessionStorage
        clearAllCookies();
        try {
          window.localStorage.clear();
        } catch {}
        try {
          window.sessionStorage.clear();
        } catch {}

        // 2. Unregister outdated service workers (preserve active admin push SW)
        if ("serviceWorker" in navigator) {
          try {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(
              regs.map(async (reg) => {
                const isAdminPushScope =
                  reg.scope.includes("/tl-k9x4m-control-7v2p") ||
                  reg.active?.scriptURL.includes("/admin-sw.js");
                if (isAdminPushScope && reg.pushManager) {
                  const sub = await reg.pushManager.getSubscription().catch(() => null);
                  if (sub) return;
                }
                await reg.unregister().catch(() => {});
              })
            );
          } catch {}
        }

        // 3. Clear Cache Storage
        if ("caches" in window) {
          try {
            const keys = await window.caches.keys();
            await Promise.all(keys.map((key) => window.caches.delete(key)));
          } catch {}
        }

        // 4. Persist current storage version so this runs only once per device
        try {
          window.localStorage.setItem(STORAGE_VERSION_KEY, CURRENT_STORAGE_VERSION);
        } catch {}

        if (!cancelled && hadStaleAuth) {
          window.location.reload();
        }
      } catch {
        try {
          window.localStorage.setItem(STORAGE_VERSION_KEY, CURRENT_STORAGE_VERSION);
        } catch {}
      }
    }

    void runResetIfNeeded();

    return () => {
      cancelled = true;
    };
  }, []);

  return null;
}
