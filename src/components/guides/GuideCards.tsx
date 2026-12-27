import Link from "next/link";
import { GuideCover } from "./GuideContent";
import { guidePath, type GuideCard, type GuideAge } from "@/lib/guides";
import { CHILD_STORE_CATEGORIES } from "@/lib/teflook-categories";
import { cn } from "@/lib/utils";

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

export function GuideCards({ guides, isAr, compact = false, carouselLabel }: {
  guides: GuideCard[];
  isAr: boolean;
  compact?: boolean;
  carouselLabel?: string;
}) {
  return (
    <ul
      aria-labelledby={carouselLabel}
      tabIndex={carouselLabel ? 0 : undefined}
      className={cn("grid", carouselLabel
        ? "grid-flow-col auto-cols-[calc((100%_-_1.5rem)/2.3)] snap-x snap-mandatory gap-3 overflow-x-auto pb-3 focus-visible:outline-2 focus-visible:outline-[#2E6F65]"
        : cn("lg:grid-cols-3", compact ? "grid-cols-2 gap-3 sm:gap-5" : "gap-5 sm:grid-cols-2"))}
    >
      {guides.map((guide) => (
        <li key={guide.slug} className={cn("min-w-0 overflow-hidden rounded-2xl border border-[#4B9393]/20 bg-white shadow-sm transition-shadow hover:shadow-md", carouselLabel && "snap-start")}>
          <Link href={guidePath(guide.slug)} className="group flex h-full flex-col focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#4B9393]">
            <div className="relative">
              <GuideCover url={guide.cover_image_url} alt={guide.cover_image_alt} placeholder />
              <span className={cn(
                "absolute rounded-full bg-[#FAF8F5] font-semibold text-[#1A3C34] shadow-sm",
                compact
                  ? "start-2 top-2 max-w-[calc(100%-1rem)] truncate px-2 py-0.5 text-[10px] sm:text-xs"
                  : "start-3 top-3 max-w-[calc(100%-1.5rem)] px-3 py-1 text-xs"
              )}>
                {guidePillar(guide.pillar_slug, isAr) ?? (isAr ? "نصائح للعائلات" : "Conseils aux familles")}
              </span>
            </div>
            <div className={cn("flex flex-1 flex-col", compact ? "gap-1.5 p-3 sm:gap-2 sm:p-5" : "gap-2.5 p-5")}>
              <h3 dir="auto" className={cn("font-display font-bold wrap-anywhere group-hover:underline group-hover:underline-offset-4", compact ? "line-clamp-2 text-sm sm:text-base" : "text-xl")}>{guideText(guide.title_fr, guide.title_ar, isAr)}</h3>
              <p dir="auto" className={cn("leading-relaxed text-[#395851]", compact ? "line-clamp-2 wrap-anywhere text-xs sm:line-clamp-3 sm:text-sm" : "mb-3 line-clamp-3 text-sm")}>{guideText(guide.excerpt_fr, guide.excerpt_ar, isAr)}</p>
              <div className={cn(
                "mt-auto flex items-center justify-between border-t border-[#4B9393]/20",
                compact ? "flex-wrap gap-1 pt-1.5 text-xs whitespace-nowrap sm:pt-2" : "flex-wrap gap-2 pt-3 text-sm"
              )}>
                <span className="text-[#395851]">
                  {carouselLabel ? (isAr ? "دقيقتان" : "2 min")
                    : compact ? (isAr ? `${guide.minutesAr} د` : `${guide.minutesFr} min`) : readingLabel(guide, isAr)}
                </span>
                <span className="font-bold text-[#316c6c] group-hover:underline">
                  {carouselLabel ? (isAr ? "اقرأ" : "Lire") : compact ? (
                    <>
                      <span className="sm:hidden">{isAr ? "اقرأ" : "Lire"}</span>
                      <span className="hidden sm:inline">{isAr ? "اقرأ المقال" : "Lire le guide"}</span>
                    </>
                  ) : (isAr ? "اقرأ المقال" : "Lire le guide")}{" "}
                  <span aria-hidden="true">{isAr ? "←" : "→"}</span>
                </span>
              </div>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
