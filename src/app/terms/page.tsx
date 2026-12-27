"use client";

import Link from "next/link";
import { useTefLookLanguage } from "@/lib/teflook-language";

export default function ReviewTermsPage() {
  const { locale, direction } = useTefLookLanguage();
  const isAr = locale === "ar";
  return (
    <main lang={locale} dir={direction} className="mx-auto max-w-2xl space-y-5 px-5 py-14 text-[#1A3C34]">
      <h1 className="font-display text-3xl font-bold text-[#2E6F65]">
        {isAr ? "شروط نشر التقييمات" : "Conditions de publication des avis"}
      </h1>
      <p>{isAr
        ? "شارك تجربتك مع المنتج، وأرفق فقط الصور التي يحق لك نشرها. تجنّب إدراج بيانات شخصية في التعليق أو الصور."
        : "Partagez votre expérience avec le produit et joignez uniquement les photos que vous avez le droit de publier. Évitez d’inclure des données personnelles dans votre commentaire ou vos photos."}</p>
      <p>{isAr
        ? "بإرسال التقييم، تسمح لـ TefLook بعرض اسم العرض والتقييم والتعليق والصور المرفقة على صفحة المنتج. لن يُعرض بريدك الإلكتروني."
        : "En envoyant votre avis, vous autorisez TefLook à afficher votre nom d’auteur, votre note, votre commentaire et vos photos sur la fiche du produit. Votre e-mail reste privé."}</p>
      <p>{isAr
        ? "يمكن لـ TefLook إخفاء التقييمات المسيئة أو المزعجة أو غير المتعلقة بالمنتج."
        : "TefLook peut masquer les avis abusifs, indésirables ou sans rapport avec le produit."}</p>
      <Link href="/privacy" className="inline-block font-semibold text-[#2E6F65] underline underline-offset-2">
        {isAr ? "سياسة الخصوصية" : "Politique de confidentialité"}
      </Link>
    </main>
  );
}
