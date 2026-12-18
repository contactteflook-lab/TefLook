import Link from "next/link";
import { GuideCover } from "./GuideContent";
import { guidePath, type GuideCard, type GuideAge } from "@/lib/guides";
import { CHILD_STORE_CATEGORIES } from "@/lib/teflook-categories";

export function guideText(fr: string, ar: string | null | undefined, isAr: boolean) {
  return isAr && ar?.trim() ? ar : fr;
}

export function guidePillar(slug: string | null, isAr: boolean) {
  const category = CHILD_STORE_CATEGORIES.find((entry) => entry.slug === slug);
  return category && (isAr ? category.titleAr : category.titleFr);
}

export function ageLabel(age: GuideAge, isAr: boolean) {
  return age.replace("-", "–") + (isAr ? " سنوات" : " ans");
}

export function readingLabel(guide: GuideCard, isAr: boolean) {
  return isAr ? guide.minutesAr + " د قراءة" : guide.minutesFr + " min de lecture";
}

export function GuideCards({ guides, isAr }: { guides: GuideCard[]; isAr: boolean }) {
  return (
    <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {guides.map((guide) => (
        <li key={guide.slug} className="overflow-hidden rounded-2xl border border-[#4B9393]/20 bg-white shadow-sm transition-shadow hover:shadow-md">
          <Link href={guidePath(guide.slug)} className="group flex h-full flex-col focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#4B9393]">
            <div className="relative">
              <GuideCover url={guide.cover_image_url} alt={guide.cover_image_alt} placeholder />
              <span className="absolute start-3 top-3 max-w-[calc(100%-1.5rem)] rounded-full bg-[#FAF8F5] px-3 py-1 text-xs font-semibold text-[#1A3C34] shadow-sm">
                {guidePillar(guide.pillar_slug, isAr) ?? (isAr ? "نصائح للعائلات" : "Conseils aux familles")}
              </span>
            </div>
            <div className="flex flex-1 flex-col gap-2.5 p-5">
              <h3 dir="auto" className="font-display text-xl font-bold wrap-anywhere group-hover:underline group-hover:underline-offset-4">{guideText(guide.title_fr, guide.title_ar, isAr)}</h3>
              <p dir="auto" className="mb-3 line-clamp-3 text-sm leading-relaxed text-[#395851]">{guideText(guide.excerpt_fr, guide.excerpt_ar, isAr)}</p>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[#4B9393]/20 pt-3 text-sm">
                <span className="text-[#395851]">{readingLabel(guide, isAr)}</span>
                <span className="font-bold text-[#316c6c] group-hover:underline">{isAr ? "اقرأ المقال" : "Lire le guide"} <span aria-hidden="true">{isAr ? "←" : "→"}</span></span>
              </div>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
