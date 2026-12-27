"use client";

import { useEffect, useState } from "react";
import { CODCheckoutModal } from "@/components/cart/CODCheckoutModal";
import { StoreCartSheet } from "@/components/cart/StoreCartSheet";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { useCartStore } from "@/lib/shopify-cart";
import { translations, useTefLookLanguage } from "@/lib/teflook-language";
import { cn } from "@/lib/utils";

const SITE_URL = "https://www.teflook.com";
const CONTACT_EMAIL = "contact.teflook@gmail.com";
const CNDP_URL =
  "https://www.cndp.ma/vos-droits-en-matiere-de-protection-des-donnees-a-caractere-personnel/";

const PRIVACY_COPY = {
  fr: {
    intro: "TefLook traite les données personnelles liées à votre utilisation de sa boutique en ligne, accessible à l’adresse",
    orders: {
      heading: "Commandes avec paiement à la livraison",
      body: "Lorsque vous passez une commande, nous recueillons votre nom, votre numéro de téléphone, votre ville et votre adresse de livraison, ainsi que les détails de votre commande. Ces données servent à confirmer et préparer la commande, organiser la livraison, encaisser le paiement à la réception et assurer le suivi après-vente. Nous transmettons au transporteur les informations nécessaires à la livraison et à l’encaissement.",
    },
    whatsapp: {
      heading: "Confirmations et assistance sur WhatsApp",
      body: "Nous utilisons l’API WhatsApp Cloud de Meta pour confirmer les commandes, envoyer des rappels et des mises à jour de livraison, et répondre aux demandes d’assistance. Meta traite les numéros de téléphone et les données des messages nécessaires à leur acheminement. TefLook conserve l’historique des échanges pour suivre les demandes. Lorsque l’assistance automatisée est activée, certains messages peuvent être traités par Google Gemini pour comprendre une demande de modification ou préparer une réponse. Notre équipe peut reprendre la conversation.",
    },
    cookies: {
      heading: "Cookies et mesure d’audience",
      body: "Nous utilisons des cookies et le stockage de votre navigateur pour faire fonctionner la boutique, mémoriser votre panier, votre langue et vos choix de cookies. Nos statistiques internes utilisent des identifiants de navigateur et de session et mesurent notamment les pages visitées, les sources de trafic et les étapes de commande. Des outils tiers de mesure d’audience ou de publicité peuvent aussi être utilisés lorsqu’ils sont activés. Vous pouvez gérer vos préférences de cookies depuis le lien « Gérer les cookies » en bas de page et effacer les données enregistrées depuis les paramètres de votre navigateur.",
    },
    reviews: {
      heading: "Avis sur les produits",
      body: "Le nom d’auteur, la note, le commentaire et les photos transmis avec un avis peuvent être affichés sur la fiche du produit. L’adresse e-mail facultative reste privée et peut servir à vous contacter au sujet de cet avis.",
    },
    retention: {
      heading: "Conservation des données",
      body: "Nous conservons les données pendant la durée nécessaire au traitement des commandes et des demandes d’assistance, ainsi qu’au respect de nos obligations légales et au règlement des litiges, le cas échéant.",
    },
    rights: {
      heading: "Vos droits selon la loi marocaine n° 09-08",
      body: "Vous pouvez demander l’accès à vos données personnelles, faire corriger ou mettre à jour des données inexactes ou incomplètes et demander leur suppression lorsque les conditions prévues par la loi sont remplies.",
      contact: "Pour exercer vos droits ou poser une question sur vos données, écrivez-nous à",
      verification: "Nous pouvons vous demander de justifier votre identité. Vous pouvez également vous adresser à la Commission nationale de contrôle de la protection des données à caractère personnel (CNDP).",
      cndpLink: "Vos droits auprès de la CNDP",
    },
  },
  ar: {
    intro: "تعالج تيفلوك البيانات الشخصية المرتبطة باستخدامكم لمتجرها الإلكتروني على العنوان",
    reviews: {
      heading: "تقييمات المنتجات",
      body: "قد يُعرض اسم صاحب التقييم والنجوم والتعليق والصور على صفحة المنتج. يبقى البريد الإلكتروني الاختياري خاصاً ويمكن استخدامه للتواصل معكم بشأن التقييم.",
    },
    orders: {
      heading: "الطلبات مع الدفع عند الاستلام",
      body: "عند تقديم طلب، نجمع اسمكم ورقم هاتفكم ومدينتكم وعنوان التوصيل، بالإضافة إلى تفاصيل الطلب. نستخدم هذه البيانات لتأكيد الطلب وتجهيزه وتنظيم توصيله وتحصيل المبلغ عند الاستلام ومتابعة خدمة ما بعد البيع. ونشارك مع شركة التوصيل المعلومات اللازمة للتسليم وتحصيل المبلغ.",
    },
    whatsapp: {
      heading: "تأكيد الطلبات وخدمة العملاء عبر واتساب",
      body: "نستخدم واجهة واتساب السحابية (WhatsApp Cloud API) من ميتا لتأكيد الطلبات وإرسال التذكيرات ومستجدات التوصيل والرد على طلبات الدعم. تعالج ميتا أرقام الهواتف وبيانات الرسائل اللازمة لإيصالها. وتحتفظ تيفلوك بسجل المحادثات لمتابعة الطلبات والاستفسارات. عند تفعيل الدعم الآلي، قد يعالج Google Gemini بعض الرسائل لفهم طلبات تعديل الطلبات أو إعداد الردود. ويمكن لفريقنا تولّي المحادثة.",
    },
    cookies: {
      heading: "ملفات تعريف الارتباط وقياس زيارات المتجر",
      body: "نستخدم ملفات تعريف الارتباط والتخزين في المتصفح لتشغيل المتجر وحفظ سلة التسوق واللغة وتفضيلات ملفات تعريف الارتباط. تستخدم إحصاءاتنا الداخلية معرّفات المتصفح والجلسة لقياس أمور مثل الصفحات التي تزورونها ومصادر الزيارات ومراحل إتمام الطلب. وقد تُستخدم أيضاً أدوات خارجية للتحليلات أو الإعلانات عند تفعيلها. يمكنكم إدارة تفضيلاتكم من خلال رابط «إدارة ملفات تعريف الارتباط» في أسفل الصفحة ومسح البيانات المخزّنة من إعدادات المتصفح.",
    },
    retention: {
      heading: "الاحتفاظ بالبيانات",
      body: "نحتفظ بالبيانات للمدة اللازمة لمعالجة الطلبات وطلبات الدعم والوفاء بالتزاماتنا القانونية وتسوية النزاعات عند الاقتضاء.",
    },
    rights: {
      heading: "حقوقكم بموجب القانون المغربي رقم 09-08",
      body: "يمكنكم طلب الاطلاع على بياناتكم الشخصية، وتصحيح البيانات غير الدقيقة أو الناقصة أو تحديثها، وطلب حذفها عند استيفاء الشروط التي ينص عليها القانون.",
      contact: "لممارسة حقوقكم أو طرح سؤال بشأن بياناتكم، راسلونا على",
      verification: "قد نطلب منكم إثبات هويتكم. ويمكنكم أيضاً التواصل مع اللجنة الوطنية لمراقبة حماية المعطيات ذات الطابع الشخصي.",
      cndpLink: "حقوقكم لدى اللجنة الوطنية لحماية المعطيات",
    },
  },
};

const linkClassName = "font-semibold text-[#1A3C34] underline underline-offset-4";

export function PrivacyPageView() {
  const { locale, direction, isMounted } = useTefLookLanguage();
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isCODModalOpen, setIsCODModalOpen] = useState(false);

  useEffect(() => {
    void useCartStore.persist.rehydrate();
  }, []);

  const currentLocale = isMounted ? locale : "fr";
  const currentDirection = isMounted ? direction : "ltr";
  const copy = PRIVACY_COPY[currentLocale];
  const isAr = currentLocale === "ar";
  const sectionHeading = cn(
    "font-display text-lg sm:text-xl font-bold text-[#1A3C34] mb-3.5",
    isAr && "font-sans"
  );

  return (
    <div
      lang={currentLocale}
      dir={currentDirection}
      className="min-h-screen flex flex-col bg-white text-[#3D524D]"
    >
      <Header onOpenCart={() => setIsCartOpen(true)} defaultSearchOpen={false} />

      <main className="flex-1 bg-white">
        <article
          aria-labelledby="privacy-page-heading"
          className={cn(
            "max-w-2xl mx-auto px-5 sm:px-6 pt-12 sm:pt-16 pb-20 text-[15px] sm:text-base leading-relaxed",
            isAr && "font-sans"
          )}
        >
          <h1
            id="privacy-page-heading"
            className={cn(
              "font-display text-3xl sm:text-4xl font-extrabold text-[#1A3C34] text-center mb-10",
              isAr && "font-sans"
            )}
          >
            {translations[currentLocale]["footer.privacy"]}
          </h1>

          <p>
            {copy.intro}{" "}
            <a href={SITE_URL} dir="ltr" className={linkClassName}>
              {SITE_URL}
            </a>
            .
          </p>

          {[copy.orders, copy.whatsapp, copy.reviews, copy.cookies, copy.retention].map((section) => (
            <section key={section.heading} className="mt-10">
              <h2 className={sectionHeading}>{section.heading}</h2>
              <p>{section.body}</p>
            </section>
          ))}

          <section className="mt-10">
            <h2 className={sectionHeading}>{copy.rights.heading}</h2>
            <div className="space-y-3">
              <p>{copy.rights.body}</p>
              <p>
                {copy.rights.contact}{" "}
                <a href={`mailto:${CONTACT_EMAIL}`} dir="ltr" className={linkClassName}>
                  {CONTACT_EMAIL}
                </a>
                .
              </p>
              <p>{copy.rights.verification}</p>
              <p>
                <a href={CNDP_URL} className={linkClassName}>
                  {copy.rights.cndpLink}
                </a>
              </p>
            </div>
          </section>
        </article>
      </main>

      <Footer />

      <StoreCartSheet
        open={isCartOpen}
        onOpenChange={setIsCartOpen}
        onOpenCODCheckout={() => setIsCODModalOpen(true)}
      />
      <CODCheckoutModal open={isCODModalOpen} onOpenChange={setIsCODModalOpen} />
    </div>
  );
}
