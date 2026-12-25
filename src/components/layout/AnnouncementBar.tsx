"use client";

import { useEffect, useState } from "react";
import { localizeAnnouncementMessage, type PublicAnnouncement } from "@/lib/announcement";
import { TEFLOOK_TARGET_AGE } from "@/lib/teflook-age-matrix";
import { useTefLookLanguage, type Locale } from "@/lib/teflook-language";
import { cn } from "@/lib/utils";

function useLiveAnnouncement(placement: "storefront" | "product", locale?: Locale) {
  const [announcement, setAnnouncement] = useState<PublicAnnouncement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;

    async function refresh() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const endpoint = placement === "product" ? "/api/announcement?placement=product" : "/api/announcement";
        const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Announcement unavailable");
        const data: PublicAnnouncement = await response.json();
        if (!controller.signal.aborted) setAnnouncement(data);
      } catch {
        // Keep the last successful configuration until the next live read.
      } finally {
        loading = false;
      }
    }

    void refresh();
    const interval = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [placement, locale]);

  return announcement;
}

export function AnnouncementBar() {
  const { direction, locale, t } = useTefLookLanguage();
  const rawMessages = useLiveAnnouncement("storefront", locale)?.messages ?? [];
  const messages = rawMessages.map((message) => localizeAnnouncementMessage(message, locale));

  if (!messages.length) return null;

  return (
    <section dir={direction} aria-label={t("a11y.promises")}
      className="overflow-hidden bg-primary py-2 text-primary-foreground has-[:focus-visible]:overflow-x-auto motion-reduce:overflow-x-auto">
      <div className={cn(
        "announcement-track flex font-semibold has-[:focus-visible]:[animation:none]! motion-reduce:[animation:none]!",
        locale === "ar" ? "text-xs tracking-normal font-sans" : "text-[11px] uppercase tracking-[0.13em]"
      )}>
        {[0, 1].map((copy) => (
          <div key={copy} aria-hidden={copy === 1 || undefined} className={cn(
            "flex min-w-[100vw] shrink-0 items-center justify-around gap-6 whitespace-nowrap px-3 sm:gap-10 sm:px-5",
            copy === 1 && "motion-reduce:hidden"
          )}>
            {messages.map(({ id, text, href }) => href ? (
              <a key={id} href={href} dir="auto" tabIndex={copy === 1 ? -1 : undefined}
                className="underline underline-offset-2 focus-visible:outline-2">
                {text}
              </a>
            ) : <span key={id} dir="auto">{text}</span>)}
          </div>
        ))}
      </div>
    </section>
  );
}

export function ProductAnnouncementTicker({ legacyMessages }: { legacyMessages: string[] }) {
  const { direction, locale, t } = useTefLookLanguage();
  const announcement = useLiveAnnouncement("product", locale);
  if (!announcement) return null;

  const messages = announcement.configured
    ? announcement.messages.map((message) => localizeAnnouncementMessage(message, locale))
    : legacyMessages.map((text, index) => ({
      id: String(index),
      text: locale === "ar" && text === "ÂGE 3–14 ANS" ? `العمر ${TEFLOOK_TARGET_AGE.ar}` : text,
      href: "",
    }));
  if (!messages.length) return null;

  return (
    <section dir={direction} aria-label={t("a11y.promises")}
      className="w-full select-none overflow-hidden bg-[#4B9393] py-3.5 text-white has-[:focus-visible]:overflow-x-auto motion-reduce:overflow-x-auto">
      <div className="announcement-track items-center has-[:focus-visible]:[animation:none]! motion-reduce:[animation:none]!">
        {[0, 1].map((copy) => (
          <div key={copy} aria-hidden={copy === 1 || undefined}
            className={cn("flex min-w-[100vw] shrink-0 items-center justify-around gap-8 px-4", copy === 1 && "motion-reduce:hidden")}>
            {messages.map(({ id, text, href }) => (
              <span key={id} className={cn("inline-flex items-center gap-3 whitespace-nowrap text-xs font-extrabold",
                locale === "ar" ? "font-sans tracking-normal" : "uppercase tracking-[0.18em]")}>
                {href ? <a href={href} dir="auto" tabIndex={copy === 1 ? -1 : undefined}
                  className="underline underline-offset-2">{text}</a> : <span dir="auto">{text}</span>}
                <span className="h-1.5 w-1.5 rounded-full bg-[#FCC846]" aria-hidden="true" />
              </span>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
