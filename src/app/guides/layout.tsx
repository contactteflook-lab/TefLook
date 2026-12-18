"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { StoreCartSheet } from "@/components/cart/StoreCartSheet";
import { CODCheckoutModal } from "@/components/cart/CODCheckoutModal";
import { useCartStore } from "@/lib/shopify-cart";
import { useTefLookLanguage } from "@/lib/teflook-language";

export default function GuidesLayout({ children }: { children: ReactNode }) {
  const { locale, direction } = useTefLookLanguage();
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  useEffect(() => { void useCartStore.persist.rehydrate(); }, []);

  return (
    <div lang={locale} dir={direction} className="flex min-h-screen flex-col bg-[#FAF8F5] text-[#1A3C34]">
      <Header onOpenCart={() => setCartOpen(true)} isCartOpen={cartOpen} defaultSearchOpen={false} />
      {children}
      <Footer />
      <StoreCartSheet open={cartOpen} onOpenChange={setCartOpen} onOpenCODCheckout={() => setCheckoutOpen(true)} />
      <CODCheckoutModal open={checkoutOpen} onOpenChange={setCheckoutOpen} />
    </div>
  );
}
