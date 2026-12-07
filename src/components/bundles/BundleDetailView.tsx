"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Check,
  ChevronRight,
  Layers,
  LoaderCircle,
  Package,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { StoreCartSheet } from "@/components/cart/StoreCartSheet";
import { CODCheckoutModal } from "@/components/cart/CODCheckoutModal";
import { CartNoticeToast } from "@/components/cart/CartNoticeToast";
import { BundleCoverArt } from "@/components/bundles/BundleShowcaseSection";
import {
  buildBundleCartLineItem,
  getBundleSavings,
  getBundleThumbnails,
  type ProductBundle,
} from "@/lib/bundles";
import type { CODOrderItem } from "@/lib/cod-service";
import { useCartStore } from "@/lib/shopify-cart";
import { useTefLookLanguage } from "@/lib/teflook-language";
import { cn } from "@/lib/utils";

export function BundleDetailView({ bundle }: { bundle: ProductBundle }) {
  const { locale, direction, t } = useTefLookLanguage();
  const addItem = useCartStore((s) => s.addItem);
  const { error: cartError } = useCartStore();

  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCODModalOpen, setIsCODModalOpen] = useState(false);
  const [directCodItem, setDirectCodItem] = useState<CODOrderItem | undefined>(
    undefined
  );
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeTick, setNoticeTick] = useState(0);

  const isAr = locale === "ar";
  const title = isAr && bundle.title_ar?.trim() ? bundle.title_ar : bundle.title_fr;
  const description =
    isAr && bundle.description_ar?.trim()
      ? bundle.description_ar
      : bundle.description_fr;
  const { savingsMad, savingsPct } = getBundleSavings(bundle);
  const kits = bundle.hydrated_items || [];
  const inStock = bundle.is_in_stock !== false;
  const thumbs = getBundleThumbnails(bundle);

  useEffect(() => {
    void useCartStore.persist.rehydrate();
  }, []);

  function showNotice(msg: string) {
    setNotice(msg);
    setNoticeTick((n) => n + 1);
  }

  async function handleAddPackToCart() {
    if (adding || !inStock) return;
    setAdding(true);
    await addItem(buildBundleCartLineItem(bundle, locale));
    setAdding(false);
    showNotice(`${t("product.addedPrefix")}${title}`);
    setIsCartOpen(true);
  }

  function handleDirectCodOrder() {
    if (!inStock) return;
    const item = buildBundleCartLineItem(bundle, locale);
    setDirectCodItem({
      productId: item.product.id,
      title: item.product.title,
      variantTitle: item.variantTitle,
      price: Number(item.price.amount),
      quantity: 1,
      imageUrl: thumbs[0],
      isBundle: true,
      bundleId: bundle.id,
      compareAtPriceMad: item.compareAtPriceMad,
      savingsBadge: item.savingsBadge,
      bundleComponents: item.bundleComponents,
    });
    setIsCODModalOpen(true);
  }

  return (
    <div
      lang={locale}
      dir={direction}
      className="min-h-screen bg-[#F3EFE6]/45 text-[#1A3C34] flex flex-col"
    >
      <Header onOpenCart={() => setIsCartOpen(true)} />

      {/* Breadcrumb */}
      <nav className="border-b border-[#4B9393]/15 bg-[#F3EFE6]/70 py-3">
        <div className="store-shell flex items-center gap-2 text-xs text-[#1A3C34]/70 truncate">
          <Link href="/" className="hover:text-[#4B9393]">
            {isAr ? "الرئيسية" : "Accueil"}
          </Link>
          <ChevronRight
            size={12}
            className={cn("shrink-0", isAr && "rotate-180")}
          />
          <Link href="/bundles" className="hover:text-[#4B9393]">
            {isAr ? "الباقات والمجموعات" : "Packs & Coffrets"}
          </Link>
          <ChevronRight
            size={12}
            className={cn("shrink-0", isAr && "rotate-180")}
          />
          <span className="truncate font-semibold text-[#1A3C34]">{title}</span>
        </div>
      </nav>

      <main className="flex-1 store-shell py-10 sm:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-14 items-start">
          {/* Left: Collage / Cover Art */}
          <div className="lg:col-span-6 lg:sticky lg:top-28 space-y-4">
            <div className="rounded-3xl border border-[#4B9393]/15 bg-[#F3EFE6] p-3 sm:p-4 shadow-sm">
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-white">
                <BundleCoverArt bundle={bundle} alt={title} />
                <div className="absolute top-3 start-3 flex flex-wrap gap-2">
                  {bundle.badge_text && (
                    <span className="rounded-full bg-[#F67D56] text-white px-3 py-1 text-xs font-extrabold shadow-sm">
                      {bundle.badge_text}
                    </span>
                  )}
                  {savingsPct > 0 && (
                    <span className="rounded-full bg-[#1A3C34] text-white px-3 py-1 text-xs font-extrabold shadow-sm">
                      -{savingsPct}%
                    </span>
                  )}
                </div>
              </div>
            </div>

            {thumbs.length > 1 && (
              <div className="grid grid-cols-4 gap-2.5">
                {thumbs.slice(0, 4).map((url, idx) => (
                  <div
                    key={`${url}-${idx}`}
                    className="aspect-square rounded-2xl overflow-hidden border border-[#4B9393]/15 bg-white"
                  >
                    <img
                      src={url}
                      alt={title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right: Info, Included Kits, Pricing & Actions */}
          <div className="lg:col-span-6 space-y-6">
            <div className="rounded-3xl border border-[#4B9393]/15 bg-white p-6 sm:p-8 shadow-sm space-y-5">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#4B9393]/12 text-[#2A7B7B] px-3 py-1 text-xs font-extrabold uppercase tracking-wider">
                <Layers size={13} />
                {isAr
                  ? `باقة ${kits.length} منتجات تعليمية`
                  : `Coffret Pack (${kits.length} kits inclus)`}
              </div>

              <h1 className="font-display text-2xl sm:text-4xl font-black text-[#1A3C34] leading-tight">
                {title}
              </h1>

              {/* Price & Savings */}
              <div className="flex flex-wrap items-baseline gap-3 pb-4 border-b border-[#4B9393]/15">
                <span className="font-display text-3xl sm:text-4xl font-black text-[#1A3C34]">
                  {bundle.bundle_price} {isAr ? "درهم" : "MAD"}
                </span>
                {bundle.compare_at_price > bundle.bundle_price && (
                  <span className="text-lg line-through text-[#1A3C34]/45 font-bold">
                    {bundle.compare_at_price} {isAr ? "درهم" : "MAD"}
                  </span>
                )}
                {savingsMad > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#F67D56]/15 text-[#F67D56] px-3 py-1 text-xs font-extrabold">
                    <Sparkles size={13} />
                    {isAr
                      ? `توفّر ${savingsMad} درهم (-${savingsPct}%)`
                      : `Vous économisez ${savingsMad} MAD (-${savingsPct}%)`}
                  </span>
                )}
              </div>

              {description && (
                <p className="text-sm sm:text-base text-[#1A3C34]/80 leading-relaxed whitespace-pre-line">
                  {description}
                </p>
              )}

              {/* Constituent Kits Breakdown */}
              <div className="space-y-2.5">
                <p className="text-xs font-extrabold uppercase tracking-wider text-[#4B9393] flex items-center gap-1.5">
                  <Package size={14} />
                  {isAr
                    ? "محتويات هذه الباقة بالتفصيل:"
                    : "Kits inclus dans ce pack :"}
                </p>

                <div className="space-y-2">
                  {kits.map((kit) => (
                    <Link
                      key={kit.product_id}
                      href={`/product/${kit.handle}`}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-[#4B9393]/15 bg-[#F3EFE6]/45 hover:bg-[#F3EFE6] p-3 transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={kit.imageUrl}
                          alt={kit.title}
                          className="size-12 rounded-xl object-cover border border-[#4B9393]/15 shrink-0 bg-white"
                        />
                        <div className="min-w-0">
                          <p className="font-bold text-sm text-[#1A3C34] truncate">
                            <span className="text-[#4B9393]">
                              {kit.quantity}×
                            </span>{" "}
                            {isAr && kit.title_ar?.trim()
                              ? kit.title_ar
                              : kit.title}
                          </p>
                          <p className="text-xs text-[#1A3C34]/65">
                            {isAr ? "القيمة منفرداً:" : "Valeur unitaire :"}{" "}
                            {kit.priceMad} MAD
                          </p>
                        </div>
                      </div>
                      <Check size={16} className="text-emerald-600 shrink-0" />
                    </Link>
                  ))}
                </div>
              </div>

              {/* Action CTAs */}
              <div className="space-y-2.5 pt-2">
                <Button
                  type="button"
                  disabled={adding || !inStock}
                  onClick={() => void handleAddPackToCart()}
                  className="w-full h-13 rounded-2xl bg-[#F67D56] hover:bg-[#e56c45] text-white font-bold text-sm sm:text-base gap-2 shadow-md cursor-pointer"
                >
                  {adding ? (
                    <LoaderCircle size={18} className="animate-spin" />
                  ) : (
                    <>
                      <ShoppingBag size={18} />
                      <span>
                        {inStock
                          ? isAr
                            ? `إضافة الباقة إلى السلة • ${bundle.bundle_price} درهم`
                            : `Ajouter le Pack au panier • ${bundle.bundle_price} MAD`
                          : isAr
                          ? "نفدت الكمية مؤقتاً"
                          : "Temporairement en rupture"}
                      </span>
                    </>
                  )}
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  disabled={!inStock}
                  onClick={handleDirectCodOrder}
                  className="w-full h-12 rounded-2xl border-2 border-[#1A3C34] text-[#1A3C34] hover:bg-[#1A3C34] hover:text-white font-bold text-xs sm:text-sm cursor-pointer transition"
                >
                  {isAr
                    ? "اطلب الباقة الآن • الدفع عند الاستلام (COD)"
                    : "Commander ce Pack maintenant • Paiement à la livraison (COD)"}
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-[#4B9393]/15 bg-white p-3.5 flex items-start gap-2.5 text-xs">
                <Truck size={18} className="text-[#4B9393] shrink-0 mt-0.5" />
                <div>
                  <strong className="block">
                    {isAr ? "توصيل سريع 24-48 ساعة" : "Livraison 24-48h"}
                  </strong>
                  <span className="text-[#1A3C34]/65">
                    {isAr ? "جميع مدن المغرب" : "Partout au Maroc"}
                  </span>
                </div>
              </div>
              <div className="rounded-2xl border border-[#4B9393]/15 bg-white p-3.5 flex items-start gap-2.5 text-xs">
                <ShieldCheck
                  size={18}
                  className="text-[#4B9393] shrink-0 mt-0.5"
                />
                <div>
                  <strong className="block">
                    {isAr ? "الدفع عند الاستلام" : "Paiement à la réception"}
                  </strong>
                  <span className="text-[#1A3C34]/65">
                    {isAr ? "افحص طلبيتك أولاً" : "100% sécurisé en espèces"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      <Footer />

      <StoreCartSheet
        open={isCartOpen}
        onOpenChange={setIsCartOpen}
        onOpenCODCheckout={() => {
          setDirectCodItem(undefined);
          setIsCODModalOpen(true);
        }}
      />

      <CODCheckoutModal
        open={isCODModalOpen}
        onOpenChange={(v) => {
          setIsCODModalOpen(v);
          if (!v) setDirectCodItem(undefined);
        }}
        directItem={directCodItem}
      />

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
