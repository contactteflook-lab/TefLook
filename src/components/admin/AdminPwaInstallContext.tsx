"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface AdminPwaInstallContextValue {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isStandalone: boolean;
  isIosSafari: boolean;
  installing: boolean;
  canInstall: boolean;
  promptInstall: () => Promise<"accepted" | "dismissed" | "unavailable">;
}

const AdminPwaInstallContext = createContext<AdminPwaInstallContextValue>({
  deferredPrompt: null,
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
    if (typeof window === "undefined") return;

    // Register admin service worker scoped to /tl-k9x4m-control-7v2p
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/admin-sw.js", { scope: "/tl-k9x4m-control-7v2p" })
        .catch(() => {});
    }

    const mediaQuery = window.matchMedia?.("(display-mode: standalone)");
    const checkStandalone = () =>
      Boolean(mediaQuery?.matches) ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);

    setIsStandalone(checkStandalone());

    const ua = window.navigator.userAgent;
    const isIos = /iPhone|iPad|iPod/i.test(ua);
    const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);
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

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);
    mediaQuery?.addEventListener?.("change", handleDisplayModeChange);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
      mediaQuery?.removeEventListener?.("change", handleDisplayModeChange);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<
    "accepted" | "dismissed" | "unavailable"
  > => {
    if (!deferredPrompt || installing) return "unavailable";
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setIsStandalone(true);
      }
      setDeferredPrompt(null);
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
        deferredPrompt,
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
