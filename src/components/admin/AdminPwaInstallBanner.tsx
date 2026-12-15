"use client";

import React, { useEffect, useState } from "react";
import { Download, Share, Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdminPwaInstall } from "@/components/admin/AdminPwaInstallContext";

const DISMISS_KEY = "teflook_admin_pwa_dismissed";

export function AdminPwaInstallBanner() {
  const { canInstall, isStandalone, isIosSafari, installing, promptInstall } =
    useAdminPwaInstall();
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const wasDismissed = window.localStorage.getItem(DISMISS_KEY) === "1";
      setDismissed(wasDismissed);
    } catch {
      setDismissed(false);
    }
  }, []);

  if (isStandalone || dismissed) return null;
  if (!canInstall && !installing && !isIosSafari) return null;

  function handleDismiss() {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {}
  }

  return (
    <div className="border-b border-[#3D998A]/25 bg-[#1F514C] text-white px-4 sm:px-8 py-2">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="size-8 rounded-xl bg-white/15 grid place-items-center shrink-0">
            <Smartphone size={16} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-extrabold leading-tight">
              TefLook Admin
            </p>
            {isIosSafari && !canInstall && (
              <p className="text-[11px] text-white/90 flex items-center gap-1 flex-wrap mt-0.5">
                <Share size={12} aria-hidden="true" />
                <span>
                  Partager → Sur l&apos;écran d&apos;accueil
                </span>
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {(canInstall || installing) && (
            <Button
              type="button"
              size="sm"
              disabled={installing}
              onClick={() => void promptInstall()}
              className="h-11 md:h-8 rounded-xl bg-[#FAF8F5] hover:bg-white text-[#1F514C] text-xs font-bold px-3 shadow-sm cursor-pointer"
            >
              <Download size={13} className="me-1.5" />
              Installer
            </Button>
          )}
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Masquer la bannière d'installation"
            className="grid size-11 place-items-center rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer md:size-7"
          >
            <X size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
