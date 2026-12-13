"use client";

import { useEffect } from "react";
import { ADMIN_BASE_PATH } from "@/lib/admin-config";

const STORAGE_VERSION_KEY = "teflook_storage_version";
const CURRENT_STORAGE_VERSION = "v2_reset_2026";

function isPreservedAuthKey(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return (
    lower.startsWith("sb-") ||
    lower.includes("auth") ||
    lower.includes("token") ||
    lower.includes("teflook_admin")
  );
}

function clearNonAuthCookies() {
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
    if (!name || isPreservedAuthKey(name)) continue;

    for (const domain of domains) {
      const domainAttr = domain ? `; domain=${domain}` : "";
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domainAttr}`;
    }
  }
}

function clearNonAuthStorage(storage: Storage) {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && key !== STORAGE_VERSION_KEY && !isPreservedAuthKey(key)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      storage.removeItem(key);
    }
  } catch {}
}

export function StorageResetter() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    async function runResetIfNeeded() {
      try {
        const storedVersion = window.localStorage.getItem(STORAGE_VERSION_KEY);
        if (storedVersion === CURRENT_STORAGE_VERSION) return;

        // 1. Clear non-auth cookies, localStorage, and sessionStorage (preserve sb-*, auth, token, teflook_admin)
        clearNonAuthCookies();
        clearNonAuthStorage(window.localStorage);
        clearNonAuthStorage(window.sessionStorage);

        // 2. Keep the Admin PWA registration even before it subscribes to push.
        if ("serviceWorker" in navigator) {
          try {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(
              regs.map(async (reg) => {
                if (new URL(reg.scope).pathname === ADMIN_BASE_PATH) return;
                const isAdminPushScope =
                  reg.scope.includes(ADMIN_BASE_PATH) ||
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
      } catch {
        try {
          window.localStorage.setItem(STORAGE_VERSION_KEY, CURRENT_STORAGE_VERSION);
        } catch {}
      }
    }

    void runResetIfNeeded();
  }, []);

  return null;
}
