export interface ProductPackOffer {
  id: string;
  label: string;
  quantity: number;
  price_mad: number;
  compare_at_price_mad?: number | null;
  badge?: string;
  thumbnail_url?: string;
}

export interface ProductGuaranteeItem {
  icon: "truck" | "shield" | "sparkles" | "rotate" | "heart" | "check";
  label: string;
}

export interface ProductPageContent {
  packs: ProductPackOffer[];
  story_headline: string;
  story_intro: string;
  story_ideal_for: string;
  story_benefits: string[];
  showcase_image_url: string;
  showcase_features: string[];
  showcase_usage_tips: string;
  marquee_items: string[];
  spotlight_image_url: string;
  spotlight_headline: string;
  spotlight_description: string;
  spotlight_cta_label: string;
  spotlight_cta_href: string;
  guarantees: ProductGuaranteeItem[];
}

export const TEFLOOK_DEFAULT_MARQUEE: string[] = [
  "SANS ÉCRAN",
  "ÂGE 3–14 ANS",
  "AUTONOMIE",
  "CONFIANCE EN SOI",
  "LIVRAISON MAROC",
  "PAIEMENT À LA LIVRAISON",
];

export const TEFLOOK_DEFAULT_GUARANTEES: ProductGuaranteeItem[] = [
  { icon: "truck", label: "Livraison Express 24–48h partout au Maroc" },
  { icon: "shield", label: "Paiement en espèces à la livraison (COD)" },
  { icon: "sparkles", label: "100% sans écran • Outils pour les 3–14 ans" },
  { icon: "rotate", label: "Échange & support WhatsApp 7j/7" },
];

const VALID_GUARANTEE_ICONS = new Set<ProductGuaranteeItem["icon"]>([
  "truck",
  "shield",
  "sparkles",
  "rotate",
  "heart",
  "check",
]);

function cleanStr(v: unknown, maxLen = 2000): string {
  if (typeof v !== "string") return "";
  return v.trim().slice(0, maxLen);
}

function cleanImageUrl(v: unknown): string {
  const s = cleanStr(v, 1000);
  if (!s || s.toLowerCase().startsWith("data:image/")) return "";
  return s;
}

function cleanStringList(raw: unknown, maxItems = 12): string[] {
  if (!Array.isArray(raw)) {
    if (typeof raw === "string" && raw.trim()) {
      return raw
        .split(/\r?\n|;/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, maxItems);
    }
    return [];
  }
  return raw
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean)
    .slice(0, maxItems);
}

export function createEmptyProductPageContent(): ProductPageContent {
  return {
    packs: [],
    story_headline: "",
    story_intro: "",
    story_ideal_for: "",
    story_benefits: [],
    showcase_image_url: "",
    showcase_features: [],
    showcase_usage_tips: "",
    marquee_items: [...TEFLOOK_DEFAULT_MARQUEE],
    spotlight_image_url: "",
    spotlight_headline: "",
    spotlight_description: "",
    spotlight_cta_label: "",
    spotlight_cta_href: "#product-order-box",
    guarantees: TEFLOOK_DEFAULT_GUARANTEES.map((g) => ({ ...g })),
  };
}

export function normalizeProductPageContent(raw: unknown): ProductPageContent {
  if (!raw || typeof raw !== "object") {
    return createEmptyProductPageContent();
  }

  const obj = raw as Record<string, unknown>;

  const rawPacks = Array.isArray(obj.packs) ? obj.packs : [];
  const packs: ProductPackOffer[] = [];
  rawPacks.forEach((p, idx) => {
    if (!p || typeof p !== "object") return;
    const rec = p as Record<string, unknown>;
    const label = cleanStr(rec.label, 120);
    const priceMad = Number(rec.price_mad ?? 0);
    if (!label || !Number.isFinite(priceMad) || priceMad < 0) return;
    const compareRaw =
      rec.compare_at_price_mad !== null &&
      rec.compare_at_price_mad !== undefined &&
      rec.compare_at_price_mad !== ""
        ? Number(rec.compare_at_price_mad)
        : null;
    packs.push({
      id: cleanStr(rec.id, 64) || `pack-${idx + 1}`,
      label,
      quantity: Math.max(1, Math.round(Number(rec.quantity) || 1)),
      price_mad: Math.round(priceMad * 100) / 100,
      compare_at_price_mad:
        compareRaw !== null && Number.isFinite(compareRaw) && compareRaw > 0
          ? Math.round(compareRaw * 100) / 100
          : null,
      badge: cleanStr(rec.badge, 50) || undefined,
      thumbnail_url: cleanImageUrl(rec.thumbnail_url) || undefined,
    });
  });

  const marqueeRaw = cleanStringList(obj.marquee_items, 12).map((s) =>
    (/^ÂGE 5\s*[-–]\s*15 ANS$/i.test(s) ? "ÂGE 3–14 ANS" : s.toUpperCase())
  );

  const rawGuarantees = Array.isArray(obj.guarantees) ? obj.guarantees : [];
  const guarantees: ProductGuaranteeItem[] = rawGuarantees
    .map((g) => {
      if (!g || typeof g !== "object") return null;
      const rec = g as Record<string, unknown>;
      const label = cleanStr(rec.label, 140);
      if (!label) return null;
      const iconRaw = String(rec.icon || "check") as ProductGuaranteeItem["icon"];
      return {
        icon: VALID_GUARANTEE_ICONS.has(iconRaw) ? iconRaw : "check",
        label: /^100% sans écran • Matériaux sûrs 5\s*[-–]\s*15 ans$/i.test(label)
          ? "100% sans écran • Outils pour les 3–14 ans"
          : label,
      };
    })
    .filter((g): g is ProductGuaranteeItem => Boolean(g))
    .slice(0, 4);

  return {
    packs: packs.slice(0, 6),
    story_headline: cleanStr(obj.story_headline, 180),
    story_intro: cleanStr(obj.story_intro, 2500),
    story_ideal_for: cleanStr(obj.story_ideal_for, 350),
    story_benefits: cleanStringList(obj.story_benefits, 8),
    showcase_image_url: cleanImageUrl(obj.showcase_image_url),
    showcase_features: cleanStringList(obj.showcase_features, 10),
    showcase_usage_tips: cleanStr(obj.showcase_usage_tips, 1500),
    marquee_items:
      marqueeRaw.length > 0 ? marqueeRaw : [...TEFLOOK_DEFAULT_MARQUEE],
    spotlight_image_url: cleanImageUrl(obj.spotlight_image_url),
    spotlight_headline: cleanStr(obj.spotlight_headline, 180),
    spotlight_description: cleanStr(obj.spotlight_description, 1500),
    spotlight_cta_label: cleanStr(obj.spotlight_cta_label, 80),
    spotlight_cta_href:
      cleanStr(obj.spotlight_cta_href, 300) || "#product-order-box",
    guarantees:
      guarantees.length > 0
        ? guarantees
        : TEFLOOK_DEFAULT_GUARANTEES.map((g) => ({ ...g })),
  };
}
