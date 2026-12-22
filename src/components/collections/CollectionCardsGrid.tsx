"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Check,
  Heart,
  Palette,
  Puzzle,
  Sprout,
  Target,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import {
  DEFAULT_PILLAR_CATEGORIES,
  type AdminCategory,
} from "@/lib/cod-service";
import {
  CATEGORIES_STORAGE_KEY,
  fetchStorefrontCategories,
} from "@/lib/categories-service";
import {
  PillarIconGraphic,
  resolvePillarColorTheme,
} from "@/lib/pillar-icons";
import {
  getCollectionSlug,
  resolveChildStoreCategory,
  type ChildStoreCategory,
} from "@/lib/teflook-categories";
import type { Locale } from "@/lib/teflook-language";
import { canOptimizeStorefrontImage } from "@/lib/storefront-image";
import { cn } from "@/lib/utils";

export interface CollectionCardConfig {
  value: ChildStoreCategory;
  icon: LucideIcon;
  stripBgClass: string;
  iconColorClass: string;
  titleFr: string;
  titleAr: string;
}

export const TEFLOOK_COLLECTION_CARDS: CollectionCardConfig[] = [
  {
    value: "discipline",
    icon: Target,
    stripBgClass: "bg-[#4B9393]/12",
    iconColorClass: "text-[#4B9393]",
    titleFr: "Discipline & gestion de soi",
    titleAr: "الانضباط وإدارة الذات",
  },
  {
    value: "emotionalIntelligence",
    icon: Heart,
    stripBgClass: "bg-[#F67D56]/12",
    iconColorClass: "text-[#F67D56]",
    titleFr: "Intelligence émotionnelle",
    titleAr: "الذكاء العاطفي",
  },
  {
    value: "independence",
    icon: Sprout,
    stripBgClass: "bg-[#FCC846]/18",
    iconColorClass: "text-[#D4920B]",
    titleFr: "Autonomie & compétences de vie",
    titleAr: "الاستقلالية ومهارات الحياة",
  },
  {
    value: "criticalThinking",
    icon: Puzzle,
    stripBgClass: "bg-[#4B9393]/12",
    iconColorClass: "text-[#4B9393]",
    titleFr: "Pensée critique & logique",
    titleAr: "التفكير النقدي وحل المشكلات",
  },
  {
    value: "confidence",
    icon: UsersRound,
    stripBgClass: "bg-[#F67D56]/12",
    iconColorClass: "text-[#F67D56]",
    titleFr: "Confiance & compétences sociales",
    titleAr: "الثقة والمهارات الاجتماعية",
  },
  {
    value: "creativity",
    icon: Palette,
    stripBgClass: "bg-[#FCC846]/18",
    iconColorClass: "text-[#D4920B]",
    titleFr: "Créativité & imagination",
    titleAr: "الإبداع والخيال",
  },
];

export interface CollectionCardsGridProps {
  locale: Locale;
  variant?: "home" | "default";
  activeCategory?: ChildStoreCategory | "all";
  onSelectCategory?: (category: ChildStoreCategory) => void;
  initialCategories?: AdminCategory[];
  className?: string;
}

const HOME_HIDDEN_SUBTITLES = new Set([
  "maîtrise",
  "empathie",
  "autonomie",
  "logique",
  "social",
  "imagination",
]);

export function CollectionCardsGrid({
  locale,
  variant = "default",
  activeCategory = "all",
  onSelectCategory,
  initialCategories,
  className,
}: CollectionCardsGridProps) {
  const isAr = locale === "ar";
  const isHome = variant === "home";
  const [categories, setCategories] = useState<AdminCategory[]>(
    initialCategories && initialCategories.length > 0
      ? initialCategories
      : DEFAULT_PILLAR_CATEGORIES
  );
  const [failedCovers, setFailedCovers] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    let isCancelled = false;

    const syncCategories = async () => {
      const latest = await fetchStorefrontCategories();
      if (!isCancelled && latest.length > 0) {
        setCategories(latest);
      }
    };

    void syncCategories();

    const handleStorageOrCustomEvent = (e?: Event) => {
      if (
        e &&
        "key" in e &&
        (e as StorageEvent).key &&
        (e as StorageEvent).key !== CATEGORIES_STORAGE_KEY
      ) {
        return;
      }
      void syncCategories();
    };

    window.addEventListener("teflook:categories-updated", handleStorageOrCustomEvent);
    window.addEventListener("storage", handleStorageOrCustomEvent);
    return () => {
      isCancelled = true;
      window.removeEventListener(
        "teflook:categories-updated",
        handleStorageOrCustomEvent
      );
      window.removeEventListener("storage", handleStorageOrCustomEvent);
    };
  }, []);

  const visibleCategories = isHome ? categories.slice(0, 6) : categories;

  return (
    <div
      className={cn(
        "grid",
        isHome
          ? "grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-4"
          : "grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8 lg:gap-10",
        className
      )}
    >
      {visibleCategories.map((cat) => {
        const resolvedKey: ChildStoreCategory =
          resolveChildStoreCategory(cat.pillarKey || cat.slug || cat.name) ||
          "discipline";
        const isSelected =
          Boolean(onSelectCategory) && activeCategory === resolvedKey;
        const title = isAr && cat.nameAr ? cat.nameAr : cat.name;
        const theme = resolvePillarColorTheme(cat.badgeColor);
        const hrefSlug = cat.slug || getCollectionSlug(resolvedKey);
        const cover = cat.imageUrl;
        const showCover = cover && !failedCovers.has(cover);
        const showSubtitle =
          cat.subtitle &&
          !isAr &&
          !(isHome && HOME_HIDDEN_SUBTITLES.has(cat.subtitle.trim().toLocaleLowerCase("fr")));

        const cardClassName = cn(
          "relative rounded-2xl transition-all duration-300 flex flex-col items-center justify-center text-center group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4B9393] cursor-pointer",
          isHome ? "p-2 sm:p-3 lg:p-4" : "p-6 sm:p-9",
          isSelected
            ? "border-2 border-[#4B9393] bg-[#F4F9F9] shadow-md ring-2 ring-[#4B9393]/15"
            : "bg-white border border-slate-200/80 shadow-[0_2px_12px_-4px_rgba(26,60,52,0.05)] hover:shadow-[0_14px_30px_-8px_rgba(75,147,147,0.16)] hover:border-[#4B9393]/40 hover:-translate-y-0.5"
        );

        const content = (
          <>
            {showCover ? (
              <div className="relative mb-3.5 aspect-square w-full overflow-hidden rounded-xl bg-[#FCFAF6] sm:mb-4">
                <Image
                  src={cover}
                  alt=""
                  fill
                  loading="lazy"
                  decoding="async"
                  sizes={
                    isHome
                      ? "(min-width: 1240px) 160px, (min-width: 1024px) 15vw, 30vw"
                      : "(min-width: 1152px) 270px, (min-width: 1024px) 26vw, (min-width: 640px) 40vw, 38vw"
                  }
                  unoptimized={!canOptimizeStorefrontImage(cover)}
                  className={isHome ? "object-cover object-top" : "object-contain"}
                  onError={() => setFailedCovers((previous) => new Set(previous).add(cover))}
                />
              </div>
            ) : (
              <div
                className="relative w-full h-7 sm:h-8 rounded-full flex items-center justify-center mx-auto mb-3.5 sm:mb-4 transition-transform duration-300 group-hover:scale-[1.01]"
                style={{ backgroundColor: theme.stripBgStyle }}
                aria-hidden="true"
              >
                <PillarIconGraphic
                  iconName={cat.iconName}
                  iconUrl={cat.iconUrl}
                  colorHex={cat.badgeColor}
                  className="size-4 sm:size-[18px]"
                />
                {isSelected && (
                  <span className="absolute end-1.5 grid size-4 sm:size-5 place-items-center rounded-full bg-[#4B9393] text-white shadow-xs">
                    <Check size={10} strokeWidth={3} />
                  </span>
                )}
              </div>
            )}

            {showSubtitle && (
              <span
                className={cn(
                  "text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[#F67D56] mb-1",
                  isHome && "max-w-full wrap-anywhere"
                )}
              >
                {cat.subtitle}
              </span>
            )}

            {/* Centered Category Title */}
            <h3
              className={cn(
                "font-display font-bold text-[12.5px] sm:text-base lg:text-lg text-[#1A3C34] text-center mx-auto leading-snug group-hover:text-[#4B9393] transition-colors",
                isHome && "max-w-full wrap-anywhere",
                isSelected && "text-[#4B9393]",
                isAr && "font-sans"
              )}
            >
              {title}
            </h3>
          </>
        );

        if (onSelectCategory) {
          return (
            <button
              key={cat.id || cat.slug}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectCategory(resolvedKey)}
              className={cardClassName}
            >
              {content}
            </button>
          );
        }

        return (
          <Link
            key={cat.id || cat.slug}
            href={`/collections/${hrefSlug}`}
            className={cardClassName}
          >
            {content}
          </Link>
        );
      })}
    </div>
  );
}
