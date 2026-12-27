"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ADMIN_BASE_PATH } from "@/lib/admin-config";
import { useTefLookLanguage } from "@/lib/teflook-language";
import { useCookieConsent } from "@/lib/cookies";
import { cleanWhatsAppNumber, fetchSiteSettings, type SiteSettings } from "@/lib/site-settings";
import { cn } from "@/lib/utils";

const HELP_PILL_SESSION_KEY = "teflook_wa_pill_shown_v1";
const HELP_PILL_DELAY_MS = 1500;
const HELP_PILL_VISIBLE_MS = 2250;
let hasStartedHelpPill = false;

function WhatsAppHelpPill({ label, isAr }: { label: string; isAr: boolean }) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (hasStartedHelpPill) return;

    let sessionStorage: Storage | undefined;
    try {
      const storage = window.sessionStorage;
      if (storage.getItem(HELP_PILL_SESSION_KEY)) return;
      sessionStorage = storage;
    } catch {
      // The pill can still run if browser storage is unavailable.
    }

    const markSession = (value: "showing" | "shown") => {
      try {
        sessionStorage?.setItem(HELP_PILL_SESSION_KEY, value);
      } catch {
        // Storage access can fail independently of the animation.
      }
    };

    let hideTimeout: number | undefined;
    const showTimeout = window.setTimeout(() => {
      if (hasStartedHelpPill) return;
      hasStartedHelpPill = true;
      // Reserve the display before revealing the pill in case the page reloads mid-display.
      markSession("showing");
      setIsVisible(true);
      hideTimeout = window.setTimeout(() => {
        setIsVisible(false);
        markSession("shown");
      }, HELP_PILL_VISIBLE_MS);
    }, HELP_PILL_DELAY_MS);

    return () => {
      window.clearTimeout(showTimeout);
      if (hideTimeout !== undefined) {
        window.clearTimeout(hideTimeout);
        markSession("shown");
      }
    };
  }, []);

  return (
    <span
      aria-hidden="true"
      dir={isAr ? "rtl" : "ltr"}
      className={cn(
        "whitespace-nowrap rounded-full border border-white/25 bg-[#4C8F8B] px-3 py-1.5 text-xs leading-normal font-medium text-white shadow-[0_3px_10px_-3px_rgba(37,88,80,0.18)] group-hover:bg-[#589C98] sm:px-3.5 sm:py-2 sm:text-sm motion-safe:transition-[opacity,background-color] motion-safe:duration-300 motion-safe:ease-out",
        isVisible ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
      )}
    >
      {label}
    </span>
  );
}

export interface WhatsAppButtonProps {
  className?: string;
  defaultMessage?: string;
  isVisible: boolean;
}

export function WhatsAppButton({ className, defaultMessage, isVisible }: WhatsAppButtonProps) {
  const pathname = usePathname();
  const { locale } = useTefLookLanguage();
  const { hasConsented } = useCookieConsent();
  const [settings, setSettings] = useState<SiteSettings | null>(null);

  const isAdminRoute = Boolean(pathname?.startsWith(ADMIN_BASE_PATH));

  useEffect(() => {
    // Fetch live settings from Supabase / API with cache: 'no-store'
    fetchSiteSettings().then((s) => {
      if (s) setSettings(s);
    });

    // Listen to live updates if modified in admin without reload
    const handleSettingsUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<SiteSettings>;
      if (customEvent.detail) {
        setSettings(customEvent.detail);
      }
    };

    const handleStorageUpdate = () => {
      fetchSiteSettings().then((s) => {
        if (s) setSettings(s);
      });
    };

    window.addEventListener("teflook:settings-updated", handleSettingsUpdate);
    window.addEventListener("storage", handleStorageUpdate);
    return () => {
      window.removeEventListener("teflook:settings-updated", handleSettingsUpdate);
      window.removeEventListener("storage", handleStorageUpdate);
    };
  }, []);

  // Never render WhatsApp widget inside the admin console; replaced by AI Assistant
  if (isAdminRoute) return null;

  // Avoid flashing stale fallback before live settings load
  if (!settings) return null;

  // If store owner disabled WhatsApp support in admin, hide cleanly
  if (settings.whatsapp_enabled === false) return null;

  const cleanedPhone = cleanWhatsAppNumber(settings.whatsapp_phone);
  if (!cleanedPhone) return null;

  const isAr = locale === "ar";
  const helpLabel = isAr ? "تواصل معنا" : "Besoin d’aide ?";

  // Pre-filled bilingual message
  const greetingText =
    defaultMessage ||
    (isAr
      ? "مرحباً تيفلوك، أود الحصول على معلومات بخصوص منتجاتكم وتطوير مهارات الطفل."
      : "Bonjour TefLook, je souhaite avoir des informations sur vos produits et services.");

  const whatsappUrl = `https://wa.me/${cleanedPhone}?text=${encodeURIComponent(greetingText)}`;

  const isLeft = settings.whatsapp_position === "left";
  const bottomOffsetClass = !hasConsented ? "bottom-40 sm:bottom-5" : "bottom-4 sm:bottom-5";

  return (
    <aside
      aria-label="Contact WhatsApp"
      aria-hidden={!isVisible}
      inert={!isVisible}
      className={cn(
        "pointer-events-none fixed z-40 select-none transition-[opacity,transform] duration-300 motion-reduce:transition-none",
        bottomOffsetClass,
        hasConsented
          ? "max-md:[body:has([data-mobile-order-bar])_&]:bottom-[calc(6rem+env(safe-area-inset-bottom))]"
          : "max-md:[body:has([data-mobile-order-bar])_&]:bottom-[max(10rem,calc(6rem+env(safe-area-inset-bottom)))]",
        isLeft ? "left-4 sm:left-6" : "right-4 sm:right-6",
        className,
        isVisible ? "opacity-100" : "opacity-0 transform-[translateY(12px)]"
      )}
    >
      <a
        href={whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${helpLabel} — ${isAr ? "واتساب" : "WhatsApp"}`}
        title={isAr ? "تواصل مباشرة مع خدمة العملاء" : "Contacter le service client TefLook"}
        lang={isAr ? "ar" : "fr"}
        dir="ltr"
        className={cn(
          "group pointer-events-none flex items-center gap-2.5 rounded-full text-white",
          !isLeft && "flex-row-reverse"
        )}
      >
        <span
          className={cn(
            "relative grid size-13 shrink-0 place-items-center rounded-full border border-white/25 bg-[#4C8F8B] shadow-[0_3px_10px_-3px_rgba(37,88,80,0.22)] group-hover:bg-[#589C98] group-focus-visible:outline-2 group-focus-visible:outline-offset-4 group-focus-visible:outline-[#3E7975] sm:size-14 motion-safe:transition-[background-color,translate,scale] motion-safe:duration-200 motion-safe:ease-out motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:scale-[1.06] motion-safe:group-focus-visible:-translate-y-0.5 motion-safe:group-focus-visible:scale-[1.06]",
            isVisible && "pointer-events-auto"
          )}
        >
          <svg
            className="size-[31px] text-[#FFFFFF] sm:size-[33px]"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              d="M12.1 1.4a10.8 10.8 0 1 1-5.17 20.28L1.1 23.1l1.55-5.58A10.8 10.8 0 0 1 12.1 1.4ZM8.5 6.5c-.81 0-1.77.99-1.77 2.34 0 3.2 4.33 7.87 7.92 8.5 1.45.26 2.73-.57 2.96-1.43.14-.54.13-1.01-.24-1.21l-2.47-1.23c-.35-.18-.61-.1-.84.21l-.83 1.03c-.16.19-.36.21-.62.1-1.54-.69-2.74-1.81-3.56-3.31-.14-.25-.12-.46.05-.65l.72-.85c.23-.26.26-.49.13-.8L9.01 7c-.16-.36-.29-.5-.51-.5Z"
            />
          </svg>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0.5 right-0.5 size-2 rounded-full border border-[#4C8F8B] bg-[#25D366] group-hover:border-[#589C98]"
          />
        </span>
        {isVisible && <WhatsAppHelpPill label={helpLabel} isAr={isAr} />}
      </a>
    </aside>
  );
}
