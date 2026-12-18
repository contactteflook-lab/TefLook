"use client";

import Link from "next/link";
import { GuideCards, ageLabel } from "./GuideCards";
import { GuideNewsletter } from "./GuideNewsletter";
import { CHILD_STORE_CATEGORIES } from "@/lib/teflook-categories";
import { GUIDE_AGES, type GuideAge, type GuideCard } from "@/lib/guides";
import { useTefLookLanguage } from "@/lib/teflook-language";

function filterHref(age?: GuideAge, pillar?: string, page = 1) {
  const query = new URLSearchParams();
  if (age) query.set("age", age);
  if (pillar) query.set("pilier", pillar);
  if (page > 1) query.set("page", String(page));
  return query.size ? "/guides?" + query : "/guides";
}

function FilterLink({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link href={href} aria-current={active ? "true" : undefined}
      className={"inline-flex min-h-11 items-center rounded-full border px-4 py-2 text-sm font-semibold " +
        (active ? "border-[#1A3C34] bg-[#1A3C34] text-white" : "border-[#4B9393]/45 bg-white hover:bg-[#4B9393]/10")}>
      {label}
    </Link>
  );
}

export function GuideHub({ age, pillar, page, guides, recommended, hasNext }: {
  age?: GuideAge; pillar?: string; page: number; guides: GuideCard[]; recommended: GuideCard[]; hasNext: boolean;
}) {
  const { locale } = useTefLookLanguage();
  const isAr = locale === "ar";
  const filtered = Boolean(age || pillar || page > 1);

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 space-y-9 px-5 py-10 sm:px-8 sm:py-16">
      <header>
        <h1 className="font-display text-4xl font-bold sm:text-6xl">{isAr ? "مقالات ونصائح للعائلات" : "Guides pour les familles"}</h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed">{isAr
          ? "أفكار لأنشطة ونصائح تساعد أطفالكم على النمو والاستقلالية، وتمنحكم لحظات جميلة معًا."
          : "Des idées d’activités et des repères pour grandir, gagner en autonomie et partager des moments en famille."}</p>
      </header>
      {recommended.length > 0 && <section aria-labelledby="guide-featured" className="space-y-4">
        <h2 id="guide-featured" className="text-2xl font-bold">{isAr ? "مختاراتنا / الأكثر قراءة" : "Recommandés / Les plus lus"}</h2>
        <GuideCards guides={recommended} isAr={isAr} />
      </section>}
      <section aria-labelledby="guide-library" className="space-y-5">
        <h2 id="guide-library" className="text-2xl font-bold">{isAr ? "كل المقالات" : "Tous les guides"}</h2>
        <nav aria-label={isAr ? "تصفية حسب العمر" : "Filtrer par âge"} className="space-y-2">
          <p className="text-sm font-bold">{isAr ? "العمر" : "Âge"}</p>
          <div className="flex flex-wrap gap-2">
            <FilterLink href={filterHref(undefined, pillar)} active={!age} label={isAr ? "كل الأعمار" : "Tous les âges"} />
            {GUIDE_AGES.map((value) => <FilterLink key={value} href={filterHref(value, pillar)} active={age === value} label={ageLabel(value, isAr)} />)}
          </div>
        </nav>
        <nav aria-label={isAr ? "تصفية حسب الموضوع" : "Filtrer par pilier"} className="space-y-2">
          <p className="text-sm font-bold">{isAr ? "الموضوع" : "Pilier"}</p>
          <div className="flex flex-wrap gap-2">
            <FilterLink href={filterHref(age)} active={!pillar} label={isAr ? "كل المواضيع" : "Tous les piliers"} />
            {CHILD_STORE_CATEGORIES.map(({ slug, titleFr, titleAr }) =>
              <FilterLink key={slug} href={filterHref(age, slug)} active={pillar === slug} label={isAr ? titleAr : titleFr} />)}
          </div>
        </nav>
        {guides.length > 0 ? <GuideCards guides={guides} isAr={isAr} /> :
          <div className="rounded-2xl border border-dashed border-[#4B9393]/55 bg-white p-7">
            <p className="text-lg font-bold">{filtered
              ? (isAr ? "لا توجد مقالات لهذه التصفية" : "Aucun guide pour cette sélection")
              : (isAr ? "المقالات الأولى قريبًا" : "Les premiers guides arrivent bientôt")}</p>
            {filtered && <Link href="/guides" className="mt-2 inline-block font-semibold underline">{isAr ? "عرض كل المقالات" : "Voir tous les guides"}</Link>}
          </div>}
        {(page > 1 || hasNext) && <nav aria-label={isAr ? "صفحات المقالات" : "Pagination des guides"} className="flex flex-wrap gap-4 font-semibold">
          {page > 1 && <Link className="underline" href={filterHref(age, pillar, page - 1)}>{isAr ? "الصفحة السابقة" : "Page précédente"}</Link>}
          {hasNext && <Link className="underline" href={filterHref(age, pillar, page + 1)}>{isAr ? "الصفحة التالية" : "Page suivante"}</Link>}
        </nav>}
      </section>
      <GuideNewsletter isAr={isAr} />
    </main>
  );
}
