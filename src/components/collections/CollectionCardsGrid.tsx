"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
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
  getCollectionSlug,
  resolveChildStoreCategory,
  type ChildStoreCategory,
} from "@/lib/teflook-categories";
import type { Locale } from "@/lib/teflook-language";
import { CollectionCardContent, collectionCardClassName } from "./CollectionCardContent";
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
    initialCategories ?? DEFAULT_PILLAR_CATEGORIES
  );

  useEffect(() => {
    let isCancelled = false;

    const syncCategories = async () => {
      const latest = await fetchStorefrontCategories();
      if (!isCancelled) {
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
        const hrefSlug = cat.slug || getCollectionSlug(resolvedKey);
        const cardClassName = cn(collectionCardClassName(isHome, isSelected), "cursor-pointer");
        const content = <CollectionCardContent category={cat} isAr={isAr} isHome={isHome} isSelected={isSelected} />;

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
