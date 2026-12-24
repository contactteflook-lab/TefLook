"use client";

import { useEffect, useState } from "react";
import type { PublicAnnouncementMessage } from "@/lib/announcement";
import { useTefLookLanguage } from "@/lib/teflook-language";
import { cn } from "@/lib/utils";

export function AnnouncementBar() {
  const { direction, locale, t } = useTefLookLanguage();
  const [messages, setMessages] = useState<PublicAnnouncementMessage[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;

    async function refresh() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const response = await fetch("/api/announcement", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Announcement unavailable");
        const data: { messages: PublicAnnouncementMessage[] } = await response.json();
        if (!controller.signal.aborted) setMessages(data.messages);
      } catch {
        if (!controller.signal.aborted) setMessages([]);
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
  }, []);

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
