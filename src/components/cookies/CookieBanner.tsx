"use client";

import React from "react";
import { Check, Settings2, ShieldCheck } from "lucide-react";
import { useCookieConsent } from "@/lib/cookies";
import { useTefLookLanguage } from "@/lib/teflook-language";
import { cn } from "@/lib/utils";

export function CookieBanner() {
  const { hasConsented, isMounted, acceptAll, rejectOptional, openSettingsModal } = useCookieConsent();
  const { locale, direction, t } = useTefLookLanguage();

  // Guard: Never render on server or during initial client hydration pass
  if (!isMounted || hasConsented) {
    return null;
  }

  const isAr = locale === "ar";

  return (
    <aside
      aria-label={t("cookies.bannerTitle")}
      role="region"
      dir={direction}
      className={cn(
        // Anchored to bottom-left on LTR, bottom-right on RTL
        "fixed z-50 bottom-3 inset-x-3 sm:inset-x-auto sm:bottom-4",
        isAr ? "sm:right-4" : "sm:left-4",
        "w-auto sm:w-[360px] max-w-sm",
        "animate-in fade-in slide-in-from-bottom-4 duration-300"
      )}
    >
      <div className="relative overflow-hidden rounded-2xl border border-[#E6E1D8] bg-white/95 backdrop-blur-md p-3.5 sm:p-4 shadow-xl shadow-black/10">
        {/* Header & Icon */}
        <div className="flex items-center gap-2 mb-1.5">
          <div className="grid size-6 shrink-0 place-items-center rounded-lg bg-[#E8F1EF] text-[#2E6F65]">
            <ShieldCheck size={14} aria-hidden="true" />
          </div>
          <span className="font-display text-xs font-bold text-[#1E293B]">
            {t("cookies.bannerTitle")}
          </span>
        </div>

        {/* Concise 1-2 Lines of Text */}
        <p
          className={cn(
            "text-[12px] leading-snug text-muted-foreground",
            isAr && "font-sans leading-normal"
          )}
        >
          {t("cookies.bannerShortText")}
        </p>

        {/* Compact Action Row */}
        <div className="flex items-center gap-2 pt-2.5 mt-2.5 border-t border-[#F1ECE4]">
          {/* 1. Accept */}
          <button
            type="button"
            onClick={acceptAll}
            className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-[#2E6F65] hover:bg-[#245951] py-1.5 px-3 text-xs font-bold text-white shadow-xs hover:scale-[1.02] active:scale-[0.98] transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2E6F65]"
          >
            <Check size={13} className="stroke-[3]" />
            <span>{t("cookies.accept")}</span>
          </button>

          {/* 2. Refuse / Reject Optional */}
          <button
            type="button"
            onClick={rejectOptional}
            className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#D3E4E0] bg-[#E8F1EF] py-1.5 px-2.5 text-xs font-semibold text-[#2E6F65] hover:bg-[#D3E4E0] hover:text-[#245951] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2E6F65]"
          >
            <span>{t("cookies.reject")}</span>
          </button>

          {/* 3. Options / Customize Modal */}
          <button
            type="button"
            onClick={openSettingsModal}
            className="inline-flex items-center justify-center gap-1 rounded-xl border border-transparent py-1.5 px-1.5 text-xs font-bold text-[#2E6F65] hover:bg-[#E8F1EF] hover:text-[#245951] transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2E6F65]"
          >
            <Settings2 size={13} />
            <span>{t("cookies.options")}</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
