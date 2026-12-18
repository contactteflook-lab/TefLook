"use client";

import Link from "next/link";
import { CONFIRMATION_STORE_PHONE, whatsAppLink } from "@/lib/order-confirmation";
import { useTefLookLanguage } from "@/lib/teflook-language";

const primaryAction = "inline-flex items-center justify-center rounded-xl bg-[#4B9393] px-5 py-3 text-sm font-bold text-[#0A2119] hover:bg-[#559D9D] transition-colors";

export function ReceiptUnavailable({ lookupFailed = false }: { lookupFailed?: boolean }) {
  const { locale, direction } = useTefLookLanguage();
  const isAr = locale === "ar";
  const supportMessage = isAr
    ? "مرحباً تيفلوك، أحتاج مساعدة في العثور على وصل طلبي."
    : "Bonjour TefLook, j’ai besoin d’aide pour retrouver le récapitulatif de ma commande.";

  return (
    <div lang={locale} dir={direction} className="min-h-screen bg-[#FAF8F5] text-[#1A3C34] flex items-center justify-center px-4 py-16">
      <main className="w-full max-w-lg rounded-3xl border border-[#4B9393]/15 bg-white p-8 text-center shadow-sm space-y-4">
        <h1 className="font-display text-2xl font-bold">{isAr ? "طلبك من تيفلوك" : "Votre commande TefLook"}</h1>
        <p className="text-sm text-[#1A3C34]/70">
          {lookupFailed
            ? isAr
              ? "تعذّر عرض وصل طلبك مؤقتاً. أعد المحاولة أو تواصل معنا عبر واتساب."
              : "Le récapitulatif est temporairement indisponible. Réessayez ou contactez-nous sur WhatsApp."
            : isAr
              ? "لم نجد طلباً حديثاً في هذا المتصفح."
              : "Aucune commande récente n’a été trouvée dans ce navigateur."}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {lookupFailed ? (
            <form method="get" action="/merci">
              <button type="submit" className={primaryAction}>{isAr ? "إعادة المحاولة" : "Réessayer"}</button>
            </form>
          ) : (
            <Link href="/" className={primaryAction}>{isAr ? "العودة إلى المتجر" : "Retour à la boutique"}</Link>
          )}
          <a className="rounded-xl border border-[#4B9393]/35 px-5 py-3 text-sm font-bold hover:bg-[#FAF8F5]"
            href={whatsAppLink(CONFIRMATION_STORE_PHONE, supportMessage)} target="_blank" rel="noopener noreferrer">
            {isAr ? "مساعدة عبر واتساب" : "Assistance WhatsApp"}
          </a>
        </div>
      </main>
    </div>
  );
}
