import { useState, useEffect } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ChildStoreCategory } from "./teflook-categories";

export const CHILD_STORE_CATEGORY_MESSAGE_KEYS: Record<ChildStoreCategory, string> = {
  discipline: "category.discipline",
  emotionalIntelligence: "category.emotionalIntelligence",
  independence: "category.independence",
  confidence: "category.confidence",
  creativity: "category.creativity",
  criticalThinking: "category.criticalThinking",
};

export type Locale = "fr" | "ar";

export const translations: Record<Locale, Record<string, string>> = {
  fr: {
    "a11y.promises": "Nos promesses pour les familles",
    "announcement.one": "Grandir, jouer, s’épanouir ensemble",
    "announcement.two": "La curiosité se cultive chaque jour",
    "announcement.three": "De précieux moments parent-enfant",
    "announcement.four": "Choisir à hauteur d'enfant",
    "a11y.categories": "Navigation principale",
    "a11y.navigation": "Navigation principale",
    "nav.home": "Accueil",
    "nav.collections": "Collections",
    "nav.guides": "Guides",
    "nav.about": "À propos",
    "nav.contact": "Contact",
    "a11y.search": "Recherche dans la boutique",
    "search.placeholder": "Que cherchez-vous ?",
    "a11y.clearSearch": "Effacer la recherche",
    "a11y.openMenu": "Ouvrir le menu de navigation",
    "a11y.cart": "Panier",
    "hero.eyebrow": "À leurs côtés, chaque jour",
    "hero.title": "Grandir, jouer, s’épanouir ensemble.",
    "hero.description":
      "Des idées pour protéger les enfants, éveiller leur curiosité et nourrir le lien qui vous unit.",
    "hero.explore": "Explorer la sélection",
    "hero.family": "Pensé pour les familles",
    "hero.play": "Apprendre en jouant",
    "category.eyebrow": "Pour chaque petit pas",
    "category.heading": "Les accompagner en grandissant",
    "category.discipline": "Discipline & gestion de soi",
    "category.discipline.subtitle": "Maîtrise",
    "category.emotionalIntelligence": "Intelligence émotionnelle",
    "category.emotionalIntelligence.subtitle": "Empathie",
    "category.independence": "Autonomie & compétences de vie",
    "category.independence.subtitle": "Autonomie",
    "category.confidence": "Confiance & compétences sociales",
    "category.confidence.subtitle": "Social",
    "category.creativity": "Créativité & imagination",
    "category.creativity.subtitle": "Imagination",
    "category.criticalThinking": "Pensée critique & résolution de problèmes",
    "category.criticalThinking.subtitle": "Logique",
    "shop.eyebrow": "L’échoppe TefLook",
    "shop.heading": "Grandir à leurs côtés",
    "shop.searchResults": "Résultats de recherche pour",
    "shop.products": "produits",
    "shop.product": "produit",
    "shop.discover": "Découvrir",
    "shop.noProducts": "Aucun produit trouvé",
    "shop.empty":
      "La sélection pour les enfants et leurs parents se prépare. Donnez-nous le nom et le prix d’un produit à ajouter dans la conversation.",
    "shop.emptyCategory": "Aucun article ne correspond pour l'instant à cette catégorie.",
    "shop.reset": "Réinitialiser les filtres",
    "values.safety": "Protéger au quotidien",
    "values.safetyText":
      "Des essentiels pensés pour aider les familles à choisir selon leurs besoins.",
    "values.growth": "Éveiller leur curiosité",
    "values.growthText":
      "Le jeu, les histoires et les découvertes font grandir à petits pas.",
    "values.connection": "Cultiver votre complicité",
    "values.connectionText":
      "De nouvelles idées pour partager du temps et nourrir le lien parent-enfant.",
    "footer.tagline": "Grandir, ensemble.",
    "footer.description":
      "Des idées choisies pour les enfants qui grandissent et les familles qui les accompagnent.",
    "footer.shop": "La boutique",
    "footer.allProducts": "Tous les produits",
    "footer.values": "Grandir ensemble",
    "footer.brand": "TefLook",
    "footer.children": "Pour les enfants",
    "footer.families": "Pour les familles",
    "footer.help": "Besoin d'aide ? Écrivez-nous",
    "footer.privacy": "Politique de confidentialité",
    "footer.note": "À vos côtés, à chaque étape.",
    "notice.close": "Fermer la notification",
    "product.unavailable": "Cette variante est actuellement épuisée.",
    "product.addedPrefix": "Ajouté au panier : ",
    "product.add": "Ajouter au panier",
    "product.tabDescription": "Description",
    "product.tabDetails": "Détails du produit",
    "product.readMore": "Lire la suite ▾",
    "product.readLess": "Lire moins ▴",
    "product.recommendedAge": "Âge recommandé",
    "product.developedSkill": "Compétence développée",
    "product.categoryLabel": "Catégorie d'éveil",
    "product.reference": "Référence",
    "product.materials": "Matières & Sécurité",
    "product.shipping": "Expédition & Retours",
    "error.title": "Impossible de charger la boutique",
    "error.retry": "Réessayer",
    "cart.title": "Votre panier",
    "cart.countItem": "article",
    "cart.countItems": "articles",
    "cart.countPrefix": " choisis",
    "cart.emptyText": "Votre sélection pour le développement de l'enfant.",
    "cart.empty": "Votre panier est vide",
    "cart.keepShopping": "Découvrir nos trésors",
    "cart.subtotal": "Sous-total",
    "cart.shippingFee": "Livraison calculée lors de la finalisation de la commande.",
    "cart.updating": "Mise à jour...",
    "cart.checkout": "Commander maintenant",
    "cart.security": "Paiement sécurisé et service attentionné pour votre famille",
    "reviews.title": "Avis des parents & clients",
    "reviews.subtitle": "Avis vérifiés de familles et d'éducateurs",
    "reviews.write": "Écrire un avis",
    "reviews.verified": "Achat vérifié",
    "reviews.empty": "Soyez le premier à donner votre avis sur ce produit !",
    "reviews.emptySub": "Partagez votre expérience pour aider d'autres parents dans l'éveil de leurs enfants.",
    "reviews.recommended": "Recommandé par les familles",
    "reviews.stars": "étoiles",
    "reviews.star": "étoile",
    "reviews.basedOn": "Basé sur",
    "reviews.reviews": "avis",
    "reviews.review": "avis",
    "reviews.modalTitle": "Donner votre avis",
    "reviews.modalSubtitle": "Partagez votre retour d'expérience avec ce jeu ou outil",
    "reviews.ratingLabel": "Note globale",
    "reviews.nameLabel": "Votre prénom ou nom",
    "reviews.roleLabel": "Votre rôle (ex: Maman de 2 enfants, Papa, Éducatrice)",
    "reviews.commentLabel": "Votre avis détaillé",
    "reviews.commentPlaceholder": "Dites-nous comment votre enfant a réagi, ce qui vous a plu...",
    "reviews.submit": "Publier mon avis",
    "reviews.submitting": "Publication...",
    "reviews.success": "Merci ! Votre avis a été enregistré avec succès.",
    "reviews.cancel": "Annuler",
    "cookies.bannerTitle": "Respect de votre vie privée",
    "cookies.bannerText": "Chez TefLook, nous utilisons des cookies essentiels pour assurer le bon fonctionnement de votre panier et de votre commande. Avec votre accord, nous utilisons également des cookies optionnels pour mesurer l'audience et personnaliser votre expérience.",
    "cookies.bannerShortText": "Nous utilisons des cookies pour améliorer votre expérience et assurer le bon fonctionnement du panier sur TefLook.",
    "cookies.accept": "Accepter",
    "cookies.reject": "Refuser",
    "cookies.options": "Options",
    "cookies.acceptAll": "Tout accepter",
    "cookies.rejectOptional": "Refuser les optionnels",
    "cookies.customize": "Personnaliser",
    "cookies.manageLink": "Gérer les cookies",
    "cookies.modalTitle": "Préférences de confidentialité & cookies",
    "cookies.modalShortTitle": "Préférences cookies",
    "cookies.modalSubtitle": "Choisissez les catégories de cookies que vous souhaitez autoriser sur TefLook.",
    "cookies.modalShortSubtitle": "Choisissez les cookies que vous souhaitez autoriser.",
    "cookies.save": "Enregistrer mes choix",
    "cookies.essentialTitle": "Cookies essentiels",
    "cookies.essentialBadge": "Toujours actif",
    "cookies.essentialDesc": "Nécessaires au fonctionnement de la boutique, du panier d'achat, du paiement à la livraison (COD), de la sélection de langue et de la sécurité.",
    "cookies.preferencesTitle": "Cookies de préférences",
    "cookies.preferencesDesc": "Permettent de mémoriser vos choix (langue préférée, affichage personnalisé, derniers produits consultés) pour une navigation fluide.",
    "cookies.analyticsTitle": "Cookies analytiques & performance",
    "cookies.analyticsDesc": "Nous aident à comprendre comment les familles naviguent sur TefLook pour optimiser l'ergonomie et la vitesse du site de manière anonymisée.",
    "cookies.marketingTitle": "Cookies marketing & réseaux sociaux",
    "cookies.marketingDesc": "Permettent de mesurer l'efficacité de nos campagnes sur Meta (Facebook/Instagram), TikTok ou Google et d'éviter les publicités répétitives.",
  },
  ar: {
    "a11y.promises": "وعودنا لكل عائلة",
    "announcement.one": "نكبر، نلعب ونزدهر معاً",
    "announcement.two": "الفضول ينمو يوماً بعد يوم",
    "announcement.three": "لحظات ثمينة بين الوالدين والطفل",
    "announcement.four": "اختيارات تناسب عالم طفلك",
    "a11y.categories": "القائمة الرئيسية",
    "a11y.navigation": "القائمة الرئيسية",
    "nav.home": "الرئيسية",
    "nav.collections": "المجموعات",
    "nav.guides": "مقالات ونصائح",
    "nav.about": "من نحن",
    "nav.contact": "اتصل بنا",
    "a11y.search": "البحث في المتجر",
    "search.placeholder": "عن ماذا تبحث؟",
    "a11y.clearSearch": "مسح البحث",
    "a11y.openMenu": "فتح القائمة",
    "a11y.cart": "سلة المشتريات",
    "hero.eyebrow": "بجانبهم، كل يوم",
    "hero.title": "نكبر، نلعب، ونزدهر معاً.",
    "hero.description":
      "أفكار لحماية الأطفال، وإيقاظ فضولهم، وتغذية الرابط الذي يجمعكم.",
    "hero.explore": "استكشف التشكيلة",
    "hero.family": "مصمم للعائلات",
    "hero.play": "التعلم باللعب",
    "category.eyebrow": "لكل خطوة صغيرة",
    "category.heading": "نرافقهم في كل مرحلة نمو",
    "category.discipline": "الانضباط وإدارة الذات",
    "category.discipline.subtitle": "تحكم",
    "category.emotionalIntelligence": "الذكاء العاطفي",
    "category.emotionalIntelligence.subtitle": "تعاطف",
    "category.independence": "الاستقلالية والمهارات الحياتية",
    "category.independence.subtitle": "استقلالية",
    "category.confidence": "الثقة والمهارات الاجتماعية",
    "category.confidence.subtitle": "تواصل",
    "category.creativity": "الإبداع والخيال",
    "category.creativity.subtitle": "خيال",
    "category.criticalThinking": "التفكير النقدي وحل المشكلات",
    "category.criticalThinking.subtitle": "منطق",
    "shop.eyebrow": "متجر تيفلوك",
    "shop.heading": "نكبر بجانبهم",
    "shop.searchResults": "نتائج البحث عن",
    "shop.products": "منتجات",
    "shop.product": "منتج",
    "shop.discover": "اكتشف المزيد",
    "shop.noProducts": "لم يتم العثور على أي منتج",
    "shop.empty":
      "التشكيلة المخصصة للأطفال وأولياء أمورهم قيد التحضير. يمكنك تزويدنا باسم وسعر المنتج لإضافته.",
    "shop.emptyCategory": "لا توجد منتجات مطابقة لهذا القسم حالياً.",
    "shop.reset": "إعادة تعيين الفلاتر",
    "values.safety": "حماية يومية",
    "values.safetyText":
      "أساسيات مدروسة لمساعدة العائلات على الاختيار المناسب لأطفالهم.",
    "values.growth": "إيقاظ فضولهم",
    "values.growthText":
      "اللعب والقصص والاكتشافات تجعلهم يكبرون خطوة بخطوة في بيئة محبة.",
    "values.connection": "تعزيز الرابطة الأسرية",
    "values.connectionText":
      "أفكار جديدة لقضاء أوقات ممتعة وبناء جسور التواصل بين الآباء والأبناء.",
    "footer.tagline": "نكبر، معاً.",
    "footer.description":
      "أفكار منتقاة بعناية للأطفال الذين يكبرون وللعائلات التي ترافق مسيرتهم.",
    "footer.shop": "المتجر",
    "footer.allProducts": "جميع المنتجات",
    "footer.values": "نكبر معاً",
    "footer.brand": "تيفلوك",
    "footer.children": "للأطفال",
    "footer.families": "للعائلات",
    "footer.help": "هل تحتاج مساعدة؟ راسلنا",
    "footer.privacy": "سياسة الخصوصية",
    "footer.note": "بجانبكم في كل خطوة ومرحلة.",
    "notice.close": "إغلاق الإشعار",
    "product.unavailable": "هذا المنتج غير متوفر حالياً.",
    "product.addedPrefix": "تمت الإضافة إلى السلة: ",
    "product.add": "إضافة إلى السلة",
    "product.tabDescription": "الوصف",
    "product.tabDetails": "تفاصيل المنتج",
    "product.readMore": "اقرأ المزيد ▾",
    "product.readLess": "اقرأ أقل ▴",
    "product.recommendedAge": "العمر الموصى به",
    "product.developedSkill": "المهارة المطورة",
    "product.categoryLabel": "الفئة",
    "product.reference": "المرجع",
    "product.materials": "المواد والأمان",
    "product.shipping": "الشحن والإرجاع",
    "error.title": "تعذر تحميل المتجر",
    "error.retry": "إعادة المحاولة",
    "cart.title": "سلة المشتريات",
    "cart.countItem": "منتج",
    "cart.countItems": "منتجات",
    "cart.countPrefix": " محددة",
    "cart.emptyText": "مختاراتكم المخصصة لتطوير مهارات الطفل.",
    "cart.empty": "سلة المشتريات فارغة",
    "cart.keepShopping": "استكشف مختاراتنا",
    "cart.subtotal": "المجموع الفرعي",
    "cart.shippingFee": "يتم احتساب رسوم التوصيل عند إنهاء الطلب.",
    "cart.updating": "جاري التحديث...",
    "cart.checkout": "إتمام الطلب الآن",
    "cart.security": "دفع آمن وخدمة مهتمة براحة عائلتك في جميع أنحاء المغرب",
    "reviews.title": "آراء أولياء الأمور والعملاء",
    "reviews.subtitle": "تقييمات موثقة من العائلات والمربين",
    "reviews.write": "كتابة تقييم",
    "reviews.verified": "مشتري موثق",
    "reviews.empty": "كن أول من يشاركنا رأيه في هذا المنتج !",
    "reviews.emptySub": "شارك تجربتك لمساعدة أولياء الأمور الآخرين في تنمية مهارات أطفالهم.",
    "reviews.recommended": "يوصى به من قبل العائلات",
    "reviews.stars": "نجوم",
    "reviews.star": "نجمة",
    "reviews.basedOn": "بناءً على",
    "reviews.reviews": "تقييمات",
    "reviews.review": "تقييم",
    "reviews.modalTitle": "شاركنا رأيك في هذا المنتج",
    "reviews.modalSubtitle": "أخبرنا بتجربتك مع هذه اللعبة أو الأداة التعليمية",
    "reviews.ratingLabel": "التقييم العام",
    "reviews.nameLabel": "الاسم الكامل",
    "reviews.roleLabel": "صفتك (مثال: أم لطفلين، أب، مربية أطفال)",
    "reviews.commentLabel": "رأيك بالتفصيل",
    "reviews.commentPlaceholder": "أخبرنا كيف تفاعل طفلك، وما الذي نال إعجابك...",
    "reviews.submit": "نشر التقييم الآن",
    "reviews.submitting": "جاري النشر...",
    "reviews.success": "شكراً لك! تم تسجيل تقييمك بنجاح.",
    "reviews.cancel": "إلغاء",
    "cookies.bannerTitle": "احترام خصوصيتكم وملفات تعريف الارتباط",
    "cookies.bannerText": "في تيفلوك، نستخدم ملفات تعريف الارتباط الأساسية لضمان عمل السلة وإتمام الطلب بسلاسة. بموافقتكم، نستخدم أيضاً ملفات اختيارية لتحسين تجربتكم وقياس الأداء.",
    "cookies.bannerShortText": "نستخدم ملفات تعريف الارتباط لتحسين تجربتك وضمان عمل المتجر على TefLook.",
    "cookies.accept": "قبول",
    "cookies.reject": "رفض",
    "cookies.options": "خيارات",
    "cookies.acceptAll": "قبول الكل",
    "cookies.rejectOptional": "رفض الاختيارية",
    "cookies.customize": "تخصيص",
    "cookies.manageLink": "إدارة ملفات تعريف الارتباط",
    "cookies.modalTitle": "تفضيلات الخصوصية وملفات تعريف الارتباط",
    "cookies.modalShortTitle": "تفضيلات ملفات تعريف الارتباط",
    "cookies.modalSubtitle": "اختر فئات ملفات تعريف الارتباط التي ترغب في السماح بها على تيفلوك.",
    "cookies.modalShortSubtitle": "اختر ملفات تعريف الارتباط التي تريد تفعيلها.",
    "cookies.save": "حفظ الخيارات",
    "cookies.essentialTitle": "ملفات تعريف الارتباط الأساسية",
    "cookies.essentialBadge": "مفعل دائماً",
    "cookies.essentialDesc": "ضرورية لعمل سلة التسوق، وخيار الدفع عند الاستلام، واختيار اللغة وحماية أمان الموقع.",
    "cookies.preferencesTitle": "ملفات تعريف ارتباط التفضيلات",
    "cookies.preferencesDesc": "تتيح حفظ خياراتكم (اللغة المفضلة، العرض المخصص، المنتجات التي تم تصفحها مؤخراً) لتسهيل التصفح.",
    "cookies.analyticsTitle": "ملفات تعريف ارتباط التحليل والأداء",
    "cookies.analyticsDesc": "تساعدنا على فهم كيفية تصفح العائلات لموقع تيفلوك لتحسين تجربة الاستخدام وسرعة التصفح بشكل مجهول الهوية.",
    "cookies.marketingTitle": "ملفات تعريف الارتباط التسويقية",
    "cookies.marketingDesc": "تسمح بقياس فاعلية حملاتنا على منصات التواصل (ميتا، تيك توك، جوجل) وتجنب تكرار الإعلانات.",
  },
};

interface LanguageStore {
  locale: Locale;
  setLocale: (locale: Locale) => void;
}

export const useLanguageStore = create<LanguageStore>()(
  persist(
    (set) => ({
      locale: "fr",
      setLocale: (locale) => {
        const safeLocale: Locale = locale === "ar" ? "ar" : "fr";
        set({ locale: safeLocale });
        if (typeof document !== "undefined") {
          document.documentElement.lang = safeLocale;
          document.documentElement.dir = safeLocale === "ar" ? "rtl" : "ltr";
        }
      },
    }),
    {
      name: "teflook-locale",
      skipHydration: true,
    }
  )
);

export function useTefLookLanguage() {
  const [mounted, setMounted] = useState(false);
  const storeLocale = useLanguageStore((s) => s.locale);
  const setLocale = useLanguageStore((s) => s.setLocale);

  useEffect(() => {
    void useLanguageStore.persist.rehydrate();
    setMounted(true);
  }, []);

  // During SSR and initial client hydration pass, lock to "fr" (the SSR default)
  const locale: Locale = mounted ? storeLocale : "fr";
  const direction: "ltr" | "rtl" = locale === "ar" ? "rtl" : "ltr";

  useEffect(() => {
    if (mounted && typeof document !== "undefined") {
      document.documentElement.lang = locale;
      document.documentElement.dir = direction;
    }
  }, [mounted, locale, direction]);

  const t = (key: string): string => {
    return translations[locale]?.[key] ?? translations.fr[key] ?? key;
  };

  return {
    locale,
    direction,
    setLocale,
    t,
    isMounted: mounted,
  };
}
