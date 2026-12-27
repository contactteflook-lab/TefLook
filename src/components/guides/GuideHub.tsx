"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, ChevronDown } from "lucide-react";
import { GuideCards, ageLabel } from "./GuideCards";
import { GuideNewsletter } from "./GuideNewsletter";
import { Button } from "@/components/ui/button";
import { storefrontAgePill } from "@/components/product/storefront-filter-styles";
import { CHILD_STORE_CATEGORIES } from "@/lib/teflook-categories";
import { guidePath, GUIDE_AGES, type GuideAge, type GuideCard, type GuideSort } from "@/lib/guides";
import { useTefLookLanguage } from "@/lib/teflook-language";
import { cn } from "@/lib/utils";

function filterHref(age?: GuideAge, pillar?: string, sort?: GuideSort, search?: string) {
  const query = new URLSearchParams();
  if (search) query.set("q", search);
  if (age) query.set("age", age);
  if (pillar) query.set("pilier", pillar);
  if (sort === "featured") query.set("sort", sort);
  return query.size ? "/guides?" + query : "/guides";
}

const selectStyle = "min-h-9 w-full cursor-pointer appearance-none truncate rounded-lg border border-border bg-white py-1 pe-6 ps-2 font-semibold text-[#1A3C34] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4B9393] sm:pe-8 sm:ps-3";

function GuideResults({ guides, isAr }: { guides: GuideCard[]; isAr: boolean }) {
  const [visibleCount, setVisibleCount] = useState(8);

  return (
    <>
      <GuideCards guides={guides.slice(0, visibleCount)} isAr={isAr} compact />
      {visibleCount < guides.length && (
        <div className="flex justify-center">
          <Button type="button" variant="outline" onClick={() => setVisibleCount((count) => count + 4)}>
            {isAr ? "عرض المزيد" : "Voir plus"}
          </Button>
        </div>
      )}
    </>
  );
}

export function GuideHub({ age, pillar, sort, guides, hasPublished, search, popular }: {
  age?: GuideAge; pillar?: string; sort: GuideSort; guides: GuideCard[]; hasPublished: boolean;
  search: string; popular: Pick<GuideCard, "slug" | "title_fr" | "title_ar" | "view_count">[];
}) {
  const { locale } = useTefLookLanguage();
  const router = useRouter();
  const isAr = locale === "ar";
  const total = new Intl.NumberFormat(isAr ? "ar-MA" : "fr-MA").format(guides.length);

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 pt-8 pb-12 sm:px-8 lg:gap-10 lg:pt-14 lg:pb-20">
      <header className="mx-auto max-w-2xl text-center">
        <h1 className="font-display text-3xl font-bold tracking-tight sm:text-5xl">{isAr ? "مقالات ونصائح للعائلات" : "Guides pour les familles"}</h1>
      </header>
      {popular.length > 0 && (
        <section aria-labelledby="popular-guides" className="rounded-2xl border border-[#4C8F8B]/30 bg-white p-5 sm:p-7">
          <h2 id="popular-guides" className="font-display text-xl font-bold text-[#2E6F65]">
            {isAr ? "المقالات الأكثر قراءة" : "Guides populaires"}
          </h2>
          <ol className="mt-3 grid gap-x-8 sm:grid-cols-2">
            {popular.map((guide, index) => (
              <li key={guide.slug} className="border-b border-[#4C8F8B]/20">
                <Link href={guidePath(guide.slug)} className="flex items-center gap-3 rounded-sm py-3 text-sm font-semibold hover:text-[#2E6F65] hover:underline">
                  <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-[#E7B84B]/30 text-[#1A3C34] tabular-nums">
                    {new Intl.NumberFormat(isAr ? "ar-MA" : "fr-MA").format(index + 1)}
                  </span>
                  {isAr ? guide.title_ar || guide.title_fr : guide.title_fr}
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}
      <section aria-labelledby="guide-library" className="space-y-5 lg:space-y-8">
        <h2 id="guide-library" className="sr-only">{isAr ? "المقالات" : "Les guides"}</h2>
        {search && <p className="font-semibold text-[#2E6F65]">{isAr ? "نتائج البحث عن" : "Résultats pour"} <bdi>« {search} »</bdi></p>}
        <div className="space-y-4 border-b border-border pb-4 lg:space-y-5 lg:pb-5">
          <nav aria-label={isAr ? "تصفية حسب الفئة العمرية" : "Filtrer par tranche d’âge"} className="flex flex-wrap justify-center gap-1.5 sm:gap-2">
            <Link href={filterHref(undefined, pillar, sort, search)} scroll={false} aria-current={!age ? "true" : undefined} className={cn(storefrontAgePill(!age, isAr), "px-2.5 py-1")}>
              {isAr ? "جميع الأعمار" : "Tous les âges"}
            </Link>
            {GUIDE_AGES.map((value) => (
              <Link key={value} href={filterHref(age === value ? undefined : value, pillar, sort, search)} scroll={false}
                aria-current={age === value ? "true" : undefined} className={cn(storefrontAgePill(age === value, isAr), "px-2.5 py-1")}>
                {ageLabel(value, isAr)}
              </Link>
            ))}
          </nav>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 text-xs sm:flex sm:gap-3 sm:text-sm">
            <div className="relative min-w-0 text-[#395851] sm:max-w-64">
                <select aria-label={isAr ? "الموضوع" : "Pilier"} className={selectStyle} value={pillar ?? ""} onChange={(event) => router.push(filterHref(age, event.target.value || undefined, sort, search), { scroll: false })}>
                  <option value="">{isAr ? "كل المواضيع" : "Tous les piliers"}</option>
                  {CHILD_STORE_CATEGORIES.map(({ slug, titleFr, titleAr }) => <option key={slug} value={slug}>{isAr ? titleAr : titleFr}</option>)}
                </select>
                <ChevronDown aria-hidden="true" size={14} className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2" />
            </div>
            <div className="relative min-w-0 text-[#395851]">
                <select aria-label={isAr ? "ترتيب حسب" : "Trier par"} className={selectStyle} value={sort} onChange={(event) => router.push(filterHref(age, pillar, event.target.value === "featured" ? "featured" : "newest", search), { scroll: false })}>
                  <option value="newest">{isAr ? "الأحدث" : "Plus récents"}</option>
                  <option value="featured">{isAr ? "المميزة" : "En vedette"}</option>
                </select>
                <ChevronDown aria-hidden="true" size={14} className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2" />
            </div>
            <p role="status" className="whitespace-nowrap text-end font-medium tabular-nums text-[#395851] sm:ms-auto">
              {isAr ? `${total} مقال` : `${total} guide${guides.length > 1 ? "s" : ""}`}
            </p>
          </div>
        </div>
        {guides.length > 0 ? <GuideResults key={JSON.stringify([age, pillar, sort, search])} guides={guides} isAr={isAr} /> :
          <div className="rounded-2xl border border-dashed border-[#4B9393]/55 bg-white px-5 py-9 text-center">
            <BookOpen size={26} className="mx-auto text-[#4B9393]" aria-hidden="true" />
            <p className="mt-3 font-display text-xl font-bold">{!hasPublished
              ? (isAr ? "المقالات الأولى قريبًا" : "Les premiers guides arrivent bientôt")
              : search ? (isAr ? "لا توجد مقالات تطابق كلمات البحث" : "Aucun guide ne contient tous les mots recherchés")
              : (isAr ? "لا توجد مقالات تطابق هذه التصفية" : "Aucun guide pour cette sélection")}</p>
            {hasPublished && <Link href="/guides" className="mt-2 inline-block font-semibold underline underline-offset-4">{isAr ? "إعادة ضبط عوامل التصفية" : "Réinitialiser les filtres"}</Link>}
          </div>}
      </section>
      <GuideNewsletter isAr={isAr} />
    </main>
  );
}
