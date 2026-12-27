"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { StoreCartSheet } from "@/components/cart/StoreCartSheet";
import { CODCheckoutModal } from "@/components/cart/CODCheckoutModal";
import { CartNoticeToast } from "@/components/cart/CartNoticeToast";
import { CollectionCardsGrid } from "@/components/collections/CollectionCardsGrid";
import { CollectionCatalogSection } from "@/components/collections/CollectionCatalogSection";
import { useCartStore } from "@/lib/shopify-cart";
import type { AdminCategory } from "@/lib/cod-service";
import { findCategoryBySlugOrKey } from "@/lib/categories-service";
import { resolveChildStoreCategory } from "@/lib/teflook-categories";
import { useTefLookLanguage } from "@/lib/teflook-language";
import { cn } from "@/lib/utils";

function CollectionsContent({
  currentLocale,
  isAr,
  initialCategories,
  onAddedToCart,
  onNotice,
}: {
  currentLocale: "fr" | "ar";
  isAr: boolean;
  initialCategories: AdminCategory[];
  onAddedToCart: () => void;
  onNotice: (message: string) => void;
}) {
  const searchParams = useSearchParams();
  const categoryParam = searchParams.get("category");
  const collection = categoryParam
    ? findCategoryBySlugOrKey(initialCategories, categoryParam)
    : undefined;
  const selectedCategory = resolveChildStoreCategory(collection?.pillarKey || collection?.slug || categoryParam);

  if (selectedCategory) {
    return (
      <CollectionCatalogSection
        category={selectedCategory}
        collectionSlug={collection?.slug}
        initialCategories={initialCategories}
        onAddedToCart={onAddedToCart}
        onNotice={onNotice}
      />
    );
  }

  return (
    <section
      aria-labelledby="collections-page-heading"
      className="py-16 sm:py-24"
    >
      {/* Editorial Centered Header */}
      <div className="max-w-3xl mx-auto px-4 sm:px-6 text-center mb-10 sm:mb-12">
        <h1
          id="collections-page-heading"
          className={cn(
            "font-display text-3xl sm:text-4xl font-extrabold text-[#1A3C34] text-center mb-4",
            isAr && "font-sans"
          )}
        >
          {isAr ? "مجموعاتنا" : "Nos Collections"}
        </h1>
        <p
          className={cn(
            "text-sm sm:text-base text-[#3D524D] max-w-xl mx-auto leading-relaxed",
            isAr && "font-sans leading-loose"
          )}
        >
          {isAr
            ? "أدوات وأنشطة بعيدًا عن الشاشات للأعمار 3–14 سنة. تنطبق الركائز الست على كل مرحلة."
            : "Des outils et activités sans écran pour les 3–14 ans. Les six piliers s’appliquent à chaque étape."}
        </p>
      </div>

      {/* 6-Category Clean Card Grid — Pill Icon Strip + Centered Editorial Card */}
      <CollectionCardsGrid
        locale={currentLocale}
        initialCategories={initialCategories}
        className="max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-6"
      />
    </section>
  );
}

export function CollectionsPageView({ initialCategories }: { initialCategories: AdminCategory[] }) {
  const { locale: currentLocale, direction: currentDirection, t } = useTefLookLanguage();
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCODModalOpen, setIsCODModalOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeTick, setNoticeTick] = useState(0);
  const { error: cartError } = useCartStore();

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setNoticeTick((n) => n + 1);
  }, []);

  const dismissNotice = useCallback(() => {
    setNotice("");
    useCartStore.setState({ error: null });
  }, []);

  useEffect(() => {
    void useCartStore.persist.rehydrate();
  }, []);

  const isAr = currentLocale === "ar";

  return (
    <div
      lang={currentLocale}
      dir={currentDirection}
      className="min-h-screen flex flex-col bg-[#F7FAFA] text-[#1A3C34]"
    >
      <Header onOpenCart={() => setIsCartOpen(true)} defaultSearchOpen={false} />

      <main className="flex-1 bg-[#F7FAFA]">
        <Suspense
          fallback={
            <section
              aria-labelledby="collections-page-heading"
              className="py-16 sm:py-24"
            >
              <div className="max-w-3xl mx-auto px-4 sm:px-6 text-center mb-10 sm:mb-12">
                <h1
                  id="collections-page-heading"
                  className={cn(
                    "font-display text-3xl sm:text-4xl font-extrabold text-[#1A3C34] text-center mb-4",
                    isAr && "font-sans"
                  )}
                >
                  {isAr ? "مجموعاتنا" : "Nos Collections"}
                </h1>
              </div>
              <CollectionCardsGrid
                locale={currentLocale}
                initialCategories={initialCategories}
                className="max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-6"
              />
            </section>
          }
        >
          <CollectionsContent
            currentLocale={currentLocale}
            isAr={isAr}
            initialCategories={initialCategories}
            onAddedToCart={() => setIsCartOpen(true)}
            onNotice={showNotice}
          />
        </Suspense>
      </main>

      <Footer />

      <StoreCartSheet
        open={isCartOpen}
        onOpenChange={setIsCartOpen}
        onOpenCODCheckout={() => setIsCODModalOpen(true)}
      />

      <CODCheckoutModal open={isCODModalOpen} onOpenChange={setIsCODModalOpen} />

      <CartNoticeToast
        notice={notice}
        error={cartError}
        triggerKey={noticeTick}
        onDismiss={dismissNotice}
        closeLabel={t("notice.close")}
      />
    </div>
  );
}
