"use client";

import React, { useEffect, useState } from "react";
import { Download, Share, Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const DISMISS_KEY = "teflook_admin_pwa_dismissed";

export function AdminPwaInstallBanner() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isIosSafari, setIsIosSafari] = useState(false);
  const [isStandalone, setIsStandalone] = useState(true);
  const [dismissed, setDismissed] = useState(true);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Register admin service worker scoped to /tl-k9x4m-control-7v2p
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/admin-sw.js", { scope: "/tl-k9x4m-control-7v2p" })
        .catch(() => {});
    }

    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    setIsStandalone(standalone);

    try {
      const wasDismissed = window.localStorage.getItem(DISMISS_KEY) === "1";
      setDismissed(wasDismissed);
    } catch {
      setDismissed(false);
    }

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

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  if (isStandalone || dismissed) return null;
  if (!deferredPrompt && !isIosSafari) return null;

  function handleDismiss() {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {}
  }

  async function handleInstallClick() {
    if (!deferredPrompt || installing) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setIsStandalone(true);
      }
      setDeferredPrompt(null);
    } finally {
      setInstalling(false);
    }
  }

  return (
    <div className="border-b border-[#3D998A]/25 bg-gradient-to-r from-[#2B7A6E] to-[#3D998A] text-white px-4 sm:px-8 py-2.5">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="size-8 rounded-xl bg-white/15 grid place-items-center shrink-0">
            <Smartphone size={16} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-extrabold leading-tight">
              Installer TefLook Admin sur cet appareil
            </p>
            {isIosSafari && !deferredPrompt ? (
              <p className="text-[11px] text-white/90 flex items-center gap-1 flex-wrap mt-0.5">
                <span>Appuyez sur</span>
                <Share size={12} className="inline" />
                <span>puis « Sur l&apos;écran d&apos;accueil » pour l&apos;accès rapide et les notifications.</span>
              </p>
            ) : (
              <p className="text-[11px] text-white/85 truncate">
                Accès plein écran instantané + notifications push en arrière-plan.
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {deferredPrompt && (
            <Button
              type="button"
              size="sm"
              disabled={installing}
              onClick={() => void handleInstallClick()}
              className="h-8 rounded-xl bg-[#F47B56] hover:bg-[#e56a44] text-white text-xs font-bold px-3.5 shadow-sm cursor-pointer"
            >
              <Download size={13} className="me-1.5" />
              Installer l&apos;application
            </Button>
          )}
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Masquer la bannière d'installation"
            className="grid size-7 place-items-center rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
