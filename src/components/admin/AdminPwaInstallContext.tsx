"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { ADMIN_BASE_PATH } from "@/lib/admin-config";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface AdminPwaInstallContextValue {
  isStandalone: boolean;
  isIosSafari: boolean;
  installing: boolean;
  canInstall: boolean;
  promptInstall: () => Promise<"accepted" | "dismissed" | "unavailable">;
}

const AdminPwaInstallContext = createContext<AdminPwaInstallContextValue>({
  isStandalone: false,
  isIosSafari: false,
  installing: false,
  canInstall: false,
  promptInstall: async () => "unavailable",
});

export function AdminPwaInstallProvider({ children }: { children: React.ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIosSafari, setIsIosSafari] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia?.("(display-mode: standalone)");
    const checkStandalone = () =>
      Boolean(mediaQuery?.matches) ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);

    setIsStandalone(checkStandalone());

    const ua = window.navigator.userAgent;
    const isIos = /iPhone|iPad|iPod/i.test(ua);
    const isSafari = /Version\/.*Safari\//i.test(ua);
    setIsIosSafari(isIos && isSafari);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsStandalone(true);
      setDeferredPrompt(null);
    };

    const handleDisplayModeChange = () => {
      setIsStandalone(checkStandalone());
    };

    const handleWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type === "teflook-admin-client-state") {
        event.ports[0]?.postMessage({
          standalone: checkStandalone(),
          url: window.location.href,
        });
      }
    };

    const clearBadgeOnOpen = () => {
      if (checkStandalone() && document.visibilityState === "visible") {
        void navigator.clearAppBadge?.().catch(() => {});
      }
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);
    mediaQuery?.addEventListener?.("change", handleDisplayModeChange);
    document.addEventListener("visibilitychange", clearBadgeOnOpen);
    clearBadgeOnOpen();

    const serviceWorker = navigator.serviceWorker;
    serviceWorker?.addEventListener("message", handleWorkerMessage);
    void serviceWorker
      ?.register("/admin-sw.js", { scope: ADMIN_BASE_PATH })
      .catch(() => {});

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
      mediaQuery?.removeEventListener?.("change", handleDisplayModeChange);
      document.removeEventListener("visibilitychange", clearBadgeOnOpen);
      serviceWorker?.removeEventListener("message", handleWorkerMessage);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<
    "accepted" | "dismissed" | "unavailable"
  > => {
    if (!deferredPrompt || installing) return "unavailable";
    setInstalling(true);
    setDeferredPrompt(null);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setIsStandalone(true);
      }
      return choice.outcome;
    } catch {
      return "unavailable";
    } finally {
      setInstalling(false);
    }
  }, [deferredPrompt, installing]);

  return (
    <AdminPwaInstallContext.Provider
      value={{
        isStandalone,
        isIosSafari,
        installing,
        canInstall: Boolean(deferredPrompt) && !isStandalone,
        promptInstall,
      }}
    >
      {children}
    </AdminPwaInstallContext.Provider>
  );
}

export function useAdminPwaInstall() {
  return useContext(AdminPwaInstallContext);
}
