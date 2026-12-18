"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, ChevronDown } from "lucide-react";
import { GuideCards, ageLabel } from "./GuideCards";
import { GuideNewsletter } from "./GuideNewsletter";
import { storefrontAgePill } from "@/components/product/storefront-filter-styles";
import { CHILD_STORE_CATEGORIES } from "@/lib/teflook-categories";
import { GUIDE_AGES, GUIDE_PAGE_SIZE, type GuideAge, type GuideCard, type GuideSort } from "@/lib/guides";
import { useTefLookLanguage } from "@/lib/teflook-language";

function filterHref(age?: GuideAge, pillar?: string, sort?: GuideSort, page = 1) {
  const query = new URLSearchParams();
  if (age) query.set("age", age);
  if (pillar) query.set("pilier", pillar);
  if (sort === "featured") query.set("sort", sort);
  if (page > 1) query.set("page", String(page));
  return query.size ? "/guides?" + query : "/guides";
}

const selectStyle = "min-h-11 w-full cursor-pointer appearance-none rounded-xl border border-border bg-white py-2 pe-9 ps-3 font-semibold text-[#1A3C34] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4B9393]";

export function GuideHub({ age, pillar, sort, page, guides, count, hasPublished }: {
  age?: GuideAge; pillar?: string; sort: GuideSort; page: number; guides: GuideCard[]; count: number; hasPublished: boolean;
}) {
  const { locale } = useTefLookLanguage();
  const router = useRouter();
  const isAr = locale === "ar";
  const total = new Intl.NumberFormat(isAr ? "ar-MA" : "fr-MA").format(count);
  const lastPage = Math.ceil(count / GUIDE_PAGE_SIZE);

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-4 py-8 sm:px-8 sm:py-12">
      <header className="mx-auto max-w-2xl space-y-3 text-center">
        <h1 className="font-display text-3xl font-bold tracking-tight sm:text-5xl">{isAr ? "مقالات ونصائح للعائلات" : "Guides pour les familles"}</h1>
        <p className="text-sm leading-relaxed text-[#395851] sm:text-base">{isAr
          ? "أفكار لأنشطة ونصائح تساعد أطفالكم على النمو والاستقلالية، وتمنحكم لحظات جميلة معًا."
          : "Des idées d’activités et des repères pour grandir, gagner en autonomie et partager des moments en famille."}</p>
      </header>
      <section aria-labelledby="guide-library" className="space-y-5">
        <h2 id="guide-library" className="sr-only">{isAr ? "المقالات" : "Les guides"}</h2>
        <div className="space-y-3 border-b border-border pb-4">
          <nav aria-label={isAr ? "تصفية حسب الفئة العمرية" : "Filtrer par tranche d’âge"} className="flex flex-wrap justify-center gap-2">
            <Link href={filterHref(undefined, pillar, sort)} scroll={false} aria-current={!age ? "true" : undefined} className={storefrontAgePill(!age, isAr)}>
              {isAr ? "جميع الأعمار" : "Tous les âges"}
            </Link>
            {GUIDE_AGES.map((value) => (
              <Link key={value} href={filterHref(age === value ? undefined : value, pillar, sort)} scroll={false}
                aria-current={age === value ? "true" : undefined} className={storefrontAgePill(age === value, isAr)}>
                {ageLabel(value, isAr)}
              </Link>
            ))}
          </nav>
          <div className="grid grid-cols-2 items-end gap-x-2 gap-y-2 text-xs sm:flex sm:gap-3 sm:text-sm">
            <label className="grid min-w-0 gap-1 text-[#395851] sm:me-auto">
              <span>{isAr ? "الموضوع" : "Pilier"}</span>
              <span className="relative">
                <select className={selectStyle} value={pillar ?? ""} onChange={(event) => router.push(filterHref(age, event.target.value || undefined, sort), { scroll: false })}>
                  <option value="">{isAr ? "كل المواضيع" : "Tous les piliers"}</option>
                  {CHILD_STORE_CATEGORIES.map(({ slug, titleFr, titleAr }) => <option key={slug} value={slug}>{isAr ? titleAr : titleFr}</option>)}
                </select>
                <ChevronDown aria-hidden="true" size={15} className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2" />
              </span>
            </label>
            <label className="grid min-w-0 gap-1 text-[#395851]">
              <span>{isAr ? "ترتيب حسب" : "Trier par"}</span>
              <span className="relative">
                <select className={selectStyle} value={sort} onChange={(event) => router.push(filterHref(age, pillar, event.target.value === "featured" ? "featured" : "newest"), { scroll: false })}>
                  <option value="newest">{isAr ? "الأحدث" : "Plus récents"}</option>
                  <option value="featured">{isAr ? "المميزة" : "En vedette"}</option>
                </select>
                <ChevronDown aria-hidden="true" size={15} className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2" />
              </span>
            </label>
            <p role="status" className="col-span-2 text-end font-medium tabular-nums text-[#395851] sm:pb-3">
              {isAr ? `${total} مقال` : `${total} guide${count > 1 ? "s" : ""}`}
            </p>
          </div>
        </div>
        {guides.length > 0 ? <GuideCards guides={guides} isAr={isAr} /> :
          <div className="rounded-2xl border border-dashed border-[#4B9393]/55 bg-white px-5 py-9 text-center">
            <BookOpen size={26} className="mx-auto text-[#4B9393]" aria-hidden="true" />
            <p className="mt-3 font-display text-xl font-bold">{!hasPublished
              ? (isAr ? "المقالات الأولى قريبًا" : "Les premiers guides arrivent bientôt")
              : count > 0 ? (isAr ? "لا توجد مقالات في هذه الصفحة" : "Aucun guide sur cette page")
              : (isAr ? "لا توجد مقالات تطابق هذه التصفية" : "Aucun guide pour cette sélection")}</p>
            {hasPublished && (count > 0
              ? <Link href={filterHref(age, pillar, sort)} className="mt-2 inline-block font-semibold underline underline-offset-4">{isAr ? "الصفحة الأولى" : "Revenir à la première page"}</Link>
              : <Link href="/guides" className="mt-2 inline-block font-semibold underline underline-offset-4">{isAr ? "إعادة ضبط عوامل التصفية" : "Réinitialiser les filtres"}</Link>)}
          </div>}
        {lastPage > 1 && guides.length > 0 && <nav aria-label={isAr ? "صفحات المقالات" : "Pagination des guides"} className="flex flex-wrap justify-center gap-4 text-sm font-semibold">
          {page > 1 && <Link className="underline underline-offset-4" href={filterHref(age, pillar, sort, page - 1)}>{isAr ? "الصفحة السابقة" : "Page précédente"}</Link>}
          {page < lastPage && <Link className="underline underline-offset-4" href={filterHref(age, pillar, sort, page + 1)}>{isAr ? "الصفحة التالية" : "Page suivante"}</Link>}
        </nav>}
      </section>
      <GuideNewsletter isAr={isAr} />
    </main>
  );
}
