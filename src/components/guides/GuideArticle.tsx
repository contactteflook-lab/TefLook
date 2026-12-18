"use client";

import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { GuideCover, GuideFaqs, QuickAnswer } from "./GuideContent";
import { GuideCards, ageLabel, guidePillar, guideText, readingLabel } from "./GuideCards";
import { GuideNewsletter } from "./GuideNewsletter";
import { guideImageUrl, type GuideCard } from "@/lib/guides";
import { rankGuideCards, readGuideInterests, rememberGuide } from "@/lib/guide-interests";
import type { PublishedGuide, getGuideCatalog } from "@/lib/guides-server";
import { productPath } from "@/lib/storefront-seo";
import { useTefLookLanguage } from "@/lib/teflook-language";

type Products = Awaited<ReturnType<typeof getGuideCatalog>>;

function RelatedProducts({ products, isAr }: { products: Products; isAr: boolean }) {
  if (!products.length) return null;
  const price = new Intl.NumberFormat(isAr ? "ar-MA" : "fr-MA", { style: "currency", currency: "MAD" });
  return (
    <section aria-labelledby="guide-products" className="space-y-4">
      <h2 id="guide-products" className="text-2xl font-bold">{isAr ? "اكتشفوا منتجات تيفلوك" : "À découvrir chez TefLook"}</h2>
      <ul className="grid gap-4 sm:grid-cols-2">
        {products.map((product) => {
          const image = guideImageUrl(product.image);
          return (
            <li key={product.handle} className="overflow-hidden rounded-xl border border-[#4B9393]/25 bg-white">
              <Link href={productPath(product.handle)} className="group flex h-full items-center gap-3 p-3">
                {image && <Image src={image} alt="" width={80} height={80} unoptimized className="size-20 shrink-0 rounded-lg bg-[#FAF8F5] object-cover" />}
                <div className="min-w-0 space-y-1">
                  <h3 dir="auto" className="font-semibold wrap-anywhere group-hover:underline">{product.title}</h3>
                  <p className="text-sm">{price.format(product.price)}</p>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function GuideArticle({ guide, candidates, products, bodyFr, bodyAr }: {
  guide: Omit<PublishedGuide, "body_fr" | "body_ar">;
  candidates: GuideCard[]; products: Products; bodyFr: ReactNode; bodyAr: ReactNode;
}) {
  const { locale, t } = useTefLookLanguage();
  const isAr = locale === "ar";
  const [interests, setInterests] = useState<ReturnType<typeof readGuideInterests>>({ guides: [], productPillars: [] });
  useEffect(() => {
    const snapshot = readGuideInterests();
    const frame = window.requestAnimationFrame(() => setInterests(snapshot));
    rememberGuide(guide);
    return () => window.cancelAnimationFrame(frame);
  }, [guide]);
  const recommended = rankGuideCards(candidates, guide, interests);
  const topics = [guidePillar(guide.pillar_slug, isAr), ...guide.age_stages.map((age) => ageLabel(age, isAr))].filter(Boolean);
  const bodyInArabic = Boolean(isAr && bodyAr);

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 space-y-10 px-5 py-8 sm:px-8 sm:py-12">
      <article className="mx-auto max-w-3xl space-y-8 sm:space-y-10">
        <nav aria-label={isAr ? "مسار التنقل" : "Fil d’Ariane"} className="flex flex-wrap gap-2 text-sm font-semibold">
          <Link href="/" className="underline underline-offset-4">{t("nav.home")}</Link><span aria-hidden="true">/</span>
          <Link href="/guides" className="underline underline-offset-4">{t("nav.guides")}</Link>
        </nav>
        <header className="space-y-4">
          <ul className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#395851]">
            {topics.map((topic) => <li key={topic} className="rounded-full bg-[#4B9393]/10 px-3 py-1">{topic}</li>)}
            <li>{readingLabel(guide, isAr)}</li>
          </ul>
          <h1 dir="auto" className="font-display text-4xl font-bold wrap-anywhere sm:text-5xl">{guideText(guide.title_fr, guide.title_ar, isAr)}</h1>
          {guide.excerpt_fr && <p dir="auto" className="text-lg leading-relaxed wrap-anywhere text-[#395851]">{guideText(guide.excerpt_fr, guide.excerpt_ar, isAr)}</p>}
        </header>
        {guide.cover_image_url && <div className="overflow-hidden rounded-2xl"><GuideCover url={guide.cover_image_url} alt={guide.cover_image_alt} priority /></div>}
        <QuickAnswer answer={guideText(guide.quick_answer_fr, guide.quick_answer_ar, isAr)} isAr={isAr} />
        <div lang={bodyInArabic ? "ar" : "fr"} dir={bodyInArabic ? "rtl" : "ltr"}>
          {bodyInArabic ? bodyAr : bodyFr}
        </div>
        <GuideFaqs items={guide.faq_items} isAr={isAr} />
        <RelatedProducts products={products} isAr={isAr} />
        <GuideNewsletter isAr={isAr} inline />
      </article>
      {recommended.length > 0 && <section aria-labelledby="guide-personalized" className="space-y-4">
        <h2 id="guide-personalized" className="text-2xl font-bold">{isAr ? "مقالات مقترحة لك" : "Recommandés pour vous"}</h2>
        <GuideCards guides={recommended} isAr={isAr} />
      </section>}
    </main>
  );
}
