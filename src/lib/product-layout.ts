export const sectionLabels = {
  announcement: "Barre d’annonce",
  gallery: "Hero et galerie",
  buy: "Zone d’achat",
  trust: "Gages de confiance",
  benefits: "Bénéfices",
  imageText: "Image et texte",
  comparison: "Tableau comparatif",
  video: "Vidéo / YouTube",
  rich: "Contenu riche",
  faq: "FAQ / Accordéon",
  reviews: "Avis clients",
  recommendations: "Produits recommandés",
  sticky: "Bouton mobile fixe",
} as const;

export type SectionType = keyof typeof sectionLabels;
export type LayoutLocale = "fr" | "ar";
export type LocalizedText = Record<LayoutLocale, string>;
export const defaultTrustBadges = {
  fr: ["Sans écran", "Livraison rapide", "Paiement à la livraison", "Qualité & retour garantis"],
  ar: ["بدون شاشة", "توصيل سريع", "الدفع عند الاستلام", "ضمان الجودة والاسترجاع"],
} as const;

export type Section = {
  id: string;
  type: SectionType;
  hidden: boolean;
  device: "all" | "desktop" | "mobile";
  align: "start" | "center" | "end";
  top: number;
  bottom: number;
  background: string;
  title: LocalizedText;
  body: LocalizedText;
  media: string;
  buy: {
    price: boolean; savings: boolean; stock: boolean; cod: boolean;
    cart: boolean; whatsapp: boolean; sheen: boolean;
    titleSize: number; titleSpacing: number;
  };
};

export const defaultTheme = {
  primary: "#2E6F65", accent: "#FCC846", cta: "#B84926",
  scale: 100, radius: 16, spacing: 16, shadow: 12,
};

export type ProductLayout = {
  version: 1;
  sections: Section[];
  theme: typeof defaultTheme;
  seo: { title: LocalizedText; description: LocalizedText };
};

export type LayoutProductFields = { slug: string; sku: string; stock: number; comparePrice: number | null };
export type LayoutDraft = { layout: ProductLayout; product: Partial<LayoutProductFields> };
export const MAX_LAYOUT_SECTIONS = 32;
export const SINGLETON_SECTIONS: SectionType[] = ["buy", "reviews", "sticky"];

export function newSection(type: SectionType): Section {
  return {
    id: crypto.randomUUID(), type, hidden: false, device: type === "sticky" ? "mobile" : "all",
    align: type === "announcement" ? "center" : "start",
    top: type === "announcement" ? 12 : 24, bottom: type === "announcement" ? 12 : 24,
    background: "", title: { fr: "", ar: "" },
    body: type === "trust"
      ? { fr: defaultTrustBadges.fr.join("\n"), ar: defaultTrustBadges.ar.join("\n") }
      : { fr: "", ar: "" },
    media: "",
    buy: { price: true, savings: true, stock: true, cod: true, cart: true, whatsapp: true,
      sheen: true, titleSize: 32, titleSpacing: 12 },
  };
}

export function newProductLayout(): ProductLayout {
  const types: SectionType[] = ["gallery", "buy", "trust", "benefits", "rich", "faq", "reviews", "recommendations", "sticky"];
  return {
    version: 1, sections: types.map(newSection), theme: { ...defaultTheme },
    seo: { title: { fr: "", ar: "" }, description: { fr: "", ar: "" } },
  };
}

export function layoutText(value: LocalizedText, locale: LayoutLocale) {
  return value[locale].trim() || (locale === "ar" ? value.fr.trim() : "");
}

export function layoutMediaUrl(value: string) {
  if (!value || /[\\\x00-\x20\x7f]/.test(value)) return "";
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  if (!URL.canParse(value)) return "";
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
}
