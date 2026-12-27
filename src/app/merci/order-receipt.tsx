"use client";

import { useRef, useState, type FormEvent } from "react";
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
  Timer,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PostPurchaseCodUpsellCard } from "@/components/upsell/StorefrontUpsells";
import type { CODOrder } from "@/lib/cod-service";
import type { DeliveryDetails } from "@/lib/order-delivery-details";
import { WHATSAPP_ORDER_CHANGE_STATES, CONFIRMATION_STORE_PHONE, whatsAppLink } from "@/lib/order-confirmation";
import { cn } from "@/lib/utils";

export function OrderReceipt({ order, canUpsell, email, emailKey, cities }: { order: CODOrder; canUpsell: boolean; email: string; emailKey: string; cities: string[] }) {
  const isAr = order.checkoutLocale === "ar";
  const reference = `#${order.id}`;
  const deliveryInputClass = "min-h-11 w-full rounded-lg border border-[#4C8F8B]/40 bg-white px-3 font-normal focus-visible:outline-2 focus-visible:outline-[#2E6F65]";
  const [total, setTotal] = useState(order.totalMad);
  const [shippingFee, setShippingFee] = useState(order.shippingFee ?? 0);
  const [details, setDetails] = useState<DeliveryDetails>({
    phone: order.customerPhone, city: order.customerCity,
    address: order.customerAddress === "-" ? "" : order.customerAddress, email,
  });
  const [draft, setDraft] = useState<DeliveryDetails | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const inactive = order.status === "cancelled" || order.status === "returned";
  const [confirmed, setConfirmed] = useState(!inactive && order.confirmationStatus === "confirmed");
  const confirmationDialog = useRef<HTMLDialogElement>(null);
  const confirmationStatus = useRef<HTMLDivElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const canConfirm = !confirmed && order.status === "pending" &&
    !(order.whatsappStatus && WHATSAPP_ORDER_CHANGE_STATES.some((state) => state === order.whatsappStatus));
  const deliveryFields = [
    { key: "phone", label: isAr ? "الهاتف" : "Téléphone", type: "tel", autoComplete: "tel", maxLength: 40 },
    { key: "city", label: isAr ? "مدينة التوصيل" : "Ville de livraison", type: "text", autoComplete: "address-level2", maxLength: 100 },
    { key: "address", label: isAr ? "العنوان الكامل" : "Adresse complète", type: "text", autoComplete: "street-address", maxLength: 2000 },
    { key: "email", label: isAr ? "البريد الإلكتروني (اختياري)" : "E-mail (facultatif)", type: "email", autoComplete: "email", maxLength: 254 },
  ] as const;
  const whatsAppMessage = isAr
    ? `مرحبا TefLook، بغيت نأكد ونتابع طلبي ${reference}.`
    : `Bonjour TefLook, je confirme ma commande ${reference} et je souhaite suivre sa livraison.`;
  const price = (value: number) =>
    `${new Intl.NumberFormat(isAr ? "ar-MA" : "fr-MA").format(value)} ${isAr ? "درهم" : "MAD"}`;

  const customDetails = (order.customFieldsSummary ?? [])
    .filter(({ key }) => !["full_name", "phone", "city", "address", "email", emailKey].includes(key))
    .map(({ labelFr, labelAr, value }) => ({
      label: isAr ? labelAr || labelFr : labelFr,
      value,
    }))
    .filter(({ value }) => value && value !== "-");

  async function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || saving || submitting || !canConfirm) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/orders/confirm", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, details: draft }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(isAr ? "تعذّر حفظ بيانات التوصيل. تحقّق منها وحاول مجدداً." : result.error);
        return;
      }
      setDetails(result.details);
      setShippingFee(result.shippingFee);
      setTotal(result.totalMad);
      setDraft(null);
      setSaved(true);
    } catch {
      setError(isAr ? "تعذّر حفظ بيانات التوصيل." : "Impossible d’enregistrer vos coordonnées.");
    } finally {
      setSaving(false);
    }
  }

  async function confirm() {
    if (submitting || saving || draft || !canConfirm) return;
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
      confirmationDialog.current?.showModal();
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
      label: isAr ? "تأكيد الطلب" : "Confirmation de la commande",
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
    <div lang={isAr ? "ar" : "fr"} dir={isAr ? "rtl" : "ltr"} className="min-h-screen bg-[#FAF8F5] text-[#1A3C34]">
      <main className="mx-auto w-full max-w-3xl space-y-5 px-4 py-7 sm:px-6 sm:py-12">
        {/* 1. Hero Confirmation Block */}
        <section className="space-y-6 rounded-xl border border-[#DCEAE8] bg-white p-5 text-center shadow-[0_1px_2px_#1A3C3408] sm:p-8">
          <div className="mx-auto inline-flex size-14 items-center justify-center rounded-full border border-[#CFE3E0] bg-[#F2F8F7] text-[#2E6F65]">
            <Check strokeWidth={2.25} aria-hidden="true" className="size-7" />
          </div>

          <div className="space-y-2.5">
            <div className="inline-flex items-center gap-2 rounded-md border border-[#DCEAE8] bg-[#F7FAF9] px-2.5 py-1 text-xs font-bold text-[#1A3C34]">
              <span>{isAr ? "مرجع الطلب" : "Commande"}</span>
              <bdi className="text-[#2E6F65]">{reference}</bdi>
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
            <div className="grid grid-cols-3 items-start">
              {timelineSteps.map((step, index) => {
                const Icon = step.icon;
                return (
                  <div key={step.label} className="relative flex flex-col items-center text-center gap-2">
                    {index < timelineSteps.length - 1 && (
                      <div
                        aria-hidden="true"
                        className={cn(
                          "hidden sm:block absolute top-5 start-[calc(50%+20px)] h-px w-[calc(100%-40px)]",
                          step.done ? "bg-[#CFE3E0]" : "bg-[#DCEAE8]"
                        )}
                      />
                    )}
                    <div
                      className={cn(
                        "relative z-10 flex h-10 w-10 items-center justify-center rounded-full border transition-colors",
                        step.done
                          ? "border-[#CFE3E0] bg-[#F2F8F7] text-[#2E6F65]"
                          : step.active
                          ? "border-[#E7B84B] bg-[#FFF8E9] text-[#79560C]"
                          : "border-[#DCEAE8] bg-[#F7FAF9] text-[#1A3C34]/65"
                      )}
                    >
                      {step.done ? <Check strokeWidth={1.6} aria-hidden="true" className="h-4 w-4" /> : <Icon strokeWidth={1.6} aria-hidden="true" className="h-4 w-4" />}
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
        <section className="space-y-5 rounded-xl border border-[#CFE3E0] bg-white p-5 shadow-[0_1px_2px_#1A3C3408] sm:p-7">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E7B84B]/60 bg-[#FFF8E9] px-2 py-1 text-[11px] font-semibold text-[#79560C]">
              <Timer strokeWidth={1.6} aria-hidden="true" className="h-3.5 w-3.5" />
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

          {canConfirm && (
            <div className="space-y-3 rounded-lg border border-[#4C8F8B]/25 bg-[#F7FAF9] p-4">
              <p className="text-sm font-semibold">
                {isAr ? "تحقّق من بيانات التوصيل قبل تأكيد طلبك." : "Vérifiez vos coordonnées de livraison avant de confirmer votre commande."}
              </p>
              {draft ? (
                <form onSubmit={saveDetails} className="grid gap-3 sm:grid-cols-2">
                  <datalist id="receipt-cities">{cities.map((city) => <option key={city} value={city} />)}</datalist>
                  {deliveryFields.map(({ key, label, type, autoComplete, maxLength }) => (
                    <label key={key} className="grid gap-1 text-sm font-semibold">
                      {label}
                      {key === "address" ? (
                        <textarea rows={2} dir="auto" autoComplete={autoComplete} value={draft.address}
                          maxLength={maxLength} required disabled={saving} className={cn(deliveryInputClass, "py-2")}
                          onChange={(event) => setDraft({ ...draft, address: event.target.value })} />
                      ) : (
                        <input type={type} dir={key === "city" ? "auto" : "ltr"} autoComplete={autoComplete}
                          list={key === "city" && cities.length ? "receipt-cities" : undefined}
                          value={draft[key]} maxLength={maxLength} required={key !== "email"} disabled={saving}
                          onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} className={deliveryInputClass} />
                      )}
                    </label>
                  ))}
                  <div className="flex flex-wrap gap-2 sm:col-span-2">
                    <Button type="submit" disabled={saving} className="bg-[#2E6F65] text-white hover:bg-[#255A52]">
                      {saving ? (isAr ? "جارٍ الحفظ…" : "Enregistrement…") : (isAr ? "حفظ البيانات" : "Enregistrer mes infos")}
                    </Button>
                    <Button variant="outline" type="button" disabled={saving} onClick={() => { setDraft(null); setError(""); }}>
                      {isAr ? "إلغاء" : "Annuler"}
                    </Button>
                  </div>
                </form>
              ) : (
                <>
                  <dl className="grid gap-2 text-sm sm:grid-cols-2">
                    {deliveryFields.map(({ key, label }) => (
                      <div key={key} className="min-w-0">
                        <dt className="text-xs text-[#395851]">{label}</dt>
                        <dd className="break-words font-semibold"><bdi>{details[key] || "—"}</bdi></dd>
                      </div>
                    ))}
                  </dl>
                  <Button variant="outline" type="button" disabled={submitting} onClick={() => { setDraft(details); setSaved(false); setError(""); }}
                    className="border-[#4C8F8B]/40 text-[#2E6F65]">
                    {isAr ? "تعديل بياناتي" : "Modifier mes infos"}
                  </Button>
                  {saved && <p role="status" className="text-sm font-semibold text-[#2E6F65]">{isAr ? "تم حفظ بيانات التوصيل." : "Coordonnées enregistrées."}</p>}
                </>
              )}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            {inactive ? (
              <div
                role="status"
                className="sm:col-span-2 rounded-lg border border-[#DCEAE8] bg-[#F7FAF9] p-4 text-center text-sm font-semibold"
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
                ref={confirmationStatus}
                role="status"
                tabIndex={-1}
                className="flex items-center justify-center gap-2 rounded-lg border border-[#CFE3E0] bg-[#F2F8F7] px-4 py-3.5 text-sm font-semibold text-[#2E6F65]"
              >
                <CheckCircle2 strokeWidth={1.6} aria-hidden="true" className="h-5 w-5 shrink-0 text-[#2E6F65]" />
                <span>{isAr ? "تم تأكيد طلبك بنجاح" : "Votre commande est confirmée"}</span>
              </div>
            ) : (
              canConfirm && (
                <Button
                  type="button"
                  onClick={confirm}
                  disabled={submitting || saving || draft !== null}
                  className="h-auto min-h-12 w-full whitespace-normal rounded-lg bg-[#2E6F65] px-4 py-2 text-center text-sm font-semibold text-white shadow-none hover:bg-[#255A52] focus-visible:ring-[#2E6F65] active:scale-100"
                >
                  <Check strokeWidth={2} aria-hidden="true" className="size-5 shrink-0" />
                  {submitting
                    ? isAr
                      ? "جارٍ التأكيد…"
                      : "Confirmation en cours…"
                    : isAr
                    ? "تأكيد طلبي بنقرة واحدة"
                    : "Confirmer ma commande en 1 clic"}
                </Button>
              )
            )}

            <a
              href={whatsAppLink(CONFIRMATION_STORE_PHONE, whatsAppMessage)}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                "inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-[#CFE3E0] bg-white px-4 py-2 text-center text-sm font-semibold text-[#2E6F65] transition-colors hover:bg-[#F2F8F7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2E6F65]",
                !confirmed && !canConfirm && !inactive && "sm:col-span-2"
              )}
            >
              <MessageCircle strokeWidth={1.6} aria-hidden="true" className="h-5 w-5 shrink-0" />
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
        {canUpsell && canConfirm && !draft && (
          <PostPurchaseCodUpsellCard
            orderId={order.id}
            orderedProductIds={order.items.map(({ productId }) => productId).filter(Boolean)}
            orderSubtotalMad={Math.max(0, total - shippingFee)}
            isAr={isAr}
            onOrderUpdated={setTotal}
          />
        )}

        {/* 3. Order Summary Card */}
        <section className="space-y-5 rounded-xl border border-[#DCEAE8] bg-white p-5 shadow-[0_1px_2px_#1A3C3408] sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCEAE8] pb-4">
            <h2 className="font-display text-lg font-bold text-[#1A3C34]">
              {isAr ? "ملخص الطلب" : "Récapitulatif de votre commande"}
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E7B84B]/60 bg-[#FFF8E9] px-3 py-1 text-xs font-bold text-[#1A3C34]">
              <Banknote strokeWidth={1.6} aria-hidden="true" className="h-3.5 w-3.5 text-[#1A3C34]" />
              {isAr ? "الدفع عند الاستلام" : "Paiement à la livraison"}
            </span>
          </div>

          {/* Ordered Items */}
          {order.items.length > 0 && (
            <ul className="divide-y divide-[#DCEAE8]">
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
                  <p className="shrink-0 text-sm font-bold tabular-nums text-[#1A3C34]">
                    {price((item.price || 0) * (item.quantity || 1))}
                  </p>
                </li>
              ))}
            </ul>
          )}

          {/* Customer & Shipping Details */}
          <dl className="grid gap-3 rounded-lg border border-[#DCEAE8] bg-[#F7FAF9] p-4 text-sm sm:grid-cols-2">
            <div className="flex items-start gap-2.5">
              <MapPin strokeWidth={1.6} aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#2E6F65]" />
              <div>
                <dt className="text-xs text-[#1A3C34]/60">{isAr ? "المدينة" : "Ville de livraison"}</dt>
                <dd className="font-semibold text-[#1A3C34]">{details.city}</dd>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Phone strokeWidth={1.6} aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#2E6F65]" />
              <div>
                <dt className="text-xs text-[#1A3C34]/60">{isAr ? "الهاتف" : "Téléphone"}</dt>
                <dd className="font-semibold text-[#1A3C34]">
                  <bdi>{details.phone}</bdi>
                </dd>
              </div>
            </div>
            {deliveryFields.filter(({ key }) => key === "address" || key === "email").map(({ key, label }) => details[key] && (
              <div key={key}>
                <dt className="text-xs text-[#1A3C34]/60">{label}</dt>
                <dd className="break-words font-semibold"><bdi>{details[key]}</bdi></dd>
              </div>
            ))}
            {customDetails.map(({ label, value }, index) => (
              <div key={`${label}-${index}`} className="sm:col-span-2 flex justify-between gap-4 border-t border-[#DCEAE8] pt-2">
                <dt className="text-xs text-[#1A3C34]/65">{label}</dt>
                <dd className="text-end text-xs font-semibold text-[#1A3C34]">
                  <bdi>{value}</bdi>
                </dd>
              </div>
            ))}
          </dl>

          {/* Totals */}
          <div className="space-y-2 border-t border-[#DCEAE8] pt-4 text-sm">
            <div className="flex justify-between text-[#1A3C34]/75">
              <span>{isAr ? "الشحن" : "Frais de livraison"}</span>
              <span className="font-semibold">
                {shippingFee ? price(shippingFee) : isAr ? "مجاني" : "Gratuite"}
              </span>
            </div>
            <div className="flex justify-between text-[#1A3C34]/75">
              <span>{isAr ? "مدة التوصيل المقدرة" : "Délai estimé"}</span>
              <span className="font-semibold">{isAr ? "24 إلى 48 ساعة عمل" : "24 à 48 h ouvrées"}</span>
            </div>
            <div className="flex items-center justify-between border-t border-[#DCEAE8] pt-3 text-base font-bold text-[#1A3C34]">
              <span>{isAr ? "المبلغ المستحق عند التسليم" : "Total à régler au livreur"}</span>
              <span className="text-lg tabular-nums text-[#2E6F65]">{price(total)}</span>
            </div>
          </div>
        </section>

        {/* 4. Trust Reassurance Strip & Back to Catalog */}
        <section className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="flex items-center gap-3 rounded-lg border border-[#DCEAE8] bg-white px-4 py-3.5">
              <Truck strokeWidth={1.6} aria-hidden="true" className="h-5 w-5 shrink-0 text-[#2E6F65]" />
              <div className="text-xs">
                <p className="font-bold text-[#1A3C34]">{isAr ? "توصيل سريع بالمغرب" : "Livraison rapide Maroc"}</p>
                <p className="text-[#1A3C34]/65">{isAr ? "24 إلى 48 ساعة" : "Partout au Maroc 24–48h"}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-lg border border-[#DCEAE8] bg-white px-4 py-3.5">
              <ShieldCheck strokeWidth={1.6} aria-hidden="true" className="h-5 w-5 shrink-0 text-[#2E6F65]" />
              <div className="text-xs">
                <p className="font-bold text-[#1A3C34]">{isAr ? "فحص قبل الدفع" : "Vérification avant paiement"}</p>
                <p className="text-[#1A3C34]/65">{isAr ? "دفع آمن عند الاستلام" : "Payez seulement à réception"}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-lg border border-[#DCEAE8] bg-white px-4 py-3.5">
              <MessageCircle strokeWidth={1.6} aria-hidden="true" className="h-5 w-5 shrink-0 text-[#2E6F65]" />
              <div className="text-xs">
                <p className="font-bold text-[#1A3C34]">{isAr ? "دعم واتساب" : "Support WhatsApp"}</p>
                <p className="text-[#1A3C34]/65">{isAr ? "مرافقة في أي وقت" : "Réponse rapide 7j/7"}</p>
              </div>
            </div>
          </div>

          <div className="text-center">
            <Link
              href="/collections"
              className="inline-flex items-center gap-2 rounded-lg border border-[#CFE3E0] bg-white px-5 py-3 text-sm font-semibold text-[#2E6F65] transition-colors hover:bg-[#F2F8F7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2E6F65]"
            >
              <ArrowLeft strokeWidth={1.6} aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />
              <span>{isAr ? "العودة إلى الكتالوج" : "Retour au catalogue"}</span>
            </Link>
          </div>
        </section>
      </main>
      <dialog
        ref={confirmationDialog}
        onClose={() => confirmationStatus.current?.focus()}
        aria-labelledby="order-confirmed-title"
        aria-describedby="order-confirmed-description"
        className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-[#DCEAE8] border-t-4 border-t-[#E7B84B] bg-white p-6 text-center text-[#1A3C34] shadow-2xl backdrop:bg-[#1A3C34]/50 sm:p-8"
      >
        <div className="mx-auto mb-4 grid size-14 place-items-center rounded-full bg-[#2E6F65]/10 text-[#2E6F65]">
          <CheckCircle2 aria-hidden="true" className="size-7" />
        </div>
        <h2 id="order-confirmed-title" className="font-display text-2xl font-bold text-[#2E6F65]">
          {isAr ? "تم تأكيد طلبك" : "Votre commande est confirmée"}
        </h2>
        <p id="order-confirmed-description" className="mt-2 text-sm text-[#395851]">
          {isAr ? "شكراً لثقتك في TefLook. مرجع طلبك" : "Merci pour votre confiance. Votre référence de commande est"}{" "}
          <bdi className="font-semibold text-[#2E6F65]">{reference}</bdi>.
        </p>
        <form method="dialog" className="mt-6">
          <Button type="submit" className="min-w-32 bg-[#2E6F65] text-white hover:bg-[#255A52] focus-visible:ring-[#2E6F65]">
            {isAr ? "إغلاق" : "Fermer"}
          </Button>
        </form>
      </dialog>
    </div>
  );
}
