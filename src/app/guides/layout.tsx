import type { ReactNode } from "react";
import Link from "next/link";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { Footer } from "@/components/layout/Footer";

export default function GuidesLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#FAF8F5] text-[#1A3C34]">
      <header className="border-b border-[#4B9393]/25">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <BrandLogo size="sm" />
          <Link href="/collections" className="text-sm font-semibold underline-offset-4 hover:underline">Voir la boutique</Link>
        </div>
      </header>
      {children}
      <Footer />
    </div>
  );
}
