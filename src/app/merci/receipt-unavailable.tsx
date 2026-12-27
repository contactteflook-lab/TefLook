"use client";

import Link from "next/link";
import { CONFIRMATION_STORE_PHONE, whatsAppLink } from "@/lib/order-confirmation";
import { useTefLookLanguage } from "@/lib/teflook-language";

const primaryAction = "inline-flex items-center justify-center rounded-lg bg-[#2E6F65] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#255A52] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2E6F65]";

export function ReceiptUnavailable({ lookupFailed = false }: { lookupFailed?: boolean }) {
  const { locale, direction } = useTefLookLanguage();
  const isAr = locale === "ar";
  const supportMessage = isAr
    ? "مرحباً تيفلوك، أحتاج مساعدة في العثور على وصل طلبي."
    : "Bonjour TefLook, j’ai besoin d’aide pour retrouver le récapitulatif de ma commande.";

  return (
    <div lang={locale} dir={direction} className="min-h-screen bg-[#FAF8F5] text-[#1A3C34] flex items-center justify-center px-4 py-16">
      <main className="w-full max-w-lg space-y-4 rounded-xl border border-[#DCEAE8] bg-white p-6 text-center shadow-[0_1px_2px_#1A3C3408] sm:p-8">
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
          <a className="rounded-lg border border-[#CFE3E0] px-5 py-3 text-sm font-semibold text-[#2E6F65] transition-colors hover:bg-[#F2F8F7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2E6F65]"
            href={whatsAppLink(CONFIRMATION_STORE_PHONE, supportMessage)} target="_blank" rel="noopener noreferrer">
            {isAr ? "مساعدة عبر واتساب" : "Assistance WhatsApp"}
          </a>
        </div>
      </main>
    </div>
  );
}
