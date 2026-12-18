export const GUIDE_AGES = ["3-5", "6-8", "9-14"] as const;
export type GuideAge = (typeof GUIDE_AGES)[number];
export type GuideSort = "newest" | "featured";
export const guideAgeLabel = (age: GuideAge) => `${age.replace("-", "–")} ans`;
export const GUIDE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type GuideFaq = { question: string; answer: string; question_ar?: string | null; answer_ar?: string | null };

export interface GuideFields {
  slug: string;
  status: "draft" | "published";
  is_recommended: boolean;
  title_fr: string;
  excerpt_fr: string;
  quick_answer_fr: string;
  body_fr: string;
  title_ar: string | null;
  excerpt_ar: string | null;
  quick_answer_ar: string | null;
  body_ar: string | null;
  cover_image_url: string | null;
  cover_image_alt: string | null;
  seo_title: string | null;
  seo_description: string | null;
  target_keyword: string;
  secondary_keywords: string[];
  age_stages: GuideAge[];
  pillar_slug: string | null;
  faq_items: GuideFaq[];
  related_product_handles: string[];
}

export interface Guide extends GuideFields {
  id: string;
  view_count: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export const GUIDE_CARD_COLUMNS = "slug,title_fr,title_ar,excerpt_fr,excerpt_ar,cover_image_url,cover_image_alt,age_stages,pillar_slug,published_at,is_recommended,view_count";
export type GuideCard = Pick<Guide, "slug" | "title_fr" | "title_ar" | "excerpt_fr" | "excerpt_ar" | "cover_image_url" | "cover_image_alt" | "age_stages" | "pillar_slug" | "published_at" | "is_recommended" | "view_count"> & {
  minutesFr: number;
  minutesAr: number;
};
export const GUIDE_ADMIN_COLUMNS = "id,slug,status,title_fr,target_keyword,age_stages,pillar_slug,updated_at,is_recommended,view_count";
export type GuideSummary = Pick<Guide, "id" | "slug" | "status" | "title_fr" | "target_keyword" | "age_stages" | "pillar_slug" | "updated_at" | "is_recommended" | "view_count">;
export const GUIDE_PRODUCT_LIMIT = 12;
export const GUIDE_FAQ_LIMIT = 12;
export const GUIDE_PAGE_SIZE = 24;

export function slugifyGuide(value: string) {
  return value.normalize("NFKD").toLowerCase().replace(/\p{Mark}/gu, "")
    .replace(/œ/g, "oe").replace(/æ/g, "ae").replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 120).replace(/-$/, "");
}

export function guidePath(slug: string) {
  return `/guides/${encodeURIComponent(slug)}`;
}

export function guidePageNumber(value: string | null | undefined) {
  return value && /^[1-9]\d{0,3}$/.test(value) ? Number(value) : 1;
}

export function guideImageUrl(value: string | null) {
  if (!value) return null;
  if (/^\/(?![\/\\])[^\\\s]*$/.test(value)) return value;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
