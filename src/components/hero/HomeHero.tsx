"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  DEFAULT_HERO_CONFIG, HERO_MOBILE_QUERY, heroAspect, heroFocal, type HeroConfig, type HeroGroup, type HeroView,
} from "@/lib/hero";
import { HeroMedia } from "./HeroMedia";

function subscribeToViewport(callback: () => void) {
  const query = window.matchMedia(HERO_MOBILE_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function currentView(): HeroView {
  return window.matchMedia(HERO_MOBILE_QUERY).matches ? "mobile" : "desktop";
}

function Slides({ group, view, intervalSeconds }: { group: HeroGroup; view: HeroView; intervalSeconds: number }) {
  const [index, setIndex] = useState(0);
  const count = group.slides.length;

  useEffect(() => {
    if (count < 2) return;
    const timer = window.setInterval(() => setIndex((previous) => (previous + 1) % count), intervalSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [count, intervalSeconds]);

  const slide = group.slides[index % count];
  return (
    <div className="relative w-full overflow-hidden" style={{ aspectRatio: heroAspect(view, group.type) }}>
      <HeroMedia key={`${index}:${slide.id}`} src={slide.url} type={group.type} focal={heroFocal(slide, view)} priority={index === 0} />
    </div>
  );
}

function FallbackHero({ arabic }: { arabic: boolean }) {
  return (
    <div className="relative h-[70dvh] w-full sm:h-[520px] md:h-[480px] lg:h-[580px] xl:h-[640px] 2xl:h-[720px]">
      <picture>
        <source media="(min-width: 48rem)" srcSet="/images/teflook-desktop-1920x800.webp" />
        <img
          src="/images/teflook-mobile-1080x1350.webp"
          alt={arabic ? "أم وطفلها يستمتعان بلحظة معًا" : "Une mère et son enfant partagent un moment de joie"}
          fetchPriority="high"
          className="absolute inset-0 size-full object-cover object-[35%_center] sm:object-[50%_42%] md:object-center"
        />
      </picture>
    </div>
  );
}

export function HomeHero({ locale }: { locale: "fr" | "ar" }) {
  const view = useSyncExternalStore(subscribeToViewport, currentView, () => "desktop" as const);
  const [config, setConfig] = useState<HeroConfig | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch("/api/hero", { cache: "no-store", signal: controller.signal });
      const published = response.ok ? await response.json() : DEFAULT_HERO_CONFIG;
      if (!controller.signal.aborted) setConfig(published);
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setConfig(DEFAULT_HERO_CONFIG);
    });
    return () => controller.abort();
  }, []);

  const group = config?.mode === "shared" ? config.shared : config?.[view];
  const arabic = locale === "ar";

  return (
    <section className="relative w-full overflow-hidden bg-[#F7FAFA]" aria-label={arabic ? "الواجهة الرئيسية" : "Bannière principale"}>
      <h1 className="sr-only">
        {arabic ? "TefLook — ألعاب وأدوات لتنمية الطفل" : "TefLook — Jeux et outils pour le développement de l’enfant"}
      </h1>
      {!config ? <div className="aspect-[4/5] w-full md:aspect-[96/41]" /> : group?.slides.length ? (
        <Slides
          key={config.mode === "shared" ? "shared" : view}
          group={group}
          view={view}
          intervalSeconds={config.intervalSeconds}
        />
      ) : <FallbackHero arabic={arabic} />}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#1A3C34]/65 via-[#1A3C34]/15 via-35% to-transparent" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-3 z-10 rounded-xl border border-white/30 shadow-[inset_0_0_0_1px_rgba(26,60,52,0.06)] sm:inset-5 sm:rounded-2xl lg:inset-8 lg:rounded-3xl" />
    </section>
  );
}
