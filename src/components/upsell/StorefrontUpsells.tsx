"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Check, LoaderCircle, Plus, Sparkles, Tag, Zap } from "lucide-react";
import { useCartStore } from "@/lib/shopify-cart";
import { trackEcommerceEvent } from "@/lib/tracking-pixels";
import {
  buildUpsellCartLineItem,
  computeUpsellPricing,
  doesUpsellMatchContext,
  type StorefrontUpsellOffer,
} from "@/lib/upsells";
import { cn } from "@/lib/utils";

interface UpsellCacheState {
  offers: StorefrontUpsellOffer[];
  fetchedAt: number;
  inFlight: Promise<StorefrontUpsellOffer[]> | null;
}

const upsellCache: UpsellCacheState = {
  offers: [],
  fetchedAt: 0,
  inFlight: null,
};

async function fetchActiveUpsellOffers(): Promise<StorefrontUpsellOffer[]> {
  const now = Date.now();
  if (upsellCache.offers.length > 0 && now - upsellCache.fetchedAt < 20_000) {
    return upsellCache.offers;
  }
  if (upsellCache.inFlight) {
    return upsellCache.inFlight;
  }

  upsellCache.inFlight = (async () => {
    try {
      const res = await fetch("/api/upsells");
      if (!res.ok) return upsellCache.offers;
      const data = await res.json();
      const offers = Array.isArray(data?.offers)
        ? (data.offers as StorefrontUpsellOffer[])
        : [];
      upsellCache.offers = offers;
      upsellCache.fetchedAt = Date.now();
      return offers;
    } catch {
      return upsellCache.offers;
    } finally {
      upsellCache.inFlight = null;
    }
  })();

  return upsellCache.inFlight;
}

function useActiveUpsells() {
  const [offers, setOffers] = useState<StorefrontUpsellOffer[]>(() => upsellCache.offers);

  useEffect(() => {
    let active = true;
    void fetchActiveUpsellOffers().then((list) => {
      if (active) setOffers(list);
    });
    return () => {
      active = false;
    };
  }, []);

  return offers;
}

async function trackUpsellAdd(offerId: string, revenueMad: number) {
  try {
    await fetch("/api/upsells/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ offerId, revenueMad }),
    });
  } catch {
    // Analytics/conversion increment must never block cart UX
  }
}

/* ──────────────────────────────────────────────────────────────────────────
 * 1. Product Page Upsell Cards (shown near "Ajouter au panier")
 * ────────────────────────────────────────────────────────────────────────── */
export interface ProductPageUpsellCardsProps {
  productId: string;
  currentProductPriceMad?: number;
  isAr?: boolean;
}

export function ProductPageUpsellCards({
  productId,
  currentProductPriceMad = 0,
  isAr = false,
}: ProductPageUpsellCardsProps) {
  const offers = useActiveUpsells();
  const cartItems = useCartStore((s) => s.items);
  const addItem = useCartStore((s) => s.addItem);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [addedIds, setAddedIds] = useState<Record<string, boolean>>({});

  const cartSubtotalMad = useMemo(
    () =>
      cartItems.reduce(
        (sum, item) => sum + (Number(item.price.amount) || 0) * item.quantity,
        0
      ),
    [cartItems]
  );

  const matchingOffers = useMemo(() => {
    const cartProductIds = cartItems.map((i) => i.product.id);
    const contextIds = Array.from(new Set([productId, ...cartProductIds]));
    return offers
      .filter(
        (o) =>
          o.offer_type === "product_bundle" &&
          doesUpsellMatchContext(o, {
            productIdsInContext: contextIds,
            cartSubtotalMad: Math.max(
              cartSubtotalMad,
              Number(currentProductPriceMad) || 0
            ),
          })
      )
      .slice(0, 2);
  }, [offers, productId, cartItems, cartSubtotalMad, currentProductPriceMad]);

  if (matchingOffers.length === 0) return null;

  const handleAddOffer = async (offer: StorefrontUpsellOffer) => {
    const lineItem = buildUpsellCartLineItem(offer, 1);
    if (!lineItem) return;
    setAddingId(offer.id);
    try {
      await addItem(lineItem);
      const pricing = computeUpsellPricing(
        offer.offered_product?.priceMad || 0,
        offer.discount_type,
        offer.discount_value
      );
      void trackUpsellAdd(offer.id, pricing.finalPriceMad);
      setAddedIds((prev) => ({ ...prev, [offer.id]: true }));
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div
      className="rounded-2xl border border-[#2A7B7B]/20 bg-gradient-to-br from-[#F3FAF9] via-white to-[#FFF7F3] p-4 shadow-sm space-y-3"
      dir={isAr ? "rtl" : "ltr"}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#2A7B7B]">
          <Sparkles className="size-3.5 text-[#F67D56]" />
          <span>
            {isAr
              ? "أكمل مجموعتك بسعر حصري"
              : "Complétez votre coffret • Offre spéciale"}
          </span>
        </div>
      </div>

      <div className="space-y-2.5">
        {matchingOffers.map((offer) => {
          const prod = offer.offered_product;
          if (!prod) return null;
          const pricing = computeUpsellPricing(
            prod.priceMad,
            offer.discount_type,
            offer.discount_value
          );
          const displayOfferTitle =
            isAr && offer.title_ar ? offer.title_ar : offer.title;
          const displayOfferSubtitle =
            isAr && offer.subtitle_ar ? offer.subtitle_ar : offer.subtitle;
          const displayProductTitle =
            isAr && prod.title_ar ? prod.title_ar : prod.title;
          const isAdding = addingId === offer.id;
          const isAdded = Boolean(addedIds[offer.id]);

          return (
            <div
              key={offer.id}
              className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-white p-2.5 shadow-2xs transition hover:border-[#2A7B7B]/40"
            >
              {prod.imageUrl ? (
                <img
                  src={prod.imageUrl}
                  alt={displayProductTitle}
                  className="size-14 shrink-0 rounded-lg border border-slate-100 object-cover"
                />
              ) : (
                <div className="flex size-14 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-semibold text-slate-400">
                  Kit
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-xs font-bold text-[#1A1A2E]">
                    {displayOfferTitle || displayProductTitle}
                  </span>
                  {offer.badge_text && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-[#F67D56]/15 px-2 py-0.5 text-[10px] font-bold text-[#C8532F]">
                      <Tag className="size-2.5" />
                      {offer.badge_text}
                    </span>
                  )}
                  {pricing.discountLabel && (
                    <span className="inline-flex items-center rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
                      {pricing.discountLabel}
                    </span>
                  )}
                </div>

                <p className="mt-0.5 truncate text-[11px] font-medium text-slate-600">
                  {displayProductTitle}
                  {displayOfferSubtitle ? ` — ${displayOfferSubtitle}` : ""}
                </p>

                <div className="mt-1 flex items-center gap-2">
                  <span className="text-sm font-extrabold text-[#E76F4C]">
                    {pricing.finalPriceMad} MAD
                  </span>
                  {pricing.savingsMad > 0 && (
                    <span className="text-[11px] font-medium text-slate-400 line-through">
                      {pricing.originalPriceMad} MAD
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={isAdding || isAdded}
                onClick={() => void handleAddOffer(offer)}
                className={cn(
                  "shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer",
                  isAdded
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : "bg-[#2A7B7B] text-white hover:bg-[#226666] shadow-xs disabled:opacity-60"
                )}
              >
                {isAdding ? (
                  <LoaderCircle className="size-3.5 animate-spin" />
                ) : isAdded ? (
                  <>
                    <Check className="size-3.5" />
                    <span>{isAr ? "تمت الإضافة" : "Ajouté"}</span>
                  </>
                ) : (
                  <>
                    <Plus className="size-3.5" />
                    <span>{isAr ? "أضف" : "Ajouter"}</span>
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────────────────
 * 2. Cart Drawer Cross-Sell Widget
 * ────────────────────────────────────────────────────────────────────────── */
export interface CartDrawerUpsellProps {
  isAr?: boolean;
}

export function CartDrawerUpsell({ isAr = false }: CartDrawerUpsellProps) {
  const offers = useActiveUpsells();
  const cartItems = useCartStore((s) => s.items);
  const addItem = useCartStore((s) => s.addItem);
  const [addingId, setAddingId] = useState<string | null>(null);

  const cartSubtotalMad = useMemo(
    () =>
      cartItems.reduce(
        (sum, item) => sum + (Number(item.price.amount) || 0) * item.quantity,
        0
      ),
    [cartItems]
  );

  const matchingOffers = useMemo(() => {
    const productIdsInContext = cartItems.map((i) => i.product.id);
    return offers
      .filter(
        (o) =>
          o.offer_type === "cart_cross_sell" &&
          doesUpsellMatchContext(o, {
            productIdsInContext,
            cartSubtotalMad,
          })
      )
      .slice(0, 2);
  }, [offers, cartItems, cartSubtotalMad]);

  if (cartItems.length === 0 || matchingOffers.length === 0) return null;

  const handleAddCrossSell = async (offer: StorefrontUpsellOffer) => {
    const lineItem = buildUpsellCartLineItem(offer, 1);
    if (!lineItem) return;
    setAddingId(offer.id);
    try {
      await addItem(lineItem);
      const pricing = computeUpsellPricing(
        offer.offered_product?.priceMad || 0,
        offer.discount_type,
        offer.discount_value
      );
      void trackUpsellAdd(offer.id, pricing.finalPriceMad);
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div
      className="my-2 rounded-xl border border-[#2A7B7B]/20 bg-[#F4FAFA] p-3 space-y-2.5"
      dir={isAr ? "rtl" : "ltr"}
    >
      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#2A7B7B]">
        <Sparkles className="size-3.5 text-[#F67D56]" />
        <span>
          {isAr ? "عروض مكملة لسلتك" : "Souvent ajoutés ensemble"}
        </span>
      </div>

      <div className="space-y-2">
        {matchingOffers.map((offer) => {
          const prod = offer.offered_product;
          if (!prod) return null;
          const pricing = computeUpsellPricing(
            prod.priceMad,
            offer.discount_type,
            offer.discount_value
          );
          const title = isAr && prod.title_ar ? prod.title_ar : prod.title;
          const subtitle =
            isAr && offer.subtitle_ar ? offer.subtitle_ar : offer.subtitle;
          const isAdding = addingId === offer.id;

          return (
            <div
              key={offer.id}
              className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white p-2"
            >
              {prod.imageUrl ? (
                <img
                  src={prod.imageUrl}
                  alt={title}
                  className="size-12 shrink-0 rounded-md object-cover bg-slate-100"
                />
              ) : (
                <div className="size-12 shrink-0 rounded-md bg-slate-100" />
              )}

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-xs font-bold text-slate-800">
                    {title}
                  </p>
                  {pricing.discountLabel && (
                    <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                      {pricing.discountLabel}
                    </span>
                  )}
                </div>
                {subtitle && (
                  <p className="truncate text-[10px] text-slate-500">
                    {subtitle}
                  </p>
                )}
                <div className="mt-0.5 flex items-center gap-1.5">
                  <span className="text-xs font-extrabold text-[#E76F4C]">
                    {pricing.finalPriceMad} MAD
                  </span>
                  {pricing.savingsMad > 0 && (
                    <span className="text-[10px] text-slate-400 line-through">
                      {pricing.originalPriceMad} MAD
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={isAdding}
                onClick={() => void handleAddCrossSell(offer)}
                className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-[#2A7B7B] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#226666] transition cursor-pointer disabled:opacity-50"
              >
                {isAdding ? (
                  <LoaderCircle className="size-3 animate-spin" />
                ) : (
                  <Plus className="size-3" />
                )}
                <span>{isAr ? "أضف" : "Ajouter"}</span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ──────────────────────────────────────────────────────────────────────────
 * 3. Post-Checkout COD One-Click Upsell Card
 * ────────────────────────────────────────────────────────────────────────── */
export interface PostPurchaseCodUpsellCardProps {
  orderId: string;
  orderedProductIds: string[];
  orderSubtotalMad: number;
  isAr?: boolean;
  onOrderUpdated?: (
    newTotalWithShipping: number,
    addedTitle: string,
    addedPriceMad: number
  ) => void;
}

export function PostPurchaseCodUpsellCard({
  orderId,
  orderedProductIds,
  orderSubtotalMad,
  isAr = false,
  onOrderUpdated,
}: PostPurchaseCodUpsellCardProps) {
  const offers = useActiveUpsells();
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [acceptedMap, setAcceptedMap] = useState<Record<string, boolean>>({});
  const [addedProductIds, setAddedProductIds] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState("");

  const matchingOffers = useMemo(() => {
    const contextIds = Array.from(
      new Set([...orderedProductIds, ...addedProductIds])
    );
    return offers
      .filter(
        (o) =>
          o.offer_type === "post_purchase_cod" &&
          !acceptedMap[o.id] &&
          doesUpsellMatchContext(o, {
            productIdsInContext: contextIds,
            cartSubtotalMad: orderSubtotalMad,
          })
      )
      .slice(0, 1);
  }, [offers, orderedProductIds, addedProductIds, acceptedMap, orderSubtotalMad]);

  const acceptedCount = Object.keys(acceptedMap).length;

  if (matchingOffers.length === 0 && acceptedCount === 0) {
    return null;
  }

  const handleOneClickAdd = async (offer: StorefrontUpsellOffer) => {
    if (submittingId) return;
    setSubmittingId(offer.id);
    setErrorMsg("");

    try {
      const res = await fetch("/api/orders/upsell", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId,
          offerId: offer.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Impossible d'ajouter l'article");
      }

      setAcceptedMap((prev) => ({ ...prev, [offer.id]: true }));
      if (offer.offered_product_id) {
        setAddedProductIds((prev) => [...prev, offer.offered_product_id]);
      }

      const addedTitle =
        (isAr && offer.offered_product?.title_ar
          ? offer.offered_product.title_ar
          : offer.offered_product?.title) || offer.title;

      onOrderUpdated?.(
        Number(data.newTotalWithShipping) || 0,
        addedTitle,
        Number(data.addedPriceMad) || 0
      );

      trackEcommerceEvent("AddToCart", {
        contentId: offer.offered_product_id,
        contentIds: [offer.offered_product_id],
        contentName: addedTitle,
        value: Number(data.addedPriceMad) || 0,
        currency: "MAD",
        numItems: 1,
        items: [
          {
            id: offer.offered_product_id,
            name: addedTitle,
            price: Number(data.addedPriceMad) || 0,
            quantity: 1,
          },
        ],
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Erreur lors de l'ajout à la commande."
      );
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div
      className="rounded-2xl border-2 border-amber-300/80 bg-gradient-to-br from-amber-50 via-white to-[#FFF5F0] p-4 shadow-sm space-y-3 text-left"
      dir={isAr ? "rtl" : "ltr"}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-800">
          <Zap className="size-3.5 text-amber-600" />
          <span>
            {isAr
              ? "عرض خاص لطلبكم الحالي (بنقرة واحدة)"
              : "Offre Exclusive Post-Commande (1 Clic)"}
          </span>
        </div>
      </div>

      {acceptedCount > 0 && matchingOffers.length === 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
          <Check className="size-4 shrink-0 text-emerald-600" />
          <span>
            {isAr
              ? "تمت إضافة العرض الحصري إلى طلبكم بنجاح بدون رسوم توصيل إضافية!"
              : "Article ajouté à votre commande en cours sans frais de livraison supplémentaires !"}
          </span>
        </div>
      )}

      {matchingOffers.map((offer) => {
        const prod = offer.offered_product;
        if (!prod) return null;
        const pricing = computeUpsellPricing(
          prod.priceMad,
          offer.discount_type,
          offer.discount_value
        );
        const prodTitle = isAr && prod.title_ar ? prod.title_ar : prod.title;
        const offerTitle = isAr && offer.title_ar ? offer.title_ar : offer.title;
        const offerSub =
          isAr && offer.subtitle_ar ? offer.subtitle_ar : offer.subtitle;
        const isSaving = submittingId === offer.id;

        return (
          <div key={offer.id} className="space-y-3">
            <div className="flex items-start gap-3">
              {prod.imageUrl ? (
                <img
                  src={prod.imageUrl}
                  alt={prodTitle}
                  className="size-16 shrink-0 rounded-xl border border-amber-200/60 object-cover bg-white"
                />
              ) : (
                <div className="size-16 shrink-0 rounded-xl bg-amber-100/50" />
              )}

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h4 className="text-sm font-bold text-slate-900">
                    {offerTitle || prodTitle}
                  </h4>
                  {offer.badge_text && (
                    <span className="rounded-full bg-[#F67D56] px-2 py-0.5 text-[10px] font-bold text-white">
                      {offer.badge_text}
                    </span>
                  )}
                </div>

                <p className="mt-0.5 text-xs font-medium text-slate-600">
                  {prodTitle}
                  {offerSub ? ` — ${offerSub}` : ""}
                </p>

                <div className="mt-1.5 flex items-center gap-2">
                  <span className="text-base font-extrabold text-[#C8532F]">
                    +{pricing.finalPriceMad} MAD
                  </span>
                  {pricing.savingsMad > 0 && (
                    <span className="text-xs text-slate-400 line-through">
                      {pricing.originalPriceMad} MAD
                    </span>
                  )}
                  {pricing.discountLabel && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700">
                      {pricing.discountLabel}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {errorMsg && (
              <p className="text-xs font-medium text-red-600">{errorMsg}</p>
            )}

            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleOneClickAdd(offer)}
              className="w-full h-11 rounded-xl bg-[#2A7B7B] hover:bg-[#226666] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm transition cursor-pointer disabled:opacity-60"
            >
              {isSaving ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Plus className="size-4" />
              )}
              <span>
                {isAr
                  ? `أضف إلى طلبي الحالي الآن (+${pricing.finalPriceMad} درهم بدون مصاريف إضافية)`
                  : `Ajouter à ma commande (+${pricing.finalPriceMad} MAD • 0 MAD de livraison en plus)`}
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
