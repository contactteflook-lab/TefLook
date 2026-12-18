import { cache } from "react";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/admin-auth-server";
import { normalizeProductImages } from "@/lib/cod-service";
import {
  GUIDE_CARD_COLUMNS, GUIDE_PAGE_SIZE, GUIDE_SLUG_PATTERN,
  type Guide, type GuideAge, type GuideCard,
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

export async function getPublishedGuideCards(age: GuideAge | undefined, pillar: string | undefined, page: number) {
  const db = publicGuidesClient();
  if (!db) return { guides: [], hasNext: false };

  const offset = (page - 1) * GUIDE_PAGE_SIZE;
  let query = db.from("seo_guides").select(GUIDE_CARD_COLUMNS).eq("status", "published");
  if (age) query = query.contains("age_stages", [age]);
  if (pillar) query = query.eq("pillar_slug", pillar);

  const { data, error } = await query
    .order("published_at", { ascending: false, nullsFirst: false }).order("id")
    .range(offset, offset + GUIDE_PAGE_SIZE);
  if (error) handlePublicError(error);

  return {
    guides: (data ?? []).slice(0, GUIDE_PAGE_SIZE) as GuideCard[],
    hasNext: (data?.length ?? 0) > GUIDE_PAGE_SIZE,
  };
}

const PUBLIC_ARTICLE_COLUMNS = `${GUIDE_CARD_COLUMNS},quick_answer_fr,body_fr,faq_items,related_product_handles,updated_at`;
export type PublishedGuide = GuideCard & Pick<Guide, "quick_answer_fr" | "body_fr" | "faq_items" | "related_product_handles" | "updated_at">;

export const getPublishedGuide = cache(async (slug: string) => {
  if (slug.length > 120 || !GUIDE_SLUG_PATTERN.test(slug)) return null;
  const db = publicGuidesClient();
  if (!db) return null;

  const { data, error } = await db.from("seo_guides").select(PUBLIC_ARTICLE_COLUMNS)
    .eq("status", "published").eq("slug", slug).maybeSingle();
  if (error) handlePublicError(error);
  return data as PublishedGuide | null;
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
