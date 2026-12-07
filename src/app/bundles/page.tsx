"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Layers, LoaderCircle, Sparkles } from "lucide-react";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { StoreCartSheet } from "@/components/cart/StoreCartSheet";
import { CODCheckoutModal } from "@/components/cart/CODCheckoutModal";
import { CartNoticeToast } from "@/components/cart/CartNoticeToast";
import { BundleCard, usePublicBundles } from "@/components/bundles/BundleShowcaseSection";
import { useCartStore } from "@/lib/shopify-cart";
import { useTefLookLanguage } from "@/lib/teflook-language";

export default function BundlesCollectionPage() {
  const { locale, direction, t } = useTefLookLanguage();
  const { bundles, loading } = usePublicBundles();
  const { error: cartError } = useCartStore();
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCODModalOpen, setIsCODModalOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeTick, setNoticeTick] = useState(0);

  const isAr = locale === "ar";

  useEffect(() => {
    void useCartStore.persist.rehydrate();
  }, []);

  function showNotice(msg: string) {
    setNotice(msg);
    setNoticeTick((n) => n + 1);
  }

  return (
    <div
      lang={locale}
      dir={direction}
      className="min-h-screen flex flex-col bg-[#FBF9F5] text-[#1A3C34]"
    >
      <Header onOpenCart={() => setIsCartOpen(true)} />

      <main className="flex-1 store-shell py-10 sm:py-16 space-y-10">
        <div className="space-y-4 border-b border-[#4B9393]/15 pb-8">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#4B9393] hover:text-[#F67D56] transition-colors"
          >
            <ArrowLeft size={14} className={isAr ? "rotate-180" : ""} />
            <span>{isAr ? "العودة إلى الرئيسية" : "Retour à l'accueil"}</span>
          </Link>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F67D56]/15 text-[#F67D56] px-3 py-1 text-xs font-extrabold uppercase tracking-wider">
                <Layers size={13} />
                {isAr ? "تشكيلة الباقات التربوية" : "Coffrets & Packs TefLook"}
              </span>
              <h1 className="mt-2 font-display text-3xl sm:text-4xl lg:text-5xl font-black text-[#1A3C34]">
                {isAr
                  ? "باقاتنا ومجموعاتنا التعليمية"
                  : "Nos Packs & Coffrets Éducatifs"}
              </h1>
              <p className="mt-2 text-sm sm:text-base text-[#1A3C34]/75 max-w-2xl">
                {isAr
                  ? "باقات متكاملة تم اختيارها بعناية لتنمية مهارات الطفل بتوفير حقيقي والدفع عند الاستلام في جميع مدن المغرب."
                  : "Des coffrets thématiques composés de nos meilleurs kits sans écran — profitez de remises pack automatiques et du paiement à la livraison au Maroc."}
              </p>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="py-20 grid place-items-center">
            <LoaderCircle size={28} className="animate-spin text-[#4B9393]" />
          </div>
        ) : bundles.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[#4B9393]/30 bg-white p-14 text-center space-y-3">
            <Sparkles size={32} className="mx-auto text-[#4B9393]/60" />
            <p className="font-display text-xl font-bold text-[#1A3C34]">
              {isAr
                ? "لا توجد باقات متاحة حالياً"
                : "Aucun pack disponible pour le moment"}
            </p>
            <Link
              href="/#boutique"
              className="inline-block mt-2 rounded-full bg-[#4B9393] text-white px-5 py-2.5 text-xs font-bold hover:bg-[#3a7b7b]"
            >
              {isAr ? "استكشف جميع المنتجات" : "Explorer tous nos kits"}
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {bundles.map((bundle) => (
              <BundleCard
                key={bundle.id}
                bundle={bundle}
                locale={locale}
                onAdded={(title) => {
                  showNotice(`${t("product.addedPrefix")}${title}`);
                  setIsCartOpen(true);
                }}
              />
            ))}
          </div>
        )}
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
        onDismiss={() => setNotice("")}
        closeLabel={t("notice.close")}
      />
    </div>
  );
}
