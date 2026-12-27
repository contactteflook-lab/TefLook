"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { StoreCartSheet } from "@/components/cart/StoreCartSheet";
import { CODCheckoutModal } from "@/components/cart/CODCheckoutModal";
import { CartNoticeToast } from "@/components/cart/CartNoticeToast";
import { CollectionCatalogSection } from "@/components/collections/CollectionCatalogSection";
import { useCartStore } from "@/lib/shopify-cart";
import type { ShopifyProduct } from "@/lib/shopify-storefront";
import type { ChildStoreCategory } from "@/lib/teflook-categories";
import type { AdminCategory } from "@/lib/cod-service";
import { useTefLookLanguage } from "@/lib/teflook-language";

export interface CollectionDetailPageViewProps {
  category: ChildStoreCategory;
  collectionSlug?: string;
  initialProducts: ShopifyProduct[];
  initialCategories: AdminCategory[];
}

export function CollectionDetailPageView({
  category,
  collectionSlug,
  initialProducts,
  initialCategories,
}: CollectionDetailPageViewProps) {
  const { locale, direction, t } = useTefLookLanguage();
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

  return (
    <div
      lang={locale}
      dir={direction}
      className="min-h-screen flex flex-col bg-[#F7FAFA] text-[#1A3C34]"
    >
      <Header onOpenCart={() => setIsCartOpen(true)} defaultSearchOpen={false} />

      <main className="flex-1 bg-[#F7FAFA]">
        <CollectionCatalogSection
          category={category}
          collectionSlug={collectionSlug}
          initialCategories={initialCategories}
          initialProducts={initialProducts}
          onAddedToCart={() => setIsCartOpen(true)}
          onNotice={showNotice}
        />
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
