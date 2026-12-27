"use client";

import { useState } from "react";
import Image from "next/image";
import { Check } from "lucide-react";
import type { AdminCategory } from "@/lib/cod-service";
import { PillarIconGraphic, resolvePillarColorTheme } from "@/lib/pillar-icons";
import { canOptimizeStorefrontImage } from "@/lib/storefront-image";
import { cn } from "@/lib/utils";

export function collectionCardClassName(isHome = false, isSelected = false) {
  return cn(
    "relative rounded-2xl transition-all duration-300 flex flex-col items-center justify-center text-center group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4B9393]",
    isHome ? "p-2 sm:p-3 lg:p-4" : "p-6 sm:p-9",
    isSelected
      ? "border-2 border-[#4B9393] bg-[#F4F9F9] shadow-md ring-2 ring-[#4B9393]/15"
      : "bg-white border border-slate-200/80 shadow-[0_2px_12px_-4px_rgba(26,60,52,0.05)] hover:shadow-[0_14px_30px_-8px_rgba(75,147,147,0.16)] hover:border-[#4B9393]/40 hover:-translate-y-0.5"
  );
}

export function CollectionCardContent({ category: cat, isAr, isHome = false, isSelected = false }: {
  category: Pick<AdminCategory, "name" | "nameAr" | "imageUrl" | "badgeColor" | "iconName" | "iconUrl">;
  isAr: boolean;
  isHome?: boolean;
  isSelected?: boolean;
}) {
  const [failedCover, setFailedCover] = useState("");
  const title = isAr && cat.nameAr ? cat.nameAr : cat.name;
  const theme = resolvePillarColorTheme(cat.badgeColor);
  const cover = cat.imageUrl;
  const showCover = cover && cover !== failedCover;

  return (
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
            onError={() => setFailedCover(cover)}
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
}
