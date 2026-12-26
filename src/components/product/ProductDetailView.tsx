"use client";

import { TEFLOOK_TARGET_AGE } from "@/lib/teflook-age-matrix";
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { rememberProductPillar } from "@/lib/guide-interests";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Heart,
  HeartHandshake,
  LoaderCircle,
  Minus,
  Plus,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Truck,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { ProductContentBlocks } from "@/components/product/ProductContentBlocks";
import { AnnouncementBar, ProductAnnouncementTicker } from "@/components/layout/AnnouncementBar";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { LazyCODCheckoutModal } from "@/components/cart/LazyCODCheckoutModal";
import { CartNoticeToast } from "@/components/cart/CartNoticeToast";
import {
  CartDrawerUpsell,
  ProductPageUpsellCards,
} from "@/components/upsell/StorefrontUpsells";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useCartStore } from "@/lib/shopify-cart";
import type { ShopifyProduct } from "@/lib/shopify-storefront";
import {
  getChildStoreCategory,
  getCollectionSlug,
} from "@/lib/teflook-categories";
import { ProductLocaleContext, useTefLookLanguage } from "@/lib/teflook-language";
import { getLocalizedProduct } from "@/lib/product-localization";
import type { ProductRatingSummary } from "@/lib/reviews-service";
import { ProductInfoTabs } from "@/components/product/ProductInfoTabs";
import { ProductCard } from "@/components/product/ProductCard";
import { FAQAccordion } from "@/components/faq/FAQAccordion";
import { cleanWhatsAppNumber, fetchSiteSettings } from "@/lib/site-settings";
import type { CODOrderItem } from "@/lib/cod-service";
import {
  normalizeProductPageContent,
  TEFLOOK_DEFAULT_GUARANTEES,
  type ProductGuaranteeItem,
} from "@/lib/product-page-content";
import { trackEcommerceEvent } from "@/lib/tracking-pixels";
import { cn } from "@/lib/utils";
import { canOptimizeStorefrontImage } from "@/lib/storefront-image";

import { ProductLayoutSections, type ProductLayoutPreview } from "./ProductLayoutSections";
import { layoutText, type LayoutLocale, type ProductLayout, type Section } from "@/lib/product-layout";

const ProductReviewsSection = dynamic(() => import("./ProductReviewsSection").then((mod) => mod.ProductReviewsSection), {
  ssr: false,
});

interface ProductDetailViewProps {
  product: ShopifyProduct;
  relatedProducts: ShopifyProduct[];
  layout?: ProductLayout | null;
  preview?: ProductLayoutPreview;
  forcedLocale?: LayoutLocale;
}

export function ProductDetailView(props: ProductDetailViewProps) {
  return (
    <ProductLocaleContext.Provider value={props.forcedLocale}>
      <ProductPageBody key={props.product.id} {...props} />
    </ProductLocaleContext.Provider>
  );
}

function ProductPageBody({ product, relatedProducts, layout, preview }: ProductDetailViewProps) {
  const isPreview = Boolean(preview);
  const buy = layout?.sections.find(({ type }) => type === "buy");
  const buyOptions = buy?.buy;
  const hasReviews = !layout || layout.sections.some(({ type, hidden }) => type === "reviews" && !hidden);
  const hasOrderBox = !layout || Boolean(buy && !buy.hidden);
  const [whatsappPhone, setWhatsappPhone] = useState("212600000000");

  useEffect(() => {
    if (isPreview) return;
    void useCartStore.persist.rehydrate();
    fetchSiteSettings().then((s) => {
      if (s?.whatsapp_phone) {
        setWhatsappPhone(cleanWhatsAppNumber(s.whatsapp_phone));
      }
    });
  }, [isPreview]);

  const { direction, locale, t, isMounted } = useTefLookLanguage();
  const images = product.images.edges.map((e) => e.node);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);


  const safeImageIndex =
    images.length > 0 ? Math.min(selectedImageIndex, images.length - 1) : 0;
  const activeImage = images[safeImageIndex];
  const mainImageSrc = activeImage?.url || "/images/Untitled Design.png";
  const reviewsSectionRef = useRef<HTMLElement>(null);
  const [showReviews, setShowReviews] = useState(false);

  useEffect(() => {
    const section = reviewsSectionRef.current;
    if (!section || showReviews || !hasReviews || isPreview || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setShowReviews(true);
    }, { rootMargin: "600px 0px" });
    observer.observe(section);
    return () => observer.disconnect();
  }, [showReviews, hasReviews, layout, isPreview]);
  const [quantity, setQuantity] = useState(1);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [selectedPackId, setSelectedPackId] = useState<string | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCODModalOpen, setIsCODModalOpen] = useState(false);
  const [directCodItem, setDirectCodItem] = useState<CODOrderItem | undefined>(
    undefined
  );
  const [showStickyBar, setShowStickyBar] = useState(false);
  const [openAccordion, setOpenAccordion] = useState<
    "description" | "specs" | "shipping" | null
  >("description");
  const orderBoxRef = useRef<HTMLDivElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const [notice, setNotice] = useState("");
  const [noticeTick, setNoticeTick] = useState(0);
  const [adding, setAdding] = useState(false);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setNoticeTick((n) => n + 1);
  }, []);

  const dismissNotice = useCallback(() => {
    setNotice("");
    useCartStore.setState({ error: null });
  }, []);
  const [liveRatingSummary, setLiveRatingSummary] = useState<{
    rating: number;
    reviewsCount: number;
  }>({
    rating: typeof product.rating === "number" ? product.rating : 0,
    reviewsCount: typeof product.reviewsCount === "number" ? product.reviewsCount : 0,
  });

  const handleSummaryCalculated = useCallback((s: ProductRatingSummary) => {
    setLiveRatingSummary((prev) => {
      if (prev.rating === s.averageRating && prev.reviewsCount === s.totalReviews) {
        return prev;
      }
      return {
        rating: s.averageRating,
        reviewsCount: s.totalReviews,
      };
    });
  }, []);

  const { error: cartError } = useCartStore();

  const pageContent = useMemo(
    () => normalizeProductPageContent(product.pageContent),
    [product.pageContent]
  );
  const packs = pageContent.packs;
  const activePack = useMemo(
    () => packs.find((p) => p.id === selectedPackId) || packs[0] || null,
    [packs, selectedPackId]
  );

  useEffect(() => {
    const el = orderBoxRef.current;
    if (!el || !hasOrderBox || isPreview || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const scrolledPast =
          !entry.isIntersecting && entry.boundingClientRect.top < 0;
        setShowStickyBar(scrolledPast);
      },
      { threshold: 0.05 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [hasOrderBox, layout, isPreview]);

  const currentVariant =
    (selectedVariantId
      ? product.variants.edges.find((e) => e.node.id === selectedVariantId)?.node
      : null) ||
    product.variants.edges.find((e) => e.node.availableForSale)?.node ||
    product.variants.edges[0]?.node;

  const currentPrice = currentVariant
    ? Number(currentVariant.price.amount)
    : Number(product.priceRange.minVariantPrice.amount);

  const comparePrice = currentVariant?.compareAtPrice
    ? Number(currentVariant.compareAtPrice.amount)
    : product.compareAtPriceRange?.minVariantPrice
    ? Number(product.compareAtPriceRange.minVariantPrice.amount)
    : null;

  const effectiveTotalMad = activePack
    ? activePack.price_mad
    : currentPrice * quantity;
  const effectiveQuantity = activePack ? activePack.quantity : quantity;
  const effectiveUnitPrice = activePack
    ? Math.round((activePack.price_mad / Math.max(1, activePack.quantity)) * 100) / 100
    : currentPrice;
  const effectiveCompareMad = activePack
    ? activePack.compare_at_price_mad ?? null
    : comparePrice && comparePrice > currentPrice
    ? comparePrice * quantity
    : null;
  const effectiveSavingsMad =
    effectiveCompareMad && effectiveCompareMad > effectiveTotalMad
      ? Math.round(effectiveCompareMad - effectiveTotalMad)
      : null;

  useEffect(() => {
    if (isPreview) return;
    trackEcommerceEvent("ViewContent", {
      contentId: product.id,
      contentIds: [product.id],
      contentName: product.title,
      category: product.productType,
      value: currentPrice,
      currency: "MAD",
      numItems: 1,
      items: [
        {
          id: product.id,
          name: product.title,
          price: currentPrice,
          quantity: 1,
          category: product.productType,
        },
      ],
    });
  }, [product.id, product.title, product.productType, currentPrice, isPreview]);

  const savingsMad = effectiveSavingsMad;

  const canonicalCategory = getChildStoreCategory(product);
  const categorySlug = getCollectionSlug(canonicalCategory);
  useEffect(() => { if (!isPreview) rememberProductPillar(categorySlug); }, [categorySlug, isPreview]);
  const localized = getLocalizedProduct(product, locale);
  const isAvailable = Boolean(currentVariant?.availableForSale);

  const benefitHook = useMemo(() => {
    const raw = String(localized.description || "")
      .replace(/^#+\s*/gm, "")
      .split(/\n+/)
      .map((l) => l.replace(/^[•\-\*]\s*/, "").trim())
      .find((l) => l.length > 18);
    if (!raw) return "";
    return raw.length > 145 ? `${raw.slice(0, 142).trim()}…` : raw;
  }, [localized.description]);

  function handleDirectCodCheckout() {
    if (isPreview || !isAvailable || !currentVariant) return;
    setDirectCodItem({
      productId: product.id,
      variantId: activePack ? `${currentVariant.id}__${activePack.id}` : currentVariant.id,
      title: localized.title,
      variantTitle: activePack
        ? activePack.label
        : currentVariant?.title && currentVariant.title !== "Default Title"
        ? currentVariant.title
        : undefined,
      price: effectiveUnitPrice,
      quantity: effectiveQuantity,
      imageUrl: activePack?.thumbnail_url || activeImage?.url,
    });
    setIsCODModalOpen(true);
  }

  function scrollToOrderBox() {
    orderBoxRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function handleAddToCart() {
    if (isPreview || !currentVariant || adding) return;
    setAdding(true);
    await useCartStore.getState().addItem({
      product,
      variantId: activePack
        ? `${currentVariant.id}__${activePack.id}`
        : currentVariant.id,
      variantTitle: activePack ? activePack.label : currentVariant.title,
      price: {
        amount: effectiveUnitPrice.toFixed(2),
        currencyCode: currentVariant.price.currencyCode || "MAD",
      },
      quantity: effectiveQuantity,
      selectedOptions: currentVariant.selectedOptions,
    });
    setAdding(false);
    const error = useCartStore.getState().error;
    if (error) {
      showNotice(error);
    } else {
      showNotice(`${t("product.addedPrefix")}${localized.title}`);
      setIsCartOpen(true);
    }
  }

  const whatsappEnabled = product.whatsappOrderEnabled !== false && buyOptions?.whatsapp !== false;
  const whatsappOrderUrl = `https://wa.me/${whatsappPhone}?text=${encodeURIComponent(
    locale === "ar"
      ? `مرحباً تيفلوك، أود طلب المنتج : ${localized.title}${
          activePack ? ` (${activePack.label})` : ""
        } (${effectiveTotalMad} درهم)${activePack ? "" : ` بالكمية ${quantity}`}.`
      : `Bonjour TefLook, je souhaite commander : ${localized.title}${
          activePack ? ` (${activePack.label})` : ""
        } (${effectiveTotalMad} MAD)${activePack ? "" : ` en quantité ${quantity}`}.`
  )}`;

  function renderGallery(activeGalleryId?: string) {
    return (
      <div className={cn("flex flex-col gap-3.5", !layout && "lg:col-span-6 lg:sticky lg:top-24")}>
        <div className="m-[11px] sm:m-[15px]">
          <div
            data-layout-gallery-image
            className="relative aspect-square w-full overflow-hidden rounded-2xl bg-white group touch-pan-y"
            onTouchStart={(e) => {
              touchStartXRef.current = e.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              if (touchStartXRef.current === null || images.length <= 1) return;
              const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
              const diff = touchStartXRef.current - endX;
              touchStartXRef.current = null;
              if (Math.abs(diff) < 36) return;
              if (diff > 0) {
                setSelectedImageIndex((safeImageIndex + 1) % images.length);
              } else {
                setSelectedImageIndex(
                  (safeImageIndex - 1 + images.length) % images.length
                );
              }
            }}
          >
            <Image
              key={mainImageSrc}
              src={mainImageSrc}
              alt={activeImage?.altText || localized.title}
              fill
              sizes="(min-width: 1240px) 535px, (min-width: 1024px) calc((100vw - 144px) / 2), (min-width: 640px) calc(100vw - 78px), calc(100vw - 54px)"
              unoptimized={!canOptimizeStorefrontImage(mainImageSrc)}
              loading={layout?.sections.find(({ type, hidden }) => type === "gallery" && !hidden)?.id === activeGalleryId || !layout ? "eager" : "lazy"}
              fetchPriority={safeImageIndex === 0 ? "high" : undefined}
              className="size-full object-cover animate-in fade-in duration-300 transition-transform duration-500 group-hover:scale-105"
            />

            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedImageIndex(
                      (safeImageIndex - 1 + images.length) % images.length
                    )
                  }
                  aria-label={locale === "ar" ? "الصورة السابقة" : "Photo précédente"}
                  className="absolute start-3 top-1/2 -translate-y-1/2 grid size-9 sm:size-10 place-items-center rounded-full bg-white/95 text-[#1A3C34] border border-[#4B9393]/15 shadow-sm opacity-90 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-[#4B9393] hover:text-white transition-all cursor-pointer"
                >
                  <ChevronLeft
                    size={18}
                    className={cn(locale === "ar" && "rotate-180")}
                  />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedImageIndex((safeImageIndex + 1) % images.length)
                  }
                  aria-label={locale === "ar" ? "الصورة التالية" : "Photo suivante"}
                  className="absolute end-3 top-1/2 -translate-y-1/2 grid size-9 sm:size-10 place-items-center rounded-full bg-white/95 text-[#1A3C34] border border-[#4B9393]/15 shadow-sm opacity-90 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-[#4B9393] hover:text-white transition-all cursor-pointer"
                >
                  <ChevronRight
                    size={18}
                    className={cn(locale === "ar" && "rotate-180")}
                  />
                </button>
                <span
                  dir="ltr"
                  className="absolute bottom-3 end-3 rounded-full bg-[#1A3C34]/75 backdrop-blur-xs px-3 py-1 font-sans text-[11px] font-semibold text-white tabular-nums"
                >
                  {safeImageIndex + 1} / {images.length}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Thumbnail Strip */}
        {images.length > 1 && (
          <div className="flex items-center gap-3 overflow-x-auto no-scrollbar pb-1 pt-0.5">
            {images.map((img, index) => {
              const isActive = safeImageIndex === index;
              return (
                <button
                  type="button"
                  key={`${img.url}-${index}`}
                  onClick={() => setSelectedImageIndex(index)}
                  aria-label={
                    locale === "ar"
                      ? `عرض الصورة ${index + 1}`
                      : `Voir photo ${index + 1}`
                  }
                  aria-pressed={isActive}
                  className={cn(
                    "relative w-16 h-16 sm:w-20 sm:h-20 shrink-0 overflow-hidden rounded-2xl transition-opacity cursor-pointer bg-white",
                    isActive
                      ? "opacity-100"
                      : "opacity-75 hover:opacity-100"
                  )}
                >
                  <Image
                    src={img.url}
                    alt={`${localized.title} - ${index + 1}`}
                    fill
                    sizes="(min-width: 640px) 76px, 60px"
                    unoptimized={!canOptimizeStorefrontImage(img.url)}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  function renderTrust() {
    return (
      <div className="grid grid-cols-3 gap-2 rounded-2xl border border-[#4B9393]/15 bg-white px-3 py-3 text-center">
        <div className="flex flex-col items-center gap-1">
          <Sparkles className="h-4 w-4 text-[#FCC846]" />
          <span className="text-[11px] font-bold leading-tight text-[#1A3C34]">
            {locale === "ar" ? `بدون شاشات · ${TEFLOOK_TARGET_AGE.ar}` : `Sans écran · ${TEFLOOK_TARGET_AGE.fr}`}
          </span>
        </div>
        <div className="flex flex-col items-center gap-1 border-x border-[#1A3C34]/10 px-1">
          <Truck className="h-4 w-4 text-[#4B9393]" />
          <span className="text-[11px] font-bold leading-tight text-[#1A3C34]">
            {locale === "ar" ? "توصيل بكل المغرب" : "Livraison Maroc"}
          </span>
        </div>
        <div className="flex flex-col items-center gap-1">
          <ShieldCheck className="h-4 w-4 text-[#4B9393]" />
          <span className="text-[11px] font-bold leading-tight text-[#1A3C34]">
            {locale === "ar" ? "الدفع عند الاستلام" : "Paiement livraison"}
          </span>
        </div>
      </div>
    );
  }

  function renderBuy(includeTrust = false) {
    return (
      <div className={cn("flex flex-col gap-5", !layout && "lg:col-span-6")}>
        {/* Title & Conditional Real Reviews Anchor */}
        <div className="space-y-3">
          <h1
            style={buyOptions ? { color: "var(--layout-primary)", textAlign: buy?.align, fontSize: "calc(" + buyOptions.titleSize + "px * var(--layout-scale))", marginBlockEnd: buyOptions.titleSpacing } : undefined}
            className={cn(
              "text-center text-2xl font-bold text-[#1A3C34] sm:text-3xl lg:text-4xl",
              locale === "ar"
                ? "font-sans leading-snug tracking-normal"
                : "font-display leading-tight tracking-tight"
            )}
          >
            {(buy && layoutText(buy.title, locale)) || localized.title}
          </h1>

          {/* Rating anchor: rendered ONLY when real reviews exist */}
          {isMounted && hasReviews && liveRatingSummary.reviewsCount > 0 && (
            <a
              href="#avis-clients"
              onClick={() => setShowReviews(true)}
              className="inline-flex items-center gap-2 font-sans text-xs font-medium text-[#1A3C34]/80 hover:text-[#4B9393] transition-colors"
            >
              <div className="flex items-center gap-0.5 text-[#FCC846]">
                {[...Array(5)].map((_, i) => (
                  <Star
                    key={i}
                    size={15}
                    className={cn(
                      i < Math.round(liveRatingSummary.rating)
                        ? "fill-[#FCC846] text-[#FCC846]"
                        : "text-[#1A3C34]/20 fill-none"
                    )}
                  />
                ))}
              </div>
              <span className="font-bold text-[#1A3C34] tabular-nums">
                {liveRatingSummary.rating.toFixed(1)}
              </span>
              <span>
                ({liveRatingSummary.reviewsCount}{" "}
                {locale === "ar"
                  ? "تقييم معتمد"
                  : liveRatingSummary.reviewsCount > 1
                  ? "avis vérifiés"
                  : "avis vérifié"}
                )
              </span>
            </a>
          )}

          {/* Price + Compare-at + Savings Badge */}
          {buyOptions?.price !== false && <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-3 font-sans sm:gap-x-3 lg:pt-4" dir="ltr">
            {effectiveCompareMad && effectiveCompareMad > effectiveTotalMad && (
              <span className="whitespace-nowrap text-sm font-medium text-[#1A3C34]/65 line-through tabular-nums sm:text-base">
                {effectiveCompareMad} MAD
              </span>
            )}
            <span data-layout-price className="whitespace-nowrap text-xl font-bold leading-tight text-[#1A3C34] tabular-nums sm:text-2xl">
              {effectiveTotalMad} MAD
            </span>
            {buyOptions?.savings !== false && savingsMad && savingsMad > 0 && (
              <span
                dir="auto"
                data-layout-savings
                className="whitespace-nowrap rounded-full bg-[#FCC846]/25 px-2 py-1 text-[11px] font-bold leading-tight text-[#1A3C34] sm:px-2.5 sm:text-xs"
              >
                {locale === "ar" ? `وفر ${savingsMad} درهم` : `Économisez ${savingsMad} MAD`}
              </span>
            )}
          </div>}

          {(isAvailable ? buyOptions?.stock !== false && product.showStockBadge === true : true) && (
          <div
            className={cn(
              "flex w-fit items-center gap-1.5 rounded-full px-3 py-1 font-sans text-xs font-semibold",
              isAvailable
                ? "bg-[#4B9393]/12 text-[#4B9393]"
                : "bg-slate-100 text-slate-600"
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-1.5 rounded-full",
                isAvailable ? "bg-[#4B9393]" : "bg-slate-400"
              )}
            />
            {isAvailable
              ? locale === "ar"
                ? "متوفر"
                : "En stock"
              : locale === "ar"
              ? "نفدت الكمية"
              : "Épuisé"}
          </div>
          )}

          {/* Concise 1-2 line Benefit Hook */}
          {(buy ? layoutText(buy.body, locale) : benefitHook) && (
            <p className="text-sm leading-relaxed text-[#1A3C34]/80">
              {buy ? layoutText(buy.body, locale) : benefitHook}
            </p>
          )}
        </div>

        {/* Interactive Variant Selector Pills (when multiple variants exist) */}
        {product.variants.edges.length > 1 && (
          <div className="space-y-2">
            <p className="font-sans text-xs font-bold uppercase tracking-wider text-[#1A3C34]/65">
              {locale === "ar" ? "اختر الخيار :" : "Choisir votre option :"}
            </p>
            <div className="flex flex-wrap gap-2">
              {product.variants.edges.map(({ node: v }) => {
                const isSelected = currentVariant?.id === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedVariantId(v.id)}
                    className={cn(
                      "rounded-xl border px-3.5 py-2 text-xs font-bold transition-all cursor-pointer",
                      isSelected
                        ? "border-[#4B9393] bg-[#4B9393] text-white shadow-2xs"
                        : "border-[#1A3C34]/15 bg-white text-[#1A3C34] hover:border-[#4B9393]/60"
                    )}
                  >
                    {v.title}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* DTC Pack / Offres Quantité Selector Cards (if configured in Admin) */}
        {packs.length > 0 && (
          <div className="space-y-2.5">
            <p className="font-sans text-xs font-bold uppercase tracking-wider text-[#1A3C34]/70">
              {locale === "ar" ? "اختر الباقة المناسبة :" : "Choisissez votre offre :"}
            </p>
            <div className="space-y-2.5">
              {packs.map((pack) => {
                const isSelected = activePack?.id === pack.id;
                const packSavings =
                  pack.compare_at_price_mad &&
                  pack.compare_at_price_mad > pack.price_mad
                    ? Math.round(pack.compare_at_price_mad - pack.price_mad)
                    : null;
                return (
                  <button
                    key={pack.id}
                    type="button"
                    onClick={() => setSelectedPackId(pack.id)}
                    className={cn(
                      "relative flex w-full items-center justify-between gap-3 rounded-2xl border-2 p-3.5 text-start transition-all cursor-pointer bg-white",
                      isSelected
                        ? "border-[#4B9393] bg-[#4B9393]/5 shadow-xs"
                        : "border-[#1A3C34]/12 hover:border-[#4B9393]/50"
                    )}
                  >
                    {pack.badge && (
                      <span className="absolute -top-2.5 end-3 rounded-full bg-[#F67D56] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#102820] shadow-2xs">
                        {pack.badge}
                      </span>
                    )}
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={cn(
                          "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2",
                          isSelected
                            ? "border-[#4B9393] bg-[#4B9393] text-white"
                            : "border-[#1A3C34]/25 bg-white"
                        )}
                      >
                        {isSelected && <Check size={12} />}
                      </span>
                      {pack.thumbnail_url && (
                        <img
                          src={pack.thumbnail_url}
                          alt={pack.label}
                          loading="lazy"
                          decoding="async"
                          className="h-11 w-11 shrink-0 rounded-xl border border-[#1A3C34]/10 object-cover bg-[#FAF8F5]"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="font-display text-sm font-bold text-[#1A3C34] truncate">
                          {pack.label}
                        </p>
                        {packSavings && (
                          <p className="text-[11px] font-semibold text-[#4B9393]">
                            {locale === "ar"
                              ? `توفير ${packSavings} درهم`
                              : `Économisez ${packSavings} MAD`}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 text-end" dir="ltr">
                      <p className="font-sans text-base font-extrabold text-[#1A3C34] tabular-nums">
                        {pack.price_mad} MAD
                      </p>
                      {pack.compare_at_price_mad &&
                        pack.compare_at_price_mad > pack.price_mad && (
                          <p className="font-sans text-xs text-[#1A3C34]/45 line-through tabular-nums">
                            {pack.compare_at_price_mad} MAD
                          </p>
                        )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Compact Trustworthy COD Order Card */}
        <div
          id="product-order-box"
          ref={orderBoxRef}
          className="rounded-3xl bg-white p-5 sm:p-6 space-y-4"
          style={layout ? { borderRadius: "var(--layout-radius)", padding: "var(--layout-spacing)", boxShadow: "var(--layout-shadow)" } : undefined}
        >
          {/* Quantity selector hidden when Pack selector handles quantity */}
          <div className="flex items-center justify-between gap-3">
            {!activePack ? (
              <div className="flex flex-col items-start gap-1.5">
                <span id="product-quantity-label" className="font-sans text-sm font-semibold text-[#1A3C34]">
                  {locale === "ar" ? "الكمية" : "Quantité"}
                </span>
                <div
                  role="group"
                  aria-labelledby="product-quantity-label"
                  className="inline-flex h-11 items-center rounded-xl border border-[#F67D56]/30 bg-[#FFF5EF] px-1"
                >
                  <button
                    type="button"
                    disabled={quantity <= 1}
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    aria-label={locale === "ar" ? "تقليل الكمية" : "Diminuer la quantité"}
                    className="grid size-9 cursor-pointer place-items-center rounded-lg text-[#71351F] transition-colors enabled:hover:bg-[#FFE7DB] disabled:cursor-default disabled:text-[#A06C58]"
                  >
                    <Minus size={16} />
                  </button>
                  <span className="min-w-9 px-1 text-center font-sans text-sm font-bold text-[#71351F] tabular-nums">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => q + 1)}
                    aria-label={locale === "ar" ? "زيادة الكمية" : "Augmenter la quantité"}
                    className="grid size-9 cursor-pointer place-items-center rounded-lg text-[#71351F] transition-colors hover:bg-[#FFE7DB]"
                  >
                    <Plus size={16} />
                  </button>
                </div>
              </div>
            ) : (
              <span className="text-xs font-bold text-[#4B9393]">
                {activePack.label} ({effectiveQuantity} {effectiveQuantity > 1 ? "unités" : "unité"})
              </span>
            )}
          </div>

          {/* Product Page Upsell Offers */}
          {!layout && !isPreview && <ProductPageUpsellCards
            productId={product.id}
            currentProductPriceMad={currentPrice}
            isAr={locale === "ar"}
          />}

          {/* Primary Direct COD Order CTA */}
          {buyOptions?.cod !== false && <Button
            type="button"
            data-layout-cta
            onClick={handleDirectCodCheckout}
            disabled={!isAvailable}
            className={cn(buyOptions?.sheen !== false && "cta-sheen-btn", "mx-auto flex w-[96%] max-w-full min-h-[52px] sm:min-h-[56px] items-center justify-center rounded-2xl bg-[#F67D56] hover:bg-[#e56b43] px-6 font-sans text-sm sm:text-base font-semibold tracking-tight text-white shadow-md hover:shadow-lg hover:-translate-y-[1px] active:scale-[0.99] transition-all duration-200 cursor-pointer disabled:opacity-50")}
          >
            {locale === "ar" ? "اطلب الآن" : "Commander maintenant"}
          </Button>}

          {/* Secondary Add to Cart + WhatsApp */}
          <div
            className={cn(
              "grid grid-cols-1 gap-2.5",
              whatsappEnabled && buyOptions?.cart !== false && "sm:grid-cols-2"
            )}
          >
            {buyOptions?.cart !== false && <Button
              type="button"
              variant="outline"
              onClick={handleAddToCart}
              disabled={adding || !isAvailable}
              className="h-11 rounded-xl border-[#4B9393]/30 bg-white hover:bg-[#FAF8F5] text-[#1A3C34] font-sans text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {adding ? (
                <LoaderCircle className="animate-spin size-4" />
              ) : (
                <>
                  <ShoppingBag size={15} />
                  <span>{locale === "ar" ? "أضف إلى السلة" : "Ajouter au panier"}</span>
                </>
              )}
            </Button>}

            {whatsappEnabled && (
              <a
                href={isPreview ? "#" : whatsappOrderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[#25D366]/35 bg-[#25D366]/8 hover:bg-[#25D366]/15 text-[#1A3C34] font-sans text-xs font-bold px-4 transition-colors"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 32 32"
                  className="size-5 shrink-0 fill-current text-[#1A8F46]"
                >
                  <path d="M16.004 2.667C8.64 2.667 2.67 8.636 2.67 16c0 2.352.616 4.648 1.787 6.67L2.56 29.44l6.944-1.82A13.27 13.27 0 0 0 16.004 29.333c7.363 0 13.33-5.969 13.33-13.333 0-7.364-5.967-13.333-13.33-13.333zm0 24.426a11.05 11.05 0 0 1-5.64-1.544l-.404-.24-4.121 1.08 1.1-4.017-.263-.419a11.035 11.035 0 0 1-1.7-5.953c0-6.112 4.974-11.086 11.088-11.086 2.961 0 5.744 1.153 7.837 3.247a11.015 11.015 0 0 1 3.248 7.839c0 6.113-4.974 11.093-11.145 11.093zm6.08-8.304c-.333-.167-1.971-.973-2.276-1.084-.305-.111-.527-.167-.75.167-.222.333-.86 1.084-1.054 1.306-.194.222-.389.25-.722.083-.333-.167-1.406-.518-2.679-1.653-.99-.883-1.658-1.974-1.852-2.307-.194-.333-.021-.513.146-.68.15-.149.333-.389.5-.583.166-.195.222-.334.333-.556.111-.222.055-.417-.028-.583-.083-.167-.75-1.806-1.027-2.473-.27-.65-.546-.562-.75-.572l-.638-.011c-.222 0-.583.083-.888.417-.305.333-1.166 1.139-1.166 2.778s1.194 3.223 1.36 3.445c.167.222 2.348 3.586 5.69 5.028.795.343 1.416.548 1.9.701.798.254 1.525.218 2.099.132.64-.096 1.971-.806 2.248-1.584.278-.778.278-1.445.195-1.584-.083-.139-.305-.222-.638-.389z" />
                </svg>
                <span>{locale === "ar" ? "طلب عبر واتساب" : "Commander via WhatsApp"}</span>
              </a>
            )}
          </div>
        </div>
        {includeTrust && renderTrust()}
      </div>
    );
  }

  function renderReviews() {
    return (
      <section id="avis-clients" ref={reviewsSectionRef} className={layout ? "" : "store-shell py-8 sm:py-12"}>
        {isPreview ? (
          <p>{liveRatingSummary.reviewsCount} {locale === "ar" ? "تقييمات" : "avis clients"}</p>
        ) : showReviews && (
          <ProductReviewsSection
            productId={product.id}
            productHandle={product.handle}
            productTitle={localized.title}
            onSummaryCalculated={handleSummaryCalculated}
          />
        )}
      </section>
    );
  }

  function renderRelatedProducts() {
    return (
      relatedProducts.length > 0 && (
        <div className={layout ? "" : "store-shell py-12 sm:py-16 border-t border-[#4B9393]/12"}>
          {!layout && <div className="mb-8 flex items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-[#F67D56]">
                {locale === "ar" ? "أكمل تشكيلتك المختارة" : "Complétez votre sélection"}
              </p>
              <h2 className="mt-1.5 font-display text-2xl sm:text-3xl font-extrabold text-[#1A3C34]">
                {locale === "ar" ? "قد يعجبك أيضاً" : "Vous aimerez aussi"}
              </h2>
            </div>
            <Link
              href="/collections"
              className="text-xs font-bold text-[#4B9393] hover:text-[#F67D56] transition-colors shrink-0"
            >
              {locale === "ar" ? "استكشف الكتالوج ←" : "Voir tout le catalogue →"}
            </Link>
          </div>}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-3 gap-y-6 sm:gap-x-6 sm:gap-y-8">
            {relatedProducts.map((rel) => isPreview ? (
              <Link href={"/product/" + rel.handle} className="rounded-xl border p-3" key={rel.id}>{getLocalizedProduct(rel, locale).title}</Link>
            ) : (
              <ProductCard
                key={rel.id}
                product={rel}
                onAdded={() => setIsCartOpen(true)}
                onNotice={showNotice}
              />
            ))}
          </div>
        </div>
      )
    );
  }

  function renderLayout(currentLayout: ProductLayout) {
    function renderSlot(section: Section) {
      switch (section.type) {
        case "announcement": return <ProductAnnouncementTicker legacyMessages={pageContent.marquee_items} />;
        case "gallery": return renderGallery(section.id);
        case "buy": return renderBuy();
        case "trust": return renderTrust();
        case "benefits": {
          const features = localized.features.length ? localized.features : pageContent.story_benefits;
          return <ul className="list-inside list-disc">{features.map((feature, index) => <li key={index}>{feature}</li>)}</ul>;
        }
        case "rich": return isPreview ? (
          <p className="whitespace-pre-line">{localized.description}</p>
        ) : <ProductContentBlocks key={product.id} productId={product.id} />;
        case "faq": return <FAQAccordion product={product} />;
        case "reviews": return renderReviews();
        case "recommendations": return <>
          {!isPreview && <ProductPageUpsellCards productId={product.id} currentProductPriceMad={currentPrice} isAr={locale === "ar"} />}
          {renderRelatedProducts()}
        </>;
        case "sticky":
          if (!isPreview && (!isAvailable || !hasOrderBox || !showStickyBar)) return null;
          return <Button type="button" data-layout-cta data-mobile-order-bar onClick={scrollToOrderBox}
            className={cn("min-h-[52px]", section.buy.sheen && "cta-sheen-btn")}>
            {layoutText(section.title, locale) || (locale === "ar" ? "اطلب الآن" : "Commander maintenant")}
          </Button>;
        default: return null;
      }
    }

    return <ProductLayoutSections layout={currentLayout} locale={locale} preview={preview} renderSlot={renderSlot} />;
  }

  if (layout && isPreview) {
    return <div lang={locale} dir={direction} className="min-h-full bg-white text-[#1A3C34]">{renderLayout(layout)}</div>;
  }

  return (
    <div lang={locale} dir={direction} className="min-h-screen bg-white text-[#1A3C34] flex flex-col">
      {!layout && <AnnouncementBar />}

      {/* 1. Auto-Hide Sticky Header */}
      <Header
        onOpenCart={() => setIsCartOpen(true)}
        isCartOpen={isCartOpen}
        defaultSearchOpen={false}
      />

      {/* 3. Above-the-Fold Shopify DTC Gallery + Buy Box */}
      <main className="flex-1">
        {layout ? renderLayout(layout) : <>
        <section className="store-shell py-8 sm:py-12 lg:py-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            {/* Left Column: Sharp Aspect-Square Gallery with Mobile Swipe */}
            {renderGallery()}
            {renderBuy(true)}
          </div>
        </section>

        <ProductContentBlocks key={product.id} productId={product.id} />

        {/* 4. Editorial Story Block (White section) */}
        <section className="bg-white border-y border-[#4B9393]/12 py-12 sm:py-16">
          <div className="store-shell space-y-12">
            {pageContent.story_headline ||
            pageContent.story_intro ||
            pageContent.story_benefits.length > 0 ? (
              <div className="max-w-4xl mx-auto rounded-3xl border border-[#4B9393]/15 bg-[#FAF8F5] p-6 sm:p-10 space-y-6">
                <div className="space-y-2.5 text-center sm:text-start">
                  <span className="text-[11px] font-bold uppercase tracking-[0.15em] text-[#F67D56]">
                    {locale === "ar" ? "لماذا تفضله الأمهات" : "L'approche TefLook"}
                  </span>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1A3C34]">
                    {pageContent.story_headline ||
                      (locale === "ar"
                        ? "وقت أقل أمام الشاشات، ثقة أكبر كل يوم"
                        : "Moins d'écrans, plus de fierté au quotidien")}
                  </h2>
                  {pageContent.story_intro && (
                    <p className="text-sm sm:text-base leading-relaxed text-[#1A3C34]/80 whitespace-pre-line">
                      {pageContent.story_intro}
                    </p>
                  )}
                </div>

                {pageContent.story_ideal_for && (
                  <div className="rounded-2xl border border-[#4B9393]/20 bg-white px-4 py-3 text-xs sm:text-sm font-semibold text-[#1A3C34]">
                    <span className="text-[#4B9393] font-bold">
                      {locale === "ar" ? "مثالي لـ : " : "Idéal pour : "}
                    </span>
                    <span>{pageContent.story_ideal_for}</span>
                  </div>
                )}

                {pageContent.story_benefits.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="font-display text-sm font-bold uppercase tracking-wider text-[#1A3C34]/75">
                      {locale === "ar" ? "الفوائد الرئيسية" : "Les bénéfices clés"}
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {pageContent.story_benefits.map((benefit, idx) => (
                        <div
                          key={idx}
                          className="flex items-start gap-2.5 rounded-2xl border border-[#4B9393]/12 bg-white p-3.5 text-xs sm:text-sm text-[#1A3C34]"
                        >
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#4B9393] mt-0.5" />
                          <span className="leading-snug font-medium">{benefit}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* Fallback: Pourquoi les mamans l'adorent */
              <div className="space-y-6">
                <div className="text-center max-w-xl mx-auto space-y-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-[0.15em] text-[#F67D56]">
                    {locale === "ar" ? "لماذا تفضله الأمهات" : "L'approche TefLook"}
                  </span>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1A3C34]">
                    {locale === "ar" ? "لماذا تحبه الأمهات؟" : "Pourquoi les mamans l'adorent"}
                  </h2>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
                  <div className="rounded-2xl border border-[#4B9393]/15 bg-[#FAF8F5] p-5 space-y-2">
                    <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#4B9393]/15 text-[#4B9393]">
                      <Sparkles className="h-5 w-5" />
                    </div>
                    <h3 className="font-display text-base font-bold text-[#1A3C34]">
                      {locale === "ar" ? "نمو حقيقي بدون شاشات" : "Éveil concret sans écran"}
                    </h3>
                    <p className="text-xs sm:text-sm leading-relaxed text-[#1A3C34]/75">
                      {locale === "ar"
                        ? "أدوات وأنشطة تساعد الأطفال واليافعين من 3–14 سنة على التركيز والاستقلالية بعيدًا عن الشاشات."
                        : "Des outils et activités pour accompagner les 3–14 ans et encourager l’autonomie et la concentration loin des écrans."}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-[#4B9393]/15 bg-[#FAF8F5] p-5 space-y-2">
                    <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#F67D56]/15 text-[#F67D56]">
                      <HeartHandshake className="h-5 w-5" />
                    </div>
                    <h3 className="font-display text-base font-bold text-[#1A3C34]">
                      {locale === "ar" ? "مناسب للحياة اليومية" : "Pensé pour la vie de famille"}
                    </h3>
                    <p className="text-xs sm:text-sm leading-relaxed text-[#1A3C34]/75">
                      {locale === "ar"
                        ? "سهل الاستخدام يومياً ويعزز التواصل الهادئ بين الآباء والأبناء."
                        : "Facile à intégrer au quotidien à la maison, pour des moments complices sans cris ni stress."}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-[#4B9393]/15 bg-[#FAF8F5] p-5 space-y-2">
                    <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#FCC846]/25 text-[#1A3C34]">
                      <ShieldCheck className="h-5 w-5" />
                    </div>
                    <h3 className="font-display text-base font-bold text-[#1A3C34]">
                      {locale === "ar" ? "شراء مريح وآمن" : "Sérénité & Paiement à réception"}
                    </h3>
                    <p className="text-xs sm:text-sm leading-relaxed text-[#1A3C34]/75">
                      {locale === "ar"
                        ? "توصيل سريع لجميع مدن المغرب مع إمكانية الدفع عند الاستلام."
                        : "Expédition rapide partout au Maroc et règlement en espèces uniquement lorsque vous recevez votre colis."}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* 5. Visual Feature Showcase & Details (2-col Split when showcase content exists) */}
            {(pageContent.showcase_image_url ||
              pageContent.showcase_features.length > 0 ||
              pageContent.showcase_usage_tips) && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center rounded-3xl border border-[#4B9393]/15 bg-[#FAF8F5] p-5 sm:p-8">
                {pageContent.showcase_image_url && (
                  <div className="lg:col-span-6 m-px overflow-hidden rounded-2xl bg-white">
                    <img
                      src={pageContent.showcase_image_url}
                      alt={localized.title}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-auto max-h-[460px] object-contain mx-auto"
                    />
                  </div>
                )}

                <div
                  className={cn(
                    "space-y-5",
                    pageContent.showcase_image_url ? "lg:col-span-6" : "lg:col-span-12"
                  )}
                >
                  {pageContent.showcase_features.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="font-display text-xl font-bold text-[#1A3C34]">
                        {locale === "ar"
                          ? "المواصفات الرئيسية"
                          : "Caractéristiques principales"}
                      </h3>
                      <ul className="space-y-2">
                        {pageContent.showcase_features.map((feat, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2.5 text-sm text-[#1A3C34]/85"
                          >
                            <Check className="h-4 w-4 shrink-0 text-[#4B9393] mt-1" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {pageContent.showcase_usage_tips && (
                    <div className="rounded-2xl border border-[#4B9393]/15 bg-white p-4 space-y-1.5">
                      <h4 className="font-display text-sm font-bold text-[#4B9393]">
                        {locale === "ar" ? "نصائح الاستخدام" : "Conseils d'utilisation"}
                      </h4>
                      <p className="text-xs sm:text-sm leading-relaxed text-[#1A3C34]/80 whitespace-pre-line">
                        {pageContent.showcase_usage_tips}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Interactive Accordion: Description, Specs & Shipping */}
            <div className="max-w-4xl mx-auto space-y-3">
              {/* Accordion 1: Description & Specs */}
              <div className="rounded-2xl border border-[#4B9393]/15 bg-[#FAF8F5] overflow-hidden">
                <button
                  type="button"
                  onClick={() =>
                    setOpenAccordion(openAccordion === "description" ? null : "description")
                  }
                  className="flex w-full items-center justify-between px-5 py-4 text-start font-display text-base font-bold text-[#1A3C34] cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <BookOpen className="h-4 w-4 text-[#4B9393]" />
                    {locale === "ar"
                      ? "الوصف التفصيلي والمواصفات"
                      : "Description & Détails pédagogiques"}
                  </span>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 text-[#4B9393] transition-transform",
                      openAccordion === "description" && "rotate-180"
                    )}
                  />
                </button>
                {openAccordion === "description" && (
                  <div className="border-t border-[#4B9393]/15 bg-white p-5 sm:p-6">
                    <ProductInfoTabs product={product} />
                  </div>
                )}
              </div>

              {/* Accordion 2: Shipping & Returns Morocco */}
              <div className="rounded-2xl border border-[#4B9393]/15 bg-[#FAF8F5] overflow-hidden">
                <button
                  type="button"
                  onClick={() =>
                    setOpenAccordion(openAccordion === "shipping" ? null : "shipping")
                  }
                  className="flex w-full items-center justify-between px-5 py-4 text-start font-display text-base font-bold text-[#1A3C34] cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Truck className="h-4 w-4 text-[#4B9393]" />
                    {locale === "ar"
                      ? "الشحن والإرجاع في المغرب"
                      : "Livraison & Retours au Maroc"}
                  </span>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 text-[#4B9393] transition-transform",
                      openAccordion === "shipping" && "rotate-180"
                    )}
                  />
                </button>
                {openAccordion === "shipping" && (
                  <div className="border-t border-[#4B9393]/15 bg-white p-5 sm:p-6 grid gap-3 sm:grid-cols-2 text-xs sm:text-sm text-[#1A3C34]/80">
                    <div className="flex items-start gap-2.5">
                      <Truck className="h-4 w-4 shrink-0 text-[#4B9393] mt-0.5" />
                      <p>
                        <strong className="text-[#1A3C34] block">
                          {locale === "ar" ? "توصيل 24 إلى 48 ساعة" : "Livraison Express 24–48h"}
                        </strong>
                        {locale === "ar"
                          ? "في جميع مدن المغرب (الدار البيضاء، الرباط، مراكش، طنجة، فاس، أكادير...)."
                          : "Partout au Maroc (Casablanca, Rabat, Marrakech, Tanger, Fès, Agadir...)."}
                      </p>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <RotateCcw className="h-4 w-4 shrink-0 text-[#4B9393] mt-0.5" />
                      <p>
                        <strong className="text-[#1A3C34] block">
                          {locale === "ar" ? "استبدال وإرجاع مرن" : "Échange & retour simplifiés"}
                        </strong>
                        {locale === "ar"
                          ? "فريقنا عبر واتساب يرافقك لأي استبدال خلال 7 أيام."
                          : "Notre support WhatsApp vous accompagne pour tout échange sous 7 jours."}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        <ProductAnnouncementTicker legacyMessages={pageContent.marquee_items} />

        {/* 7. Optional Combo / Spotlight Split Section */}
        {(pageContent.spotlight_headline || pageContent.spotlight_image_url) && (
          <section className="store-shell py-10 sm:py-14">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center rounded-3xl border border-[#4B9393]/15 bg-white p-6 sm:p-10 shadow-sm">
              {pageContent.spotlight_image_url && (
                <div className="lg:col-span-6 overflow-hidden rounded-2xl bg-[#FAF8F5]">
                  <img
                    src={pageContent.spotlight_image_url}
                    alt={pageContent.spotlight_headline || localized.title}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-auto max-h-[420px] object-contain mx-auto"
                  />
                </div>
              )}
              <div
                className={cn(
                  "space-y-4",
                  pageContent.spotlight_image_url ? "lg:col-span-6" : "lg:col-span-12 text-center max-w-2xl mx-auto"
                )}
              >
                {pageContent.spotlight_headline && (
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1A3C34]">
                    {pageContent.spotlight_headline}
                  </h2>
                )}
                {pageContent.spotlight_description && (
                  <p className="text-sm sm:text-base leading-relaxed text-[#1A3C34]/80 whitespace-pre-line">
                    {pageContent.spotlight_description}
                  </p>
                )}
                {pageContent.spotlight_cta_label && (
                  <div className="pt-1">
                    {pageContent.spotlight_cta_href.startsWith("#") ? (
                      <Button
                        type="button"
                        onClick={scrollToOrderBox}
                        className="rounded-full bg-[#F67D56] hover:bg-[#e56b43] px-7 py-3 h-auto text-sm font-bold text-white shadow-sm cursor-pointer"
                      >
                        {pageContent.spotlight_cta_label}
                      </Button>
                    ) : (
                      <Link
                        href={pageContent.spotlight_cta_href || "/collections"}
                        className="inline-flex items-center justify-center rounded-full bg-[#F67D56] hover:bg-[#e56b43] px-7 py-3 text-sm font-bold text-white shadow-sm transition-colors"
                      >
                        {pageContent.spotlight_cta_label}
                      </Link>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* 8. Guarantees Strip (4 crisp icons centered: 2x2 mobile / 4-col desktop) */}
        <section className="store-shell py-8 sm:py-10">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
            {(pageContent.guarantees.length > 0
              ? pageContent.guarantees
              : TEFLOOK_DEFAULT_GUARANTEES
            ).map((g, idx) => {
              const IconMap: Record<ProductGuaranteeItem["icon"], React.ComponentType<{ className?: string }>> = {
                truck: Truck,
                shield: ShieldCheck,
                sparkles: Sparkles,
                rotate: RotateCcw,
                heart: Heart,
                check: CheckCircle2,
              };
              const IconComp = IconMap[g.icon] || CheckCircle2;
              return (
                <div
                  key={idx}
                  className="flex flex-col items-center text-center gap-2.5 rounded-2xl border border-[#4B9393]/15 bg-white p-4 sm:p-5 shadow-2xs"
                >
                  <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#4B9393]/12 text-[#4B9393]">
                    <IconComp className="h-5 w-5" />
                  </div>
                  <p className="text-xs sm:text-sm font-bold leading-snug text-[#1A3C34]">
                    {locale === "ar" && g.label === "100% sans écran • Outils pour les 3–14 ans"
                      ? `بدون شاشات • أدوات للأعمار ${TEFLOOK_TARGET_AGE.ar}`
                      : g.label}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 9. Customer Reviews Section (real data only) */}
        {renderReviews()}

        {/* 6. Product FAQ Section (White background, dynamic /api/faqs) */}
        <section className="bg-white border-t border-[#4B9393]/12 py-8 sm:py-12">
          <div className="store-shell">
            <FAQAccordion product={product} />
          </div>
        </section>

        {/* 7. Related Products Row */}
        {renderRelatedProducts()}
        </>}
      </main>

      {/* Sticky Mobile Bottom CTA (< md) when scrolled past the Buy Box */}
      {!layout && showStickyBar && isAvailable && (
        <div data-mobile-order-bar className="md:hidden fixed bottom-0 inset-x-0 z-30 flex justify-center border-none bg-transparent px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-none">
          <Button
            type="button"
            onClick={scrollToOrderBox}
            className="cta-sheen-btn mx-auto flex w-[96%] max-w-full min-h-[52px] sm:min-h-[56px] shrink-0 items-center justify-center rounded-2xl bg-[#F67D56] hover:bg-[#e56b43] px-6 text-center text-[15px] sm:text-[17px] font-semibold tracking-tight text-white shadow-md hover:shadow-lg hover:-translate-y-[1px] active:scale-[0.99] transition-all duration-200 cursor-pointer"
          >
            {locale === "ar" ? "اطلب الآن" : "Commander maintenant"}
          </Button>
        </div>
      )}

      {/* 5. Footer */}
      <Footer />

      {/* 6. Cart Slide-over Sheet */}
      <CartSheet
        open={isCartOpen}
        onOpenChange={setIsCartOpen}
        onOpenCODCheckout={() => {
          setDirectCodItem(undefined);
          setIsCODModalOpen(true);
        }}
      />

      {/* Cash on Delivery Modal */}
      <LazyCODCheckoutModal
        open={isCODModalOpen}
        onOpenChange={(open) => {
          setIsCODModalOpen(open);
          if (!open) setDirectCodItem(undefined);
        }}
        directItem={directCodItem}
      />

      {/* 7. Notification Toast */}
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

function CartSheet({
  open,
  onOpenChange,
  onOpenCODCheckout,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  onOpenCODCheckout?: () => void;
}) {
  const { locale, direction, t } = useTefLookLanguage();
  const { items, isLoading, error } = useCartStore();
  const updateQuantity = useCartStore((state) => state.updateQuantity);
  const removeItem = useCartStore((state) => state.removeItem);
  const syncCart = useCartStore((state) => state.syncCart);
  const itemCount = items.reduce((total, item) => total + item.quantity, 0);
  const total = items.reduce((sum, item) => sum + Number(item.price.amount) * item.quantity, 0);
  const currency = items[0]?.price.currencyCode || "MAD";

  React.useEffect(() => {
    if (open && items.length > 0) void syncCart();
  }, [open, items.length, syncCart]);

  function handleCheckout() {
    onOpenChange(false);
    if (onOpenCODCheckout) {
      onOpenCODCheckout();
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={direction === "rtl" ? "left" : "right"}
        dir={direction}
        className="flex w-[min(100vw,440px)] flex-col gap-0 border-s border-border p-0 sm:max-w-[440px]"
      >
        <SheetHeader className="border-b border-border px-6 py-5 pe-14 text-start">
          <div className="flex items-center gap-2">
            <ShoppingBag size={19} className="text-primary" />
            <SheetTitle className="font-display text-xl">{t("cart.title")}</SheetTitle>
          </div>
          <SheetDescription>
            {itemCount
              ? `${itemCount} ${itemCount === 1 ? t("cart.countItem") : t("cart.countItems")}${t("cart.countPrefix")}`
              : t("cart.emptyText")}
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-1 flex-col overflow-hidden px-6">
          {items.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center">
              <div className="grid size-14 place-items-center border border-border text-primary">
                <ShoppingBag size={23} />
              </div>
              <p className="mt-5 font-display text-lg font-semibold">{t("cart.empty")}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Une jolie trouvaille vous attend dans la boutique.
              </p>
              <Button onClick={() => onOpenChange(false)} className="mt-5 rounded-[3px] px-5">
                {t("cart.keepShopping")}
              </Button>
            </div>
          ) : (
            <>
              <div className="flex-1 divide-y divide-border overflow-y-auto">
                {items.map((item) => {
                  const image = item.product.images.edges[0]?.node;
                  return (
                    <article key={item.variantId} className="flex gap-3 py-4">
                      <div className="size-[76px] shrink-0 overflow-hidden bg-secondary rounded-lg">
                        {image && (
                          <img
                            src={image.url}
                            alt={image.altText || item.product.title}
                            className="size-full object-cover"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-[13px] font-semibold leading-5">
                          {item.product.title}
                        </p>
                        {item.variantTitle !== "Default Title" && (
                          <p className="mt-1 text-xs text-muted-foreground">{item.variantTitle}</p>
                        )}
                        <p className="mt-1.5 text-sm font-bold text-brand-orange-deep">
                          {Number(item.price.amount)} {item.price.currencyCode}
                        </p>
                        <div className="mt-2 flex items-center gap-3">
                          <div className="flex h-8 items-center border border-border rounded-md">
                            <button
                              type="button"
                              disabled={isLoading || item.quantity <= 1}
                              aria-label={`Diminuer ${item.product.title}`}
                              onClick={() => void updateQuantity(item.variantId, item.quantity - 1)}
                              className="grid size-8 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-40"
                            >
                              <Minus size={13} />
                            </button>
                            <span className="w-7 text-center text-xs font-semibold">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              disabled={isLoading}
                              aria-label={`Augmenter ${item.product.title}`}
                              onClick={() => void updateQuantity(item.variantId, item.quantity + 1)}
                              className="grid size-8 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-40"
                            >
                              <Plus size={13} />
                            </button>
                          </div>
                          <button
                            type="button"
                            disabled={isLoading}
                            aria-label={`Retirer ${item.product.title}`}
                            onClick={() => void removeItem(item.variantId)}
                            className="grid size-8 place-items-center text-muted-foreground hover:text-destructive disabled:opacity-40"
                          >
                            <Minus size={15} />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
                <div className="pt-2 pb-3">
                  <CartDrawerUpsell isAr={locale === "ar"} />
                </div>
              </div>
              <div className="space-y-4 border-t border-border py-5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">{t("cart.subtotal")}</span>
                  <span className="font-display text-xl font-semibold">
                    {total} {currency}
                  </span>
                </div>
                <p className="text-xs leading-5 text-muted-foreground">{t("cart.shippingFee")}</p>
                {error && (
                  <p role="alert" className="text-sm text-destructive">
                    {error}
                  </p>
                )}
                <Button
                  onClick={handleCheckout}
                  disabled={items.length === 0}
                  className="h-12 w-full justify-between rounded-[4px] bg-brand-orange px-5 text-white hover:bg-brand-orange/90 font-bold shadow-md cursor-pointer"
                >
                  <span>Commander • Paiement à la livraison</span>
                  <ShoppingBag size={18} />
                </Button>
                <p className="text-center text-[11px] text-muted-foreground font-medium">
                  💵 Règlement en espèces à la livraison partout au Maroc
                </p>
              </div>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
