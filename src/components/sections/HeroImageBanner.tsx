"use client";

import React from "react";
import Image from "next/image";

export function HeroImageBanner() {
  return (
    <div className="relative w-full h-[70dvh] sm:h-[480px] md:h-[520px] lg:h-[600px] xl:h-[680px] overflow-hidden bg-[#F7FAFA] select-none">
      {/* Desktop Lifestyle Photography (1920x800) */}
      <Image
        src="/images/teflook-desktop-1920x800.webp"
        alt="Famille TefLook - Mère et enfant dans un moment de joie"
        fill
        priority
        quality={100}
        sizes="100vw"
        className="hidden md:block object-cover object-center"
      />

      {/* Mobile Lifestyle Photography (1080x1350) */}
      <Image
        src="/images/teflook-mobile-1080x1350.webp"
        alt="Famille TefLook - Mère et enfant dans un moment de joie"
        fill
        priority
        quality={100}
        sizes="100vw"
        className="block md:hidden object-cover object-[35%_center]"
      />

      {/* Subtle Bottom Scrim for Overlay Readability */}
      <div className="absolute inset-0 bg-gradient-to-t from-[#1A3C34]/45 via-transparent to-black/5 pointer-events-none" />
    </div>
  );
}
