"use client";

import React, { useEffect, useState } from "react";
import { ChevronUp } from "lucide-react";
import { useTefLookLanguage } from "@/lib/teflook-language";
import { useCookieConsent } from "@/lib/cookies";
import {
  fetchSiteSettings,
  type SiteSettings,
  type WhatsAppPosition,
} from "@/lib/site-settings";
import { cn } from "@/lib/utils";

export function BackToTopButton({ isVisible }: { isVisible: boolean }) {
  const { locale } = useTefLookLanguage();
  const { hasConsented } = useCookieConsent();
  const [whatsappPosition, setWhatsappPosition] = useState<WhatsAppPosition>("right");

  useEffect(() => {
    // Sync WhatsApp position so BackToTop stays on the opposite bottom corner
    fetchSiteSettings().then((s) => {
      if (s?.whatsapp_position) {
        setWhatsappPosition(s.whatsapp_position);
      }
    });

    const handleSettingsUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<SiteSettings>;
      if (customEvent.detail?.whatsapp_position) {
        setWhatsappPosition(customEvent.detail.whatsapp_position);
      }
    };

    const handleStorageUpdate = () => {
      fetchSiteSettings().then((s) => {
        if (s?.whatsapp_position) {
          setWhatsappPosition(s.whatsapp_position);
        }
      });
    };

    window.addEventListener("teflook:settings-updated", handleSettingsUpdate);
    window.addEventListener("storage", handleStorageUpdate);

    return () => {
      window.removeEventListener("teflook:settings-updated", handleSettingsUpdate);
      window.removeEventListener("storage", handleStorageUpdate);
    };
  }, []);

  const isAr = locale === "ar";
  // Opposite corner of the WhatsApp floating button
  const isLeftCorner = whatsappPosition === "right";
  const label = isAr ? "العودة إلى الأعلى" : "Retour en haut";

  // Keep clean spacing above the mobile cookie banner when unconsented
  const bottomOffsetClass = !hasConsented
    ? "bottom-40 sm:bottom-6"
    : "bottom-5 sm:bottom-6";

  const handleScrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <button
      type="button"
      onClick={handleScrollToTop}
      aria-label={label}
      aria-hidden={!isVisible}
      inert={!isVisible}
      title={label}
      className={cn(
        "fixed z-40 w-11 h-11 rounded-full bg-[#4b9797]/85 hover:bg-[#3a7d7d] backdrop-blur-md border border-white/40 text-white shadow-[0_8px_22px_-4px_rgba(0,0,0,0.28)] flex items-center justify-center transition-[opacity,transform,translate,scale,background-color] duration-200 motion-reduce:transition-none active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer",
        bottomOffsetClass,
        hasConsented
          ? "max-md:[body:has([data-mobile-order-bar])_&]:bottom-[calc(6rem+env(safe-area-inset-bottom))]"
          : "max-md:[body:has([data-mobile-order-bar])_&]:bottom-[max(10rem,calc(6rem+env(safe-area-inset-bottom)))]",
        isLeftCorner ? "left-4 sm:left-6" : "right-4 sm:right-6",
        isVisible
          ? "opacity-100 hover:-translate-y-0.5"
          : "opacity-0 transform-[translateY(12px)] pointer-events-none"
      )}
    >
      <ChevronUp size={20} strokeWidth={2.2} aria-hidden="true" />
    </button>
  );
}
