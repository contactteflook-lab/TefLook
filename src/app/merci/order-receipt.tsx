"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PostPurchaseCodUpsellCard } from "@/components/upsell/StorefrontUpsells";
import type { CODOrder } from "@/lib/cod-service";
import { CONFIRMATION_STORE_PHONE, whatsAppLink } from "@/lib/order-confirmation";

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
  const price = (value: number) => `${new Intl.NumberFormat(isAr ? "ar-MA" : "fr-MA").format(value)} ${isAr ? "درهم" : "DH"}`;
  const summary = [
    { label: isAr ? "المدينة" : "Ville", value: order.customerCity },
    { label: isAr ? "الهاتف" : "Téléphone", value: order.customerPhone },
    ...(order.customFieldsSummary ?? []).filter(({ key }) => !["full_name", "phone", "city"].includes(key))
      .map(({ labelFr, labelAr, value }) => ({ label: isAr ? labelAr || labelFr : labelFr, value })),
    { label: isAr ? "الشحن" : "Expédition", value: order.shippingFee ? price(order.shippingFee) : isAr ? "مجاني" : "Gratuite" },
    { label: isAr ? "مدة التوصيل المقدرة" : "Délai estimé", value: isAr ? "24 إلى 48 ساعة عمل" : "24 à 48 h ouvrées" },
  ];

  async function confirm() {
    if (submitting || confirmed) return;
    setSubmitting(true);
    setError("");
    const fallback = isAr ? "تعذر التأكيد، عاود المحاولة أو تواصل معنا عبر واتساب." : "Confirmation indisponible. Réessayez ou contactez-nous sur WhatsApp.";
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

  return (
    <main dir={isAr ? "rtl" : "ltr"} className="mx-auto w-full max-w-xl px-4 py-10 sm:py-16">
      <section className="space-y-5 rounded-2xl border border-[#4B9393]/20 bg-white p-5 shadow-sm sm:p-8">
        <header className="space-y-2 text-center">
          <CheckCircle2 className="mx-auto size-10 text-[#357468]" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold">{isAr ? "شكراً على طلبك!" : "Merci pour votre commande !"}</h1>
          <p className="text-sm"><bdi>{reference}</bdi> · {order.customerName}</p>
        </header>
        <dl className="space-y-2 rounded-xl bg-[#F3EFE6]/65 p-4 text-sm">
          {summary.filter(({ value }) => value && value !== "-").map(({ label, value }, index) => (
            <div className="flex justify-between gap-4" key={`${label}-${index}`}>
              <dt>{label}</dt><dd className="break-words text-end font-semibold"><bdi>{value}</bdi></dd>
            </div>
          ))}
          <div className="flex justify-between gap-4 border-t border-[#4B9393]/20 pt-2 font-bold">
            <dt>{isAr ? "المبلغ المستحق عند التسليم" : "Total à régler au livreur"}</dt><dd>{price(total)}</dd>
          </div>
        </dl>

        {canUpsell && !confirmed && (
          <PostPurchaseCodUpsellCard
            orderId={order.id}
            orderedProductIds={order.items.map(({ productId }) => productId).filter(Boolean)}
            orderSubtotalMad={Math.max(0, total - (order.shippingFee ?? 0))}
            isAr={isAr}
            onOrderUpdated={setTotal}
          />
        )}

        <div className="grid gap-2.5 text-center">
          {inactive ? (
            <p role="status" className="rounded-xl bg-[#F3EFE6] p-3 font-semibold">
              {order.status === "cancelled" ? (isAr ? "تلغى الطلب" : "Commande annulée") : (isAr ? "ترجع الطلب" : "Commande retournée")}
            </p>
          ) : confirmed ? (
            <p role="status" className="rounded-xl bg-emerald-50 p-3 font-semibold text-emerald-800">
              {isAr ? "✅ تأكد طلبك" : "✅ Votre commande est confirmée"}
            </p>
          ) : order.status === "pending" && (
            <Button type="button" onClick={confirm} disabled={submitting} className="h-12 rounded-xl bg-[#1A3C34] font-bold text-white hover:bg-[#27584d]">
              {submitting ? (isAr ? "جارٍ التأكيد…" : "Confirmation…") : (isAr ? "✅ أكد طلبك بنقرة واحدة" : "✅ Confirmer ma commande en 1 clic")}
            </Button>
          )}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <a href={whatsAppLink(CONFIRMATION_STORE_PHONE, whatsAppMessage)} target="_blank" rel="noopener noreferrer"
            className="rounded-xl border border-emerald-700 px-3 py-3 text-sm font-bold text-emerald-800 hover:bg-emerald-50">
            {isAr ? "📲 تتبع وتأكيد الطلب عبر واتساب" : "📲 Suivi & confirmation sur WhatsApp"}
          </a>
          <p className="text-xs text-[#1A3C34]/75">
            {isAr ? "صيفط الرسالة الجاهزة باش تبدا المحادثة." : "Envoyez le message prérempli pour démarrer la conversation."}
          </p>
          <Link href="/" className="mt-1 text-sm font-semibold underline">{isAr ? "مواصلة التسوق" : "Continuer mes achats"}</Link>
        </div>
      </section>
    </main>
  );
}
