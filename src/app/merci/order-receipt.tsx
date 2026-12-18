"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Banknote,
  Check,
  CheckCircle2,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  ShieldCheck,
  Sparkles,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PostPurchaseCodUpsellCard } from "@/components/upsell/StorefrontUpsells";
import type { CODOrder } from "@/lib/cod-service";
import { CONFIRMATION_STORE_PHONE, whatsAppLink } from "@/lib/order-confirmation";
import { cn } from "@/lib/utils";

export function OrderReceipt({ order, canUpsell }: { order: CODOrder; canUpsell: boolean }) {
  const isAr = order.checkoutLocale === "ar";
  const reference = `#${order.id}`;
  const [total, setTotal] = useState(order.totalMad);
  const inactive = order.status === "cancelled" || order.status === "returned";
  const [confirmed, setConfirmed] = useState(!inactive && order.confirmationStatus === "confirmed");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const whatsAppMessage = isAr
    ? `مرحبا TefLook، بغيت نأكد ونتابع طلبي ${reference}.`
    : `Bonjour TefLook, je confirme ma commande ${reference} et je souhaite suivre sa livraison.`;
  const price = (value: number) =>
    `${new Intl.NumberFormat(isAr ? "ar-MA" : "fr-MA").format(value)} ${isAr ? "درهم" : "MAD"}`;

  const customDetails = (order.customFieldsSummary ?? [])
    .filter(({ key }) => !["full_name", "phone", "city"].includes(key))
    .map(({ labelFr, labelAr, value }) => ({
      label: isAr ? labelAr || labelFr : labelFr,
      value,
    }))
    .filter(({ value }) => value && value !== "-");

  async function confirm() {
    if (submitting || confirmed) return;
    setSubmitting(true);
    setError("");
    const fallback = isAr
      ? "تعذر التأكيد، عاود المحاولة أو تواصل معنا عبر واتساب."
      : "Confirmation indisponible. Réessayez ou contactez-nous sur WhatsApp.";
    try {
      const response = await fetch("/api/orders/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id }),
      });
      const result = await response.json();
      if (!response.ok || result.confirmationStatus !== "confirmed") {
        setError(isAr ? fallback : result.error || fallback);
        return;
      }
      setConfirmed(true);
    } catch {
      setError(fallback);
    } finally {
      setSubmitting(false);
    }
  }

  const timelineSteps = [
    {
      label: isAr ? "تم استلام الطلب" : "Commande reçue",
      done: true,
      active: false,
      icon: Package,
    },
    {
      label: isAr ? "تأكيد عبر واتساب" : "Confirmation WhatsApp",
      done: confirmed,
      active: !confirmed && !inactive,
      icon: MessageCircle,
    },
    {
      label: isAr ? "التوصيل والدفع عند الاستلام" : "Livraison COD à domicile",
      done: order.status === "delivered",
      active: confirmed && order.status !== "delivered",
      icon: Truck,
    },
  ];

  return (
    <div dir={isAr ? "rtl" : "ltr"} className="min-h-screen bg-[#FAF8F5] text-[#1A3C34]">
      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-14 space-y-6">
        {/* 1. Hero Confirmation Block */}
        <section className="rounded-3xl border border-[#4B9393]/15 bg-white p-6 sm:p-9 shadow-sm text-center space-y-6">
          <div className="mx-auto inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 border border-emerald-200/80 text-emerald-700 shadow-2xs">
            <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
          </div>

          <div className="space-y-2.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#4B9393]/25 bg-[#FAF8F5] px-3.5 py-1 text-xs font-bold text-[#1A3C34]">
              <span>{isAr ? "مرجع الطلب" : "Commande"}</span>
              <bdi className="text-[#4B9393]">{reference}</bdi>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#1A3C34]">
              {isAr ? "شكراً لك، تم تسجيل طلبك بنجاح !" : "Merci pour votre commande !"}
            </h1>
            <p className="mx-auto max-w-md text-sm text-[#1A3C34]/75">
              {isAr
                ? `مرحباً ${order.customerName}، فريق TefLook يستعد لتجهيز طلبك.`
                : `Merci ${order.customerName}, notre équipe TefLook prépare déjà votre colis.`}
            </p>
          </div>

          {/* 3-Step Visual Order Timeline */}
          <div className="mx-auto max-w-xl pt-2">
            <div className="grid grid-cols-3 gap-2 sm:gap-4 items-start relative">
              {timelineSteps.map((step, index) => {
                const Icon = step.icon;
                return (
                  <div key={step.label} className="relative flex flex-col items-center text-center gap-2">
                    {index < timelineSteps.length - 1 && (
                      <div
                        aria-hidden="true"
                        className={cn(
                          "hidden sm:block absolute top-5 start-[calc(50%+22px)] w-[calc(100%-44px)] h-0.5",
                          step.done ? "bg-[#4B9393]" : "bg-[#1A3C34]/12"
                        )}
                      />
                    )}
                    <div
                      className={cn(
                        "relative z-10 flex h-10 w-10 items-center justify-center rounded-full border-2 transition-colors",
                        step.done
                          ? "border-[#4B9393] bg-[#4B9393] text-white"
                          : step.active
                          ? "border-[#F67D56] bg-[#F67D56]/10 text-[#F67D56]"
                          : "border-[#1A3C34]/15 bg-[#FAF8F5] text-[#1A3C34]/45"
                      )}
                    >
                      {step.done ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
                    </div>
                    <span
                      className={cn(
                        "text-[11px] sm:text-xs font-semibold leading-tight",
                        step.done || step.active ? "text-[#1A3C34]" : "text-[#1A3C34]/55"
                      )}
                    >
                      {step.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 2. Primary Focal CTA: 1-Click & WhatsApp Confirmation */}
        <section className="rounded-3xl border-2 border-[#25D366]/35 bg-white p-6 sm:p-8 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#25D366]/12 px-3 py-0.5 text-[11px] font-bold text-[#15803D]">
                <Sparkles className="h-3.5 w-3.5" />
                {isAr ? "خطوة سريعة (ثانيتين)" : "Étape rapide (2 secondes)"}
              </span>
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#1A3C34]">
                {isAr ? "تأكيد التوصيل بنقرة واحدة" : "Confirmez votre livraison en 1 clic"}
              </h2>
              <p className="text-xs sm:text-sm text-[#1A3C34]/75">
                {isAr
                  ? "التأكيد السريع يضمن إرسال طلبك فوراً مع شركة التوصيل."
                  : "Cela prend 2 secondes et confirme l'expédition prioritaire de votre commande."}
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {inactive ? (
              <div
                role="status"
                className="sm:col-span-2 rounded-2xl bg-[#FAF8F5] border border-[#1A3C34]/10 p-4 text-center text-sm font-semibold"
              >
                {order.status === "cancelled"
                  ? isAr
                    ? "تم إلغاء الطلب"
                    : "Commande annulée"
                  : isAr
                  ? "تم إرجاع الطلب"
                  : "Commande retournée"}
              </div>
            ) : confirmed ? (
              <div
                role="status"
                className="flex items-center justify-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm font-bold text-emerald-800"
              >
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                <span>{isAr ? "تم تأكيد طلبك بنجاح" : "Votre commande est confirmée"}</span>
              </div>
            ) : (
              order.status === "pending" && (
                <Button
                  type="button"
                  onClick={confirm}
                  disabled={submitting}
                  className="h-13 rounded-2xl bg-[#1A3C34] px-5 text-sm font-bold text-white shadow-sm hover:bg-[#245247] cursor-pointer"
                >
                  {submitting
                    ? isAr
                      ? "جارٍ التأكيد…"
                      : "Confirmation en cours…"
                    : isAr
                    ? "✅ تأكيد طلبي بنقرة واحدة"
                    : "✅ Confirmer ma commande en 1 clic"}
                </Button>
              )
            )}

            <a
              href={whatsAppLink(CONFIRMATION_STORE_PHONE, whatsAppMessage)}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                "inline-flex h-13 items-center justify-center gap-2 rounded-2xl bg-[#25D366] px-5 text-sm font-bold text-[#102820] shadow-sm transition-colors hover:bg-[#1ebe5d]",
                !confirmed && order.status !== "pending" && !inactive && "sm:col-span-2"
              )}
            >
              <MessageCircle className="h-5 w-5 shrink-0" />
              <span>{isAr ? "تأكيد وتتبع عبر واتساب" : "Confirmer & suivre sur WhatsApp"}</span>
            </a>
          </div>

          {error && (
            <p role="alert" className="text-center text-xs sm:text-sm font-medium text-red-700">
              {error}
            </p>
          )}
        </section>

        {/* Post-purchase Upsell (preserved cleanly when eligible) */}
        {canUpsell && !confirmed && (
          <PostPurchaseCodUpsellCard
            orderId={order.id}
            orderedProductIds={order.items.map(({ productId }) => productId).filter(Boolean)}
            orderSubtotalMad={Math.max(0, total - (order.shippingFee ?? 0))}
            isAr={isAr}
            onOrderUpdated={setTotal}
          />
        )}

        {/* 3. Order Summary Card */}
        <section className="rounded-3xl border border-[#4B9393]/15 bg-white p-6 sm:p-8 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1A3C34]/10 pb-4">
            <h2 className="font-display text-lg font-bold text-[#1A3C34]">
              {isAr ? "ملخص الطلب" : "Récapitulatif de votre commande"}
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FCC846]/50 bg-[#FCC846]/15 px-3 py-1 text-xs font-bold text-[#1A3C34]">
              <Banknote className="h-3.5 w-3.5 text-[#1A3C34]" />
              {isAr ? "الدفع عند الاستلام" : "Paiement à la livraison"}
            </span>
          </div>

          {/* Ordered Items */}
          {order.items.length > 0 && (
            <ul className="divide-y divide-[#1A3C34]/10">
              {order.items.map((item, idx) => (
                <li key={`${item.productId}-${idx}`} className="flex items-start justify-between gap-4 py-3 first:pt-0">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1A3C34]">
                      {item.title}
                    </p>
                    <p className="text-xs text-[#1A3C34]/65">
                      {item.variantTitle ? `${item.variantTitle} · ` : ""}
                      {isAr ? `الكمية: ${item.quantity}` : `Quantité : ${item.quantity}`}
                    </p>
                  </div>
                  <p className="shrink-0 text-sm font-bold text-[#1A3C34]">
                    {price((item.price || 0) * (item.quantity || 1))}
                  </p>
                </li>
              ))}
            </ul>
          )}

          {/* Customer & Shipping Details */}
          <dl className="grid gap-3 rounded-2xl bg-[#FAF8F5] p-4 text-sm sm:grid-cols-2">
            <div className="flex items-start gap-2.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#4B9393]" />
              <div>
                <dt className="text-xs text-[#1A3C34]/60">{isAr ? "المدينة" : "Ville de livraison"}</dt>
                <dd className="font-semibold text-[#1A3C34]">{order.customerCity}</dd>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Phone className="mt-0.5 h-4 w-4 shrink-0 text-[#4B9393]" />
              <div>
                <dt className="text-xs text-[#1A3C34]/60">{isAr ? "الهاتف" : "Téléphone"}</dt>
                <dd className="font-semibold text-[#1A3C34]">
                  <bdi>{order.customerPhone}</bdi>
                </dd>
              </div>
            </div>
            {customDetails.map(({ label, value }, index) => (
              <div key={`${label}-${index}`} className="sm:col-span-2 flex justify-between gap-4 border-t border-[#1A3C34]/10 pt-2">
                <dt className="text-xs text-[#1A3C34]/65">{label}</dt>
                <dd className="text-end text-xs font-semibold text-[#1A3C34]">
                  <bdi>{value}</bdi>
                </dd>
              </div>
            ))}
          </dl>

          {/* Totals */}
          <div className="space-y-2 border-t border-[#1A3C34]/10 pt-4 text-sm">
            <div className="flex justify-between text-[#1A3C34]/75">
              <span>{isAr ? "الشحن" : "Frais de livraison"}</span>
              <span className="font-semibold">
                {order.shippingFee ? price(order.shippingFee) : isAr ? "مجاني" : "Gratuite"}
              </span>
            </div>
            <div className="flex justify-between text-[#1A3C34]/75">
              <span>{isAr ? "مدة التوصيل المقدرة" : "Délai estimé"}</span>
              <span className="font-semibold">{isAr ? "24 إلى 48 ساعة عمل" : "24 à 48 h ouvrées"}</span>
            </div>
            <div className="flex items-center justify-between border-t border-[#1A3C34]/10 pt-3 text-base font-bold text-[#1A3C34]">
              <span>{isAr ? "المبلغ المستحق عند التسليم" : "Total à régler au livreur"}</span>
              <span className="text-lg text-[#4B9393]">{price(total)}</span>
            </div>
          </div>
        </section>

        {/* 4. Trust Reassurance Strip & Back to Catalog */}
        <section className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="flex items-center gap-3 rounded-2xl border border-[#4B9393]/15 bg-white px-4 py-3.5">
              <Truck className="h-5 w-5 shrink-0 text-[#4B9393]" />
              <div className="text-xs">
                <p className="font-bold text-[#1A3C34]">{isAr ? "توصيل سريع بالمغرب" : "Livraison rapide Maroc"}</p>
                <p className="text-[#1A3C34]/65">{isAr ? "24 إلى 48 ساعة" : "Partout au Maroc 24–48h"}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-[#4B9393]/15 bg-white px-4 py-3.5">
              <ShieldCheck className="h-5 w-5 shrink-0 text-[#4B9393]" />
              <div className="text-xs">
                <p className="font-bold text-[#1A3C34]">{isAr ? "فحص قبل الدفع" : "Vérification avant paiement"}</p>
                <p className="text-[#1A3C34]/65">{isAr ? "دفع آمن عند الاستلام" : "Payez seulement à réception"}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-[#4B9393]/15 bg-white px-4 py-3.5">
              <MessageCircle className="h-5 w-5 shrink-0 text-[#25D366]" />
              <div className="text-xs">
                <p className="font-bold text-[#1A3C34]">{isAr ? "دعم واتساب" : "Support WhatsApp"}</p>
                <p className="text-[#1A3C34]/65">{isAr ? "مرافقة في أي وقت" : "Réponse rapide 7j/7"}</p>
              </div>
            </div>
          </div>

          <div className="text-center">
            <Link
              href="/collections"
              className="inline-flex items-center gap-2 rounded-xl border border-[#1A3C34]/15 bg-white px-5 py-3 text-sm font-bold text-[#1A3C34] shadow-2xs transition-colors hover:border-[#4B9393] hover:text-[#4B9393]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>{isAr ? "العودة إلى الكتالوج" : "Retour au catalogue"}</span>
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
