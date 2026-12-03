"use client";

import React, { useState } from "react";
import { CheckCircle2, Download, LoaderCircle, Share, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAdminPwaInstall } from "@/components/admin/AdminPwaInstallContext";

export function AdminPwaInstallSettings() {
  const { deferredPrompt, isStandalone, isIosSafari, installing, canInstall, promptInstall } =
    useAdminPwaInstall();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  async function handleInstall() {
    setStatusMessage(null);
    const outcome = await promptInstall();
    if (outcome === "accepted") {
      setStatusMessage("Application installée avec succès !");
    } else if (outcome === "dismissed") {
      setStatusMessage("Installation annulée. Vous pourrez réessayer à tout moment.");
    }
  }

  return (
    <div className="rounded-2xl sm:rounded-3xl border border-border bg-card p-6 sm:p-8 shadow-xs space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-border">
        <div className="flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-2xl bg-[#3D998A]/15 text-[#3D998A] shrink-0">
            <Smartphone size={22} />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-foreground">
              Installation de l&apos;application
            </h2>
            <p className="text-xs text-muted-foreground">
              Installez TefLook Admin sur votre appareil pour un accès rapide plein écran et des notifications push fiables.
            </p>
          </div>
        </div>

        {isStandalone ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 size={14} />
            Application déjà installée
          </span>
        ) : (
          <Button
            type="button"
            disabled={!canInstall || installing}
            onClick={() => void handleInstall()}
            className="bg-[#3D998A] hover:bg-[#2E7D70] text-white font-bold px-5 rounded-xl cursor-pointer disabled:opacity-50"
          >
            {installing ? (
              <>
                <LoaderCircle size={15} className="animate-spin mr-2" />
                Installation...
              </>
            ) : (
              <>
                <Download size={15} className="mr-2" />
                Installer l&apos;application
              </>
            )}
          </Button>
        )}
      </div>

      {!isStandalone && isIosSafari && !deferredPrompt && (
        <div className="rounded-2xl border border-[#3D998A]/25 bg-[#F3EFE6]/50 px-4 py-3 text-xs text-foreground flex items-center gap-2 flex-wrap">
          <span>Sur Safari iOS, appuyez sur</span>
          <Share size={14} className="inline text-[#3D998A]" />
          <span>
            puis sélectionnez <strong>« Sur l&apos;écran d&apos;accueil »</strong> pour installer l&apos;application.
          </span>
        </div>
      )}

      {!isStandalone && !isIosSafari && !deferredPrompt && (
        <p className="text-xs text-muted-foreground">
          Le bouton d&apos;installation s&apos;active automatiquement dès que votre navigateur propose l&apos;installation PWA (Chrome, Edge, Android). Si l&apos;application est déjà installée sur cet appareil, ouvrez-la depuis votre écran d&apos;accueil.
        </p>
      )}

      {statusMessage && (
        <p className="text-xs font-semibold text-[#2E7D70] dark:text-[#63C7B6]">
          {statusMessage}
        </p>
      )}
    </div>
  );
}
