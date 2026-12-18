"use client";

import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  LoaderCircle,
  Package,
  ShoppingBag,
  Tag,
  Truck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { trackEcommerceEvent } from "@/lib/tracking-pixels";
import {
  CheckoutFieldAddonIcon,
  SPLIT_INPUT_GROUP_CLASS,
  getAddonBoxClass,
} from "@/components/cart/CheckoutFieldAddonIcon";
import {
  DEFAULT_CHECKOUT_FIELDS,
  MOROCCAN_CITIES_OPTIONS,
  fetchCheckoutFields,
  storefrontCheckoutFields,
  type CheckoutFieldConfig,
} from "@/lib/checkout-fields";
import { ShippingCityCombobox } from "@/components/cart/ShippingCityCombobox";
import type { CODOrderItem } from "@/lib/cod-service";
import { useCartStore } from "@/lib/shopify-cart";
import {
  DEFAULT_SHIPPING_SETTINGS,
  calculateShippingFee,
  fetchSiteSettings,
  type ShippingSettings,
} from "@/lib/site-settings";
import { useTefLookLanguage } from "@/lib/teflook-language";
import { cn } from "@/lib/utils";

interface CODCheckoutModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  directItem?: CODOrderItem;
  shippingFee?: number;
}

function buildInitialFieldValues(
  fields: CheckoutFieldConfig[],
  existing: Record<string, string | boolean> = {}
): Record<string, string | boolean> {
  const next: Record<string, string | boolean> = { ...existing };

  for (const field of fields) {
    if (next[field.field_key] !== undefined) continue;

    if (field.field_type === "checkbox") {
      next[field.field_key] = false;
    } else {
      next[field.field_key] = "";
    }
  }

  return next;
}

function sortFields(fields: CheckoutFieldConfig[]): CheckoutFieldConfig[] {
  return [...fields].sort((a, b) => a.display_order - b.display_order);
}

export function CODCheckoutModal({
  open,
  onOpenChange,
  directItem,
  shippingFee,
}: CODCheckoutModalProps) {
  const { items } = useCartStore();
  const { locale, direction, isMounted } = useTefLookLanguage();
  const currentLocale = isMounted ? locale : "fr";
  const currentDirection = isMounted ? direction : "ltr";
  const isAr = currentLocale === "ar";

  const checkoutId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const checkoutAttempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const checkoutItems: Array<CODOrderItem & { variantId: string }> = directItem
    ? [{ ...directItem, variantId: directItem.variantId ?? "var-" + directItem.productId }]
    : items.map((i) => ({
        productId: i.product.id,
        variantId: i.variantId,
        title: i.product.title,
        variantTitle: i.variantTitle,
        price: Number(i.price.amount),
        quantity: i.quantity,
        imageUrl: i.product.images.edges[0]?.node?.url,
      }));

  const orderLines = checkoutItems.map(({ productId, variantId, quantity, price }) => ({ productId, variantId, quantity, price }));
  const subtotalMad = checkoutItems.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );

  const [shippingSettings, setShippingSettings] = useState<ShippingSettings>(
    DEFAULT_SHIPPING_SETTINGS
  );

  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountMad: number;
  } | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState("");

  const [fieldsConfig, setFieldsConfig] = useState<CheckoutFieldConfig[]>(
    DEFAULT_CHECKOUT_FIELDS
  );
  const [fieldValues, setFieldValues] = useState<Record<string, string | boolean>>(
    () => buildInitialFieldValues(DEFAULT_CHECKOUT_FIELDS)
  );
  const [isLoadingFields, setIsLoadingFields] = useState(false);
  const [isOtherCitySelected, setIsOtherCitySelected] = useState(false);

  const discountMad = appliedCoupon
    ? Math.min(subtotalMad, appliedCoupon.discountMad)
    : 0;
  const subtotalAfterDiscount = Math.max(0, subtotalMad - discountMad);
  const selectedCity = String(fieldValues.city ?? "");
  const dynamicShipping = calculateShippingFee(
    subtotalAfterDiscount,
    shippingSettings,
    isOtherCitySelected ? undefined : selectedCity
  );

  const effectiveShippingFee =
    checkoutItems.length === 0
      ? 0
      : typeof shippingFee === "number" && Number.isFinite(shippingFee)
        ? Math.max(0, shippingFee)
        : dynamicShipping.fee;

  const totalWithShipping = subtotalAfterDiscount + effectiveShippingFee;

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const hasTrackedCheckoutOpenRef = useRef(false);
  const checkoutMetaRef = useRef({ count: 0, subtotal: 0 });
  checkoutMetaRef.current = {
    count: checkoutItems.reduce((acc, i) => acc + i.quantity, 0),
    subtotal: subtotalMad,
  };

  const loadFields = useCallback(async () => {
    setIsLoadingFields(true);
    try {
      const { fields } = await fetchCheckoutFields();
      const sorted = sortFields(fields);
      setFieldsConfig(sorted);
      setFieldValues((prev) => buildInitialFieldValues(sorted, prev));
    } finally {
      setIsLoadingFields(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const refreshSettings = () => {
      fetchSiteSettings().then((s) => {
        if (s?.shipping_settings) {
          setShippingSettings(s.shipping_settings);
        }
      });
    };
    refreshSettings();
    window.addEventListener("teflook:settings-updated", refreshSettings);
    return () => window.removeEventListener("teflook:settings-updated", refreshSettings);
  }, [open]);

  useEffect(() => {
    if (open) {
      loadFields();
    }
  }, [open, loadFields]);

  useEffect(() => {
    if (open) {
      if (
        !hasTrackedCheckoutOpenRef.current &&
        checkoutMetaRef.current.count > 0
      ) {
        hasTrackedCheckoutOpenRef.current = true;
        trackAnalyticsEvent({
          eventType: "checkout_open",
          metadata: {
            items_count: checkoutMetaRef.current.count,
            subtotal_mad: checkoutMetaRef.current.subtotal,
          },
        });
        trackEcommerceEvent("InitiateCheckout", {
          value: subtotalAfterDiscount,
          currency: "MAD",
          numItems: checkoutItems.reduce((acc, i) => acc + (i.quantity || 1), 0),
          items: checkoutItems.map((i) => ({
            id: i.productId,
            name: i.title,
            price: i.price,
            quantity: i.quantity || 1,
          })),
        });
      }
    } else {
      hasTrackedCheckoutOpenRef.current = false;
    }
  }, [open]);

  useEffect(() => {
    const handleCustomUpdate = (e: Event) => {
      const detail = (e as CustomEvent<CheckoutFieldConfig[]>).detail;
      if (Array.isArray(detail) && detail.length > 0) {
        const sorted = sortFields(detail);
        setFieldsConfig(sorted);
        setFieldValues((prev) => buildInitialFieldValues(sorted, prev));
      } else {
        loadFields();
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === "teflook_checkout_fields_v1") {
        loadFields();
      }
    };

    window.addEventListener("teflook:checkout-fields-updated", handleCustomUpdate);
    window.addEventListener("storage", handleStorage);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel("teflook_sync");
      channel.onmessage = (event) => {
        if (
          event.data?.type === "checkout-fields-updated" &&
          Array.isArray(event.data.fields)
        ) {
          const sorted = sortFields(event.data.fields);
          setFieldsConfig(sorted);
          setFieldValues((prev) => buildInitialFieldValues(sorted, prev));
        }
      };
    }

    return () => {
      window.removeEventListener(
        "teflook:checkout-fields-updated",
        handleCustomUpdate
      );
      window.removeEventListener("storage", handleStorage);
      if (channel) channel.close();
    };
  }, [loadFields]);

  const activeFields = useMemo(
    () => sortFields(storefrontCheckoutFields(fieldsConfig)),
    [fieldsConfig]
  );

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;

    const previouslyFocused = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (previouslyFocused === document.body || !previouslyFocused?.isConnected) {
        document.getElementById("storefront-cart-toggle")?.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    if (open && errorMsg) errorRef.current?.focus();
  }, [open, errorMsg]);

  function setValue(key: string, value: string | boolean) {
    setFieldValues((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    for (const field of activeFields) {
      const label = isAr
        ? field.label_ar || field.label_fr
        : field.label_fr || field.label_ar;
      const val = fieldValues[field.field_key];

      if (field.is_required) {
        if (field.field_type === "checkbox") {
          if (!val) {
            setErrorMsg(
              isAr
                ? `يرجى تأكيد « ${label} ».`
                : `Veuillez confirmer le champ « ${label} ».`
            );
            return;
          }
        } else if (!String(val ?? "").trim()) {
          setErrorMsg(
            isAr
              ? `يرجى ملء حقل « ${label} ».`
              : `Veuillez renseigner le champ « ${label} ».`
          );
          return;
        }
      }

      if (field.field_key === "phone" || field.field_type === "tel") {
        const cleanedPhone = String(val ?? "").replace(/[\s.\-()]+/g, "").trim();
        if (
          (field.is_required || cleanedPhone.length > 0) &&
          cleanedPhone.length < 8
        ) {
          setErrorMsg(
            isAr
              ? "يرجى إدخال رقم هاتف مغربي صحيح."
              : "Veuillez renseigner un numéro de téléphone valide."
          );
          return;
        }
      }

      if (field.field_type === "email") {
        const emailVal = String(val ?? "").trim();
        if (emailVal && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
          setErrorMsg(
            isAr
              ? `يرجى إدخال بريد إلكتروني صحيح في حقل « ${label} ».`
              : `Veuillez saisir une adresse e-mail valide pour « ${label} ».`
          );
          return;
        }
      }

      if (field.field_type === "url") {
        const urlVal = String(val ?? "").trim();
        if (urlVal) {
          try {
            const parsedUrl = new URL(urlVal);
            if (!["http:", "https:"].includes(parsedUrl.protocol)) {
              throw new Error("invalid protocol");
            }
          } catch {
            setErrorMsg(
              isAr
                ? `يرجى إدخال رابط صحيح (https://...) في حقل « ${label} ».`
                : `Veuillez saisir une URL valide (ex: https://...) pour « ${label} ».`
            );
            return;
          }
        }
      }
    }

    setErrorMsg("");
    setIsSubmitting(true);

    try {
      const customFields = Object.fromEntries(activeFields.map((field) => {
        const value = fieldValues[field.field_key];
        return [field.field_key, field.field_type === "checkbox" ? Boolean(value) : String(value ?? "").trim()];
      }));
      const customerCity = String(customFields.city ?? "");
      const payload = JSON.stringify({
        checkoutLocale: currentLocale, customFields, items: orderLines,
        shippingFee: effectiveShippingFee, totalMad: totalWithShipping,
        couponCode: appliedCoupon?.code, discountMad,
      });
      // A refreshed quote must still resolve to the original attempt after a lost response.
      const intent = JSON.stringify({
        items: orderLines.map(({ productId, variantId, quantity }) => ({ productId, variantId, quantity })),
        customFields: Object.entries(customFields).sort(),
        couponCode: appliedCoupon?.code ?? "",
      });
      const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(intent))),
        (byte) => byte.toString(16).padStart(2, "0")).join("");
      const attemptStorageKey = `teflook:checkout:${fingerprint}`;
      let storedKey: string | null = null;
      try { storedKey = sessionStorage.getItem(attemptStorageKey); } catch {}
      if (checkoutAttempt.current?.fingerprint !== fingerprint) {
        checkoutAttempt.current = { fingerprint, key: storedKey ?? crypto.randomUUID() };
      }
      const key = checkoutAttempt.current.key;
      try { sessionStorage.setItem(attemptStorageKey, key); } catch {}
      const apiRes = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": key, "X-Teflook-Locale": currentLocale },
        body: payload,
      });
      const apiJson = await apiRes.json().catch(() => null);
      if (!apiRes.ok || !apiJson?.savedToSupabase) {
        if (typeof apiJson?.error === "string") {
          setErrorMsg(apiJson.error);
          return;
        }
        throw new Error("Order could not be saved.");
      }

      const liveOrder = apiJson.order;
      const orderId = liveOrder.id;
      try {
        window.dispatchEvent(
          new CustomEvent("teflook:cod-order-created", { detail: liveOrder })
        );
        if (typeof BroadcastChannel !== "undefined") {
          const bc = new BroadcastChannel("teflook_sync");
          bc.postMessage({ type: "cod-order-created", order: liveOrder });
          bc.close();
        }
      } catch {}

      const orderEmailEntry = Object.entries(customFields).find(
        ([key, val]) =>
          typeof val === "string" &&
          val.includes("@") &&
          key.toLowerCase().includes("mail")
      );

      trackAnalyticsEvent({
        eventType: "order_completed",
        metadata: {
          order_id: orderId,
          total_mad: totalWithShipping,
          customer_city: customerCity,
          ...(typeof orderEmailEntry?.[1] === "string"
            ? { email: orderEmailEntry[1].trim().toLowerCase() }
            : {}),
        },
      });

      trackEcommerceEvent("Purchase", {
        orderId,
        eventId: orderId,
        value: totalWithShipping,
        currency: "MAD",
        numItems: checkoutItems.reduce((acc, i) => acc + (i.quantity || 1), 0),
        items: checkoutItems.map((i) => ({
          id: i.productId,
          name: i.title,
          price: i.price,
          quantity: i.quantity || 1,
        })),
      });

      if (!directItem) {
        useCartStore.setState({ items: [] });
      }

      try { sessionStorage.removeItem(attemptStorageKey); } catch {}
      window.location.assign("/merci");
    } catch (err) {
      console.error("COD order submission failed:", err);
      setErrorMsg(
        isAr
          ? "تعذر إرسال طلبكم إلى الخادم السحابي. يرجى التحقق من اتصالكم وإعادة المحاولة."
          : "Impossible d'enregistrer votre commande sur le serveur. Veuillez réessayer dans un instant."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleApplyCoupon() {
    const trimmed = couponInput.trim().toUpperCase();
    if (!trimmed || couponLoading) return;
    setCouponLoading(true);
    setCouponError("");
    try {
      const res = await fetch("/api/coupons/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Teflook-Locale": currentLocale },
        body: JSON.stringify({ code: trimmed, items: orderLines }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.valid) {
        setCouponError(
          json?.error ||
            (isAr ? "كود الخصم غير صالح." : "Code promo invalide.")
        );
        setAppliedCoupon(null);
        return;
      }
      setAppliedCoupon({
        code: String(json.coupon.code),
        discountMad: Number(json.discountMad || 0),
      });
    } catch {
      setCouponError(
        isAr ? "تعذر التحقق من الكود." : "Impossible de vérifier le code promo."
      );
    } finally {
      setCouponLoading(false);
    }
  }

  function handleClose() {
    setErrorMsg("");
    setCouponInput("");
    setAppliedCoupon(null);
    setCouponError("");
    setIsOtherCitySelected(false);
    setFieldValues(buildInitialFieldValues(fieldsConfig));
    onOpenChange(false);
  }

  const addonBoxClass = getAddonBoxClass(isAr);

  if (!open) return <dialog ref={dialogRef} />;

  return (
    <dialog
      ref={dialogRef}
      dir={currentDirection}
      lang={currentLocale}
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${checkoutId}-title`}
      onCancel={(event) => {
        event.preventDefault();
        handleClose();
      }}
      className="fixed inset-0 z-50 m-0 h-dvh max-h-none w-full max-w-none items-center justify-center overflow-y-auto bg-transparent p-3 text-inherit backdrop:bg-transparent open:flex sm:p-4"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[#1A3C34]/55 backdrop-blur-xs transition-opacity"
        onClick={handleClose}
        aria-hidden="true"
      />

      {/* Modal Dialog */}
      <div className="relative z-10 w-full max-w-lg overflow-hidden rounded-2xl bg-white border border-[#4B9393]/20 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#4B9393]/15 px-5 py-4 bg-[#F3EFE6]/70">
          <div className="flex items-center gap-3 min-w-0">
            <div className="grid size-10 place-items-center rounded-xl bg-[#4B9393] text-white shrink-0 shadow-xs">
              <ShoppingBag size={18} />
            </div>
            <div className="min-w-0">
              <h2 id={`${checkoutId}-title`} className="font-display text-base sm:text-lg font-bold text-[#1A3C34] leading-snug">
                {isAr
                  ? "يرجى ملء الاستمارة للطلب"
                  : "Veuillez remplir le formulaire pour commander"}
              </h2>
              <p className="text-[11px] font-medium text-[#4B9393]">
                {isAr
                  ? "الدفع نقداً عند الاستلام • لجميع مدن المغرب"
                  : "Paiement en espèces à la livraison • Partout au Maroc"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={isAr ? "إغلاق" : "Fermer"}
            className="grid size-8 shrink-0 place-items-center rounded-full text-[#1A3C34]/60 hover:bg-white hover:text-[#1A3C34] transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Body */}
        <form
          onSubmit={handleSubmit}
          className="p-5 sm:p-6 space-y-4 max-h-[80vh] overflow-y-auto"
        >
          <div ref={errorRef} tabIndex={-1} className={errorMsg ? undefined : "sr-only"} aria-live="polite" aria-atomic="true">
            {errorMsg && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 font-medium flex items-center gap-2">
                <X size={15} className="shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          {/* 1. Compact Horizontal Product Summary Row(s) with Floating Quantity Badge */}
          {checkoutItems.length > 0 && (
            <div className="rounded-xl border border-[#4B9393]/20 bg-[#F3EFE6]/45 px-3.5 py-2.5 divide-y divide-[#4B9393]/15 max-h-40 overflow-y-auto">
              {checkoutItems.map((item, idx) => (
                <div
                  key={`${item.productId}-${idx}`}
                  className="flex items-center justify-between gap-3 py-2 first:pt-1 last:pb-0.5"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="relative shrink-0 mt-1 me-1">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          className="w-14 h-14 rounded-xl object-cover border border-[#4B9393]/15 bg-white"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-xl border border-[#4B9393]/15 bg-[#F3EFE6] flex items-center justify-center text-[#4B9393]">
                          <Package size={22} />
                        </div>
                      )}
                      <span className="absolute -top-2 -right-2 bg-[#1A3C34] text-white text-xs font-bold w-5 h-5 rounded-full flex items-center justify-center shadow-xs tabular-nums">
                        {item.quantity}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1A3C34] line-clamp-2 leading-snug">
                        {item.title}
                      </p>
                      {item.variantTitle && item.variantTitle !== "Default Title" && (
                        <p className="text-[11px] text-[#1A3C34]/65 truncate mt-0.5">
                          {item.variantTitle}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="text-sm font-extrabold text-[#1A3C34] whitespace-nowrap tabular-nums block">
                      {item.price * item.quantity} {isAr ? "درهم" : "MAD"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* 2. Dedicated Shipping Option Card & Free Shipping Progress */}
          <div className="space-y-2.5">
            {shippingSettings.is_shipping_enabled &&
              shippingSettings.free_shipping_enabled &&
              shippingSettings.free_shipping_threshold > 0 && (() => {
                const threshold = shippingSettings.free_shipping_threshold;
                const remaining = Math.max(0, Math.round((threshold - subtotalAfterDiscount) * 100) / 100);
                const pct = Math.min(100, Math.round((subtotalAfterDiscount / threshold) * 100));
                const achieved = subtotalAfterDiscount >= threshold;
                return (
                  <div className="rounded-xl border border-[#4B9393]/25 bg-[#EBF5F5]/75 p-3 space-y-1.5">
                    <p className="text-[11px] font-bold text-[#1A3C34] flex items-center gap-1.5">
                      <Truck size={13} className="text-[#F67D56] shrink-0" />
                      <span>
                        {achieved
                          ? isAr
                            ? "تهانينا! لقد حصلت على التوصيل المجاني."
                            : "Félicitations ! Vous bénéficiez de la livraison GRATUITE."
                          : isAr
                            ? `أضف ${remaining} درهم فقط للاستفادة من التوصيل المجاني!`
                            : `Plus que ${remaining} MAD pour profiter de la livraison GRATUITE !`}
                      </span>
                    </p>
                    <div className="w-full h-1.5 rounded-full bg-white overflow-hidden border border-[#4B9393]/15">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-300",
                          achieved ? "bg-emerald-600" : "bg-[#F67D56]"
                        )}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })()}

            <p className="text-xs font-bold uppercase tracking-wider text-[#1A3C34]/75">
              {isAr ? "خيارات الشحن" : "Options d'expédition"}
            </p>
            <div className="border border-[#4B9393]/25 bg-[#F3EFE6]/40 rounded-xl p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  aria-hidden="true"
                  className="size-4 shrink-0 rounded-full border-2 border-[#4B9393] bg-white flex items-center justify-center"
                >
                  <span className="size-2 rounded-full bg-[#4B9393]" />
                </span>
                <div className="min-w-0">
                  <span className="block text-xs sm:text-sm font-semibold text-[#1A3C34]">
                    {selectedCity ? selectedCity : isAr ? "التوصيل لجميع المدن المغربية" : "Partout au Maroc"}
                  </span>
                  <span className="block text-[10px] text-[#1A3C34]/65">
                    {shippingSettings.estimated_delivery_text}
                  </span>
                </div>
              </div>
              <span className="text-xs sm:text-sm font-extrabold text-emerald-700 shrink-0">
                {effectiveShippingFee <= 0
                  ? isAr
                    ? "توصيل مجاني 🎉"
                    : "Livraison Gratuite 🎉"
                  : isAr
                    ? `${effectiveShippingFee} درهم`
                    : `${effectiveShippingFee} MAD`}
              </span>
            </div>

            {/* Promo Code Input */}
            <div className="pt-2.5 border-t border-[#4B9393]/15 space-y-2">
              {appliedCoupon ? (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold text-emerald-800">
                    <Tag size={13} />
                    {appliedCoupon.code} (-{discountMad} MAD)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedCoupon(null);
                      setCouponInput("");
                      setCouponError("");
                    }}
                    className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                  >
                    {isAr ? "إزالة" : "Retirer"}
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label={isAr ? "كود الخصم" : "Code promo"}
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder={isAr ? "كود الخصم (اختياري)" : "Code promo (optionnel)"}
                    className="flex-1 h-9 px-3 rounded-xl border border-[#4B9393]/25 bg-white text-xs font-mono uppercase outline-none focus:border-[#4B9393]"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={couponLoading || !couponInput.trim()}
                    onClick={() => void handleApplyCoupon()}
                    className="h-9 px-3 rounded-xl text-xs font-bold border-[#4B9393]/30 text-[#1A3C34] hover:border-[#4B9393] cursor-pointer"
                  >
                    {couponLoading ? (
                      <LoaderCircle size={13} className="animate-spin" />
                    ) : isAr ? (
                      "تطبيق"
                    ) : (
                      "Appliquer"
                    )}
                  </Button>
                </div>
              )}
              {couponError && (
                <p className="text-[11px] font-semibold text-rose-600">{couponError}</p>
              )}
            </div>
          </div>

          {/* 3. Dynamic Split-Group Form Inputs */}
          <div className="space-y-3">
            {isLoadingFields && activeFields.length === 0 ? (
              <div className="py-6 flex items-center justify-center text-xs text-[#1A3C34]/70 gap-2">
                <LoaderCircle className="animate-spin size-4 text-[#4B9393]" />
                <span>
                  {isAr
                    ? "جاري تحميل استمارة الطلب..."
                    : "Chargement du formulaire..."}
                </span>
              </div>
            ) : (
              activeFields.map((field) => {
                const label = isAr
                  ? field.label_ar || field.label_fr
                  : field.label_fr || field.label_ar;
                const placeholder = isAr
                  ? field.placeholder_ar || field.placeholder_fr
                  : field.placeholder_fr || field.placeholder_ar;
                const rawValue = fieldValues[field.field_key];
                const fieldId = `${checkoutId}-field-${field.id}`;

                if (field.field_type === "checkbox") {
                  const checked = Boolean(rawValue);
                  return (
                    <label
                      key={field.id}
                      className="flex items-start gap-3 rounded-xl border border-[#4B9393]/25 bg-[#F3EFE6]/30 px-3.5 py-3 cursor-pointer hover:border-[#4B9393]/50 transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setValue(field.field_key, e.target.checked)
                        }
                        className="mt-0.5 size-4 rounded border-[#4B9393]/30 accent-[#4B9393] cursor-pointer"
                      />
                      <div className="text-xs leading-relaxed">
                        <span className="font-bold text-[#1A3C34]">
                          {label}{" "}
                          {field.is_required && (
                            <span className="text-[#F67D56]">*</span>
                          )}
                        </span>
                        {placeholder && (
                          <p className="text-[11px] text-[#1A3C34]/65 mt-0.5">
                            {placeholder}
                          </p>
                        )}
                      </div>
                    </label>
                  );
                }

                if (field.field_type === "radio") {
                  const options =
                    field.options && field.options.length > 0
                      ? field.options
                      : ["Option 1", "Option 2"];
                  const selectedVal = String(rawValue ?? "");

                  return (
                    <fieldset key={field.id} className="space-y-1.5">
                      <legend className="block text-xs font-bold text-[#1A3C34] mb-1">
                        {label}{" "}
                        {field.is_required && (
                          <span className="text-[#F67D56]">*</span>
                        )}
                      </legend>
                      {placeholder && (
                        <p className="text-[11px] text-[#1A3C34]/65 mb-1">
                          {placeholder}
                        </p>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {options.map((opt) => {
                          const isSelected = selectedVal === opt;
                          return (
                            <label
                              key={opt}
                              className={cn(
                                "flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-xs font-semibold cursor-pointer transition-all",
                                isSelected
                                  ? "border-[#4B9393] bg-[#F3EFE6]/65 text-[#1A3C34]"
                                  : "border-[#4B9393]/20 bg-white text-[#1A3C34] hover:border-[#4B9393]/45"
                              )}
                            >
                              <input
                                type="radio"
                                name={`cod-radio-${field.field_key}`}
                                value={opt}
                                required={field.is_required}
                                checked={isSelected}
                                onChange={() => setValue(field.field_key, opt)}
                                className="size-4 accent-[#4B9393] cursor-pointer"
                              />
                              <span>{opt}</span>
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  );
                }

                if (
                  field.field_key === "phone" ||
                  field.field_type === "tel"
                ) {
                  return (
                    <div key={field.id}>
                      <label htmlFor={fieldId} className="block text-xs font-bold text-[#1A3C34] mb-1">
                        {label}{" "}
                        {field.is_required && (
                          <span className="text-[#F67D56]">*</span>
                        )}
                      </label>
                      <div className={SPLIT_INPUT_GROUP_CLASS}>
                        <div className={addonBoxClass}>
                          <CheckoutFieldAddonIcon field={field} size={16} />
                        </div>
                        <input
                          id={fieldId}
                          type="tel"
                          inputMode="tel"
                          dir="ltr"
                          required={field.is_required}
                          placeholder={placeholder || "06 XX XX XX XX"}
                          value={String(rawValue ?? "")}
                          onChange={(e) =>
                            setValue(field.field_key, e.target.value)
                          }
                          className={cn(
                            "flex-1 min-w-0 h-11 px-3.5 text-sm text-[#1A3C34] bg-transparent outline-none placeholder:text-[#1A3C34]/40",
                            isAr && "text-right"
                          )}
                        />
                      </div>
                    </div>
                  );
                }

                if (field.field_key === "city") {
                  return (
                    <div key={field.id}>
                      <label htmlFor={fieldId} className="block text-xs font-bold text-[#1A3C34] mb-1">
                        {label}{" "}
                        {field.is_required && (
                          <span className="text-[#F67D56]">*</span>
                        )}
                      </label>
                      <ShippingCityCombobox
                        inputId={fieldId}
                        value={String(rawValue ?? "")}
                        onChange={(cityVal, isOther) => {
                          setIsOtherCitySelected(isOther);
                          setValue(field.field_key, cityVal);
                        }}
                        shippingSettings={shippingSettings}
                        subtotalAfterDiscount={subtotalAfterDiscount}
                        required={field.is_required}
                        isAr={isAr}
                        placeholder={placeholder}
                        addonIcon={<CheckoutFieldAddonIcon field={field} size={16} />}
                        splitGroupClass={SPLIT_INPUT_GROUP_CLASS}
                        addonBoxClass={addonBoxClass}
                        isOtherSelected={isOtherCitySelected}
                        onOtherSelectedChange={setIsOtherCitySelected}
                      />
                    </div>
                  );
                }

                if (field.field_type === "select") {
                  const options =
                    field.options && field.options.length > 0
                      ? field.options
                      : field.field_key === "city"
                        ? MOROCCAN_CITIES_OPTIONS
                        : [];
                  const selectValue = String(rawValue ?? "");
                  const placeholderOptionLabel =
                    placeholder ||
                    (field.field_key === "city"
                      ? isAr
                        ? "اختر مدينتك..."
                        : "Choisir votre ville..."
                      : isAr
                        ? "اختر خياراً..."
                        : "Sélectionner...");

                  return (
                    <div key={field.id}>
                      <label htmlFor={fieldId} className="block text-xs font-bold text-[#1A3C34] mb-1">
                        {label}{" "}
                        {field.is_required && (
                          <span className="text-[#F67D56]">*</span>
                        )}
                      </label>
                      <div className={SPLIT_INPUT_GROUP_CLASS}>
                        <div className={addonBoxClass}>
                          <CheckoutFieldAddonIcon field={field} size={16} />
                        </div>
                        <select
                          id={fieldId}
                          required={field.is_required}
                          value={selectValue}
                          onChange={(e) =>
                            setValue(field.field_key, e.target.value)
                          }
                          className={cn(
                            "flex-1 min-w-0 h-11 px-3.5 text-sm bg-transparent outline-none cursor-pointer",
                            selectValue === ""
                              ? "text-[#1A3C34]/45"
                              : "text-[#1A3C34]"
                          )}
                        >
                          <option value="" disabled className="text-[#1A3C34]/50">
                            {placeholderOptionLabel}
                          </option>
                          {options.map((opt) => (
                            <option
                              key={opt}
                              value={opt}
                              className="text-[#1A3C34]"
                            >
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                }

                if (field.field_type === "textarea") {
                  return (
                    <div key={field.id}>
                      <label htmlFor={fieldId} className="block text-xs font-bold text-[#1A3C34] mb-1">
                        {label}{" "}
                        {field.is_required && (
                          <span className="text-[#F67D56]">*</span>
                        )}
                      </label>
                      <div className={SPLIT_INPUT_GROUP_CLASS}>
                        <div className={addonBoxClass}>
                          <CheckoutFieldAddonIcon field={field} size={16} />
                        </div>
                        <textarea
                          id={fieldId}
                          required={field.is_required}
                          rows={2}
                          placeholder={placeholder}
                          value={String(rawValue ?? "")}
                          onChange={(e) =>
                            setValue(field.field_key, e.target.value)
                          }
                          className="flex-1 min-w-0 p-3 text-sm text-[#1A3C34] bg-transparent outline-none resize-none placeholder:text-[#1A3C34]/40"
                        />
                      </div>
                    </div>
                  );
                }

                const inputType =
                  field.field_type === "email" ||
                  field.field_type === "number" ||
                  field.field_type === "date" ||
                  field.field_type === "time" ||
                  field.field_type === "url"
                    ? field.field_type
                    : "text";

                const inputMode =
                  field.field_type === "email"
                    ? "email"
                    : field.field_type === "number"
                      ? "decimal"
                      : field.field_type === "url"
                        ? "url"
                        : undefined;

                return (
                  <div key={field.id}>
                    <label htmlFor={fieldId} className="block text-xs font-bold text-[#1A3C34] mb-1">
                      {label}{" "}
                      {field.is_required && (
                        <span className="text-[#F67D56]">*</span>
                      )}
                    </label>
                    <div className={SPLIT_INPUT_GROUP_CLASS}>
                      <div className={addonBoxClass}>
                        <CheckoutFieldAddonIcon field={field} size={16} />
                      </div>
                      <input
                        id={fieldId}
                        type={inputType}
                        inputMode={inputMode}
                        required={field.is_required}
                        placeholder={
                          placeholder ||
                          (field.field_key === "city"
                            ? isAr
                              ? "مدينتك"
                              : "Votre ville"
                            : "")
                        }
                        value={String(rawValue ?? "")}
                        onChange={(e) =>
                          setValue(field.field_key, e.target.value)
                        }
                        className="flex-1 min-w-0 h-11 px-3.5 text-sm text-[#1A3C34] bg-transparent outline-none placeholder:text-[#1A3C34]/40"
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* 4. High-Conversion Coral Submit CTA & Single-Line Trust Footer */}
          <div className="pt-1 space-y-2.5">
            <Button
              type="submit"
              disabled={isSubmitting || checkoutItems.length === 0}
              className="h-auto bg-[#F67D56] hover:bg-[#e56c45] text-[#102820] font-bold py-4 px-6 rounded-xl shadow-md transition-all w-full flex items-center justify-center gap-2.5 text-sm sm:text-base cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <LoaderCircle className="animate-spin size-5" />
              ) : (
                <>
                  <ShoppingBag size={18} className="shrink-0" />
                  <span>
                    {isAr
                      ? `اطلب الآن • ${totalWithShipping} درهم`
                      : `Commander maintenant • ${totalWithShipping} MAD`}
                  </span>
                </>
              )}
            </Button>

            <p className="text-center text-[11px] font-medium text-[#1A3C34]/70">
              {isAr
                ? "يمكنك تأكيد طلبك في الخطوة الموالية أو عبر واتساب."
                : "Confirmez votre commande à la prochaine étape ou sur WhatsApp."}
            </p>
            <p className="text-center text-[11px] font-medium text-[#1A3C34]/70 flex items-center justify-center gap-1.5">
              <Truck size={13} className="text-[#4B9393] shrink-0" />
              <span>
                {isAr
                  ? "توصيل خلال 24-48 ساعة • الدفع نقداً عند الاستلام"
                  : "Livraison 24–48h • Paiement en espèces à la livraison"}
              </span>
            </p>
          </div>
        </form>
      </div>
    </dialog>
  );
}
