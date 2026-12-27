import { cache } from "react";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/admin-auth-server";
import { normalizeProductImages } from "@/lib/cod-service";
import { searchMatcher, type SearchSuggestion } from "@/lib/storefront-search";
import { guideBodyText, guideReadingMinutes } from "@/lib/guide-body";
import {
  guideImageUrl, guidePath, GUIDE_CARD_COLUMNS, GUIDE_SLUG_PATTERN,
  type Guide, type GuideAge, type GuideCard, type GuideSort,
} from "@/lib/guides";

function account3Client(key: string) {
  const url = process.env.GUIDES_SUPABASE_URL?.trim();
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function publicGuidesClient() {
  return account3Client(process.env.GUIDES_SUPABASE_ANON_KEY?.trim() ?? "");
}

export function adminGuidesClient() {
  return account3Client(process.env.GUIDES_SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "");
}

function handlePublicError(error: { code: string; message: string }) {
  if (error.code === "PGRST205" || error.code === "42P01") return;
  throw new Error(`Unable to read published guides (${error.code}): ${error.message}`);
}

const CARD_QUERY = `${GUIDE_CARD_COLUMNS},body_fr,body_ar`;
type CardRow = Omit<GuideCard, "minutesFr" | "minutesAr"> & Pick<Guide, "body_fr" | "body_ar">;

function readingTime({ body_fr, body_ar }: Pick<Guide, "body_fr" | "body_ar">) {
  return {
    minutesFr: guideReadingMinutes(body_fr),
    minutesAr: guideReadingMinutes(body_ar?.trim() || body_fr),
  };
}

function guideCard({ body_fr, body_ar, ...card }: CardRow): GuideCard {
  return { ...card, ...readingTime({ body_fr, body_ar }) };
}

export async function getPublishedGuideCards(
  age: GuideAge | undefined,
  pillar: string | undefined,
  sort: GuideSort,
  search = "",
  liveSearch?: { limit: number; signal: AbortSignal },
) {
  const db = publicGuidesClient();
  if (!db) return { guides: [], count: 0, hasPublished: false };

  const guides: GuideCard[] = [];
  const matches = searchMatcher(search, !liveSearch);
  let offset = 0;
  const batchSize = 100;
  let matching = 0;
  do {
    const columns = search ? `${CARD_QUERY},quick_answer_fr,quick_answer_ar,faq_items` : CARD_QUERY;
    let query = db.from("seo_guides").select(columns, offset === 0 ? { count: "exact" } : {}).eq("status", "published");
    if (age) query = query.contains("age_stages", [age]);
    if (pillar) query = query.eq("pillar_slug", pillar);
    if (sort === "featured") query = query.order("is_recommended", { ascending: false }).order("view_count", { ascending: false });
    if (liveSearch) query = query.abortSignal(liveSearch.signal);

    const { data, count, error } = await query
      .order("published_at", { ascending: false, nullsFirst: false }).order("id")
      .range(offset, offset + batchSize - 1);
    if (error && error.code !== "PGRST103") handlePublicError(error);
    matching = count ?? matching;
    if (!data?.length) break;
    const rows = data as unknown as (CardRow & Pick<Guide, "quick_answer_fr" | "quick_answer_ar" | "faq_items">)[];
    for (const row of rows) {
      const { quick_answer_fr, quick_answer_ar, faq_items, ...card } = row;
      if (!search || matches(card.title_fr, card.title_ar, card.excerpt_fr, card.excerpt_ar,
        guideBodyText(card.body_fr), guideBodyText(card.body_ar ?? ""), quick_answer_fr, quick_answer_ar,
        ...(faq_items ?? []).flatMap((faq) => [faq.question, faq.answer, faq.question_ar, faq.answer_ar]))) {
        guides.push(guideCard(card));
        if (liveSearch && guides.length >= liveSearch.limit) return { guides, hasPublished: true };
      }
    }
    offset += rows.length;
  } while (offset < matching);

  let hasPublished = guides.length > 0;
  if (!hasPublished && !liveSearch && (age || pillar || search)) {
    const { data, error } = await db.from("seo_guides").select("id").eq("status", "published").limit(1);
    if (error) handlePublicError(error);
    hasPublished = Boolean(data?.length);
  }
  return { guides, hasPublished };
}

export async function getPopularGuideCards() {
  const db = publicGuidesClient();
  if (!db) return [];
  const { data, error } = await db.from("seo_guides").select(CARD_QUERY).eq("status", "published")
    .order("view_count", { ascending: false }).order("published_at", { ascending: false, nullsFirst: false })
    .order("slug").limit(10).abortSignal(AbortSignal.timeout(3000));
  if (error) handlePublicError(error);
  return ((data ?? []) as unknown as CardRow[]).map(guideCard);
}

export async function getGuideSearchSuggestions(paths: string[]): Promise<SearchSuggestion[]> {
  const db = publicGuidesClient();
  if (!db) return [];
  const slugs = paths.filter((path) => path.startsWith("/guides/"))
    .map((path) => path.slice("/guides/".length)).filter((slug) => GUIDE_SLUG_PATTERN.test(slug));
  const query = () => db.from("seo_guides").select("slug,title_fr,title_ar,published_at,cover_image_url").eq("status", "published")
    .abortSignal(AbortSignal.timeout(2500));
  const [recent, visited] = await Promise.all([
    query().order("published_at", { ascending: false, nullsFirst: false }).order("slug").limit(3),
    slugs.length ? query().in("slug", slugs) : { data: [] },
  ]);
  const entries = [...(recent.data ?? []), ...(visited.data ?? [])];
  return [...new Map(entries.map((row) => [row.slug, row])).values()]
    .sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? "") || a.slug.localeCompare(b.slug))
    .map((row) => ({
      kind: "guide", href: guidePath(row.slug), title: row.title_fr, titleAr: row.title_ar,
      image: guideImageUrl(row.cover_image_url),
    }));
}

export async function getRecommendedGuideCards(currentSlug: string) {
  const db = publicGuidesClient();
  if (!db) return [];
  const query = () => db.from("seo_guides").select(CARD_QUERY).eq("status", "published");
  // Cards with the same pillar and age set receive the same personalization
  // score. Only their three strongest entries can make the final top three.
  const groups = new Map<string, CardRow[]>();
  const batchSize = 100;
  let afterSlug = "";
  for (;;) {
    const { data, error } = await query().neq("slug", currentSlug).gt("slug", afterSlug)
      .order("slug").limit(batchSize);
    if (error) {
      handlePublicError(error);
      break;
    }
    for (const row of data as unknown as CardRow[]) {
      const key = JSON.stringify([row.pillar_slug, [...row.age_stages].sort()]);
      const group = groups.get(key) ?? [];
      group.push(row);
      group.sort((a, b) => Number(b.is_recommended) - Number(a.is_recommended) ||
        b.view_count - a.view_count || (b.published_at ?? "").localeCompare(a.published_at ?? "") ||
        a.slug.localeCompare(b.slug));
      if (group.length > 3) group.pop();
      groups.set(key, group);
    }
    if (data.length < batchSize) break;
    afterSlug = data[data.length - 1].slug;
  }
  return Array.from(groups.values()).flat().map(guideCard);
}

export async function incrementGuideViews(slug: string) {
  try {
    const db = adminGuidesClient();
    const result = await db?.rpc("increment_seo_guide_views", { guide_slug: slug }).abortSignal(AbortSignal.timeout(3000));
    if (result?.error) console.warn("Guide view count", result.error.code);
  } catch (error) {
    console.warn("Guide view count", error);
  }
}

const PUBLIC_ARTICLE_COLUMNS = `${CARD_QUERY},quick_answer_fr,quick_answer_ar,faq_items,related_product_handles,updated_at,seo_title,seo_description`;
export type PublishedGuide = GuideCard & Pick<Guide, "quick_answer_fr" | "quick_answer_ar" | "body_fr" | "body_ar" | "faq_items" | "related_product_handles" | "updated_at" | "seo_title" | "seo_description">;

export const getPublishedGuide = cache(async (slug: string) => {
  if (slug.length > 120 || !GUIDE_SLUG_PATTERN.test(slug)) return null;
  const db = publicGuidesClient();
  if (!db) return null;

  const { data, error } = await db.from("seo_guides").select(PUBLIC_ARTICLE_COLUMNS)
    .eq("status", "published").eq("slug", slug).maybeSingle();
  if (error) handlePublicError(error);
  if (!data) return null;
  const guide = data as unknown as Omit<PublishedGuide, "minutesFr" | "minutesAr">;
  return { ...guide, ...readingTime(guide) };
});

export async function getPublishedGuideSitemapEntries() {
  const db = publicGuidesClient();
  const entries: { slug: string; updated_at: string }[] = [];
  if (!db) return entries;

  let after = "";
  for (;;) {
    let query = db.from("seo_guides").select("slug,updated_at").eq("status", "published");
    if (after) query = query.gt("slug", after);
    const { data, error } = await query.order("slug").limit(500);
    if (error) {
      handlePublicError(error);
      return [];
    }
    if (!data?.length) return entries;
    entries.push(...data);
    after = data[data.length - 1].slug;
  }
}

export async function getGuideCatalog(handles?: string[]) {
  const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const products: { handle: string; title: string; image: string | null; price: number }[] = [];
  let after: string | undefined;
  for (;;) {
    let query = db.from("products").select("id,handle,title,name,images,image,image_url,price,price_mad,is_active")
      .eq("is_active", true).not("handle", "is", null);
    if (handles) query = query.in("handle", handles);
    if (after) query = query.gt("id", after);
    const { data, error } = await query.order("id").limit(500);
    if (error) throw error;
    if (!data.length) return products;
    for (const row of data) {
      if (!row.handle || row.is_active !== true) continue;
      products.push({
        handle: row.handle,
        title: row.title || row.name || "Produit TefLook",
        image: normalizeProductImages(row)[0] ?? null,
        price: Number(row.price_mad ?? row.price ?? 0),
      });
    }
    if (handles) return products;
    after = data[data.length - 1].id;
  }
}
