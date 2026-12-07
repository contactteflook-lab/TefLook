import { unstable_cache, revalidatePath, revalidateTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { DEFAULT_PILLAR_CATEGORIES, normalizeProductAgeRanges, normalizeProductCategoryIds, normalizeProductCategorySlugs, normalizeProductImages, type AdminCategory, type AdminProduct } from "@/lib/cod-service";
import { mapDbRowToAdminCategory } from "@/lib/categories-service";
import { resolveChildStoreCategory } from "@/lib/teflook-categories";
import {
  DEFAULT_INSTAGRAM_URL,
  DEFAULT_SITE_SETTINGS,
  normalizeShippingSettings,
  type SiteSettings,
  type WhatsAppPosition,
} from "@/lib/site-settings";

import {
  DEFAULT_TRACKING_PIXELS,
  normalizeTrackingPixelsConfig,
  type TrackingPixelsConfig,
} from "@/lib/tracking-pixels";
import { hydrateBundleRow, type ProductBundle } from "@/lib/bundles";

export const CACHE_TAGS = {
  products: "products",
  categories: "categories",
  faqs: "faqs",
  settings: "settings",
  reviews: "reviews",
  upsells: "upsells",
  bundles: "bundles",
  pixels: "pixels",
} as const;

export const STOREFRONT_REVALIDATE_SECONDS = 300; // 5 minutes

export const PUBLIC_CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
};

export const NO_STORE_HEADERS = {
  "Cache-Control":
    "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  "https://ivyavsllykqiimnkteon.supabase.co";
const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "sb_publishable_IkjoHS4mwYG9qEXkBWy8Xg_jw3TI_AF";

function getStatelessSupabaseClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || supabaseAnonKey;
  return createClient(supabaseUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function revalidateStorefrontTag(tag: string) {
  try {
    revalidateTag(tag, { expire: 0 });
  } catch {
    // ignore tag invalidation issues outside standard request context
  }
}

export function revalidateAllCatalogPaths() {
  try {
    revalidatePath("/", "layout");
    revalidatePath("/");
    revalidatePath("/collections");
    revalidatePath("/nos-collections");
    revalidatePath("/collections/[slug]", "page");
    revalidatePath("/product/[handle]", "page");
    revalidatePath("/bundles");
    revalidatePath("/bundles/[slug]", "page");
  } catch {
    // ignore path invalidation errors
  }
}

const LEAN_PRODUCT_COLUMNS =
  "id, handle, slug, title, name, title_ar, description, description_ar, price, price_mad, old_price, old_price_mad, compare_at_price, compare_at_price_mad, category, category_slug, category_slugs, category_name, category_name_ar, category_id, category_ids, age_bracket, age_ranges, age_range, skills, features, images, image, image_url, sku, reference, material, origin, variants, in_stock, is_active, stock_quantity, rating, reviews_count, created_at";

const LEAN_PRODUCT_COLUMNS_FALLBACK =
  "id, handle, title, name, description, price, price_mad, old_price, old_price_mad, category, category_slug, category_name, category_id, age_bracket, age_ranges, age_range, skills, features, images, image, sku, reference, material, origin, variants, in_stock, is_active, stock_quantity, created_at";

function parseStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof raw === "string" && raw.trim().length > 0) {
    return raw
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

function mapLeanRowToAdminProduct(row: Record<string, any>): AdminProduct {
  const images = normalizeProductImages(row);
  const id = String(row.id);
  const title = row.title || row.name || "Produit TefLook";
  const priceMad = Number(row.price_mad ?? row.price ?? row.priceMad ?? 0);
  const oldPriceMad =
    row.old_price_mad != null
      ? Number(row.old_price_mad)
      : row.compare_at_price_mad != null
      ? Number(row.compare_at_price_mad)
      : row.compare_at_price != null
      ? Number(row.compare_at_price)
      : row.old_price != null
      ? Number(row.old_price)
      : undefined;

  const rawSlugs = normalizeProductCategorySlugs(row);
  const categorySlugs =
    rawSlugs.length > 0 ? rawSlugs : ["discipline-gestion-de-soi"];
  const categoryIds = normalizeProductCategoryIds(row);
  const categorySlug =
    row.category_slug || row.category || categorySlugs[0];
  const categoryName =
    row.category_name || categorySlug.replace(/-/g, " ");
  const rawAgeRanges = normalizeProductAgeRanges(row);
  const ageRanges = rawAgeRanges.length > 0 ? rawAgeRanges : ["7 - 10 ans"];

  return {
    id,
    title,
    handle: row.handle || row.slug || id,
    categorySlug,
    categorySlugs,
    categoryId: typeof row.category_id === "string" ? row.category_id : categoryIds[0] || null,
    categoryIds,
    categoryName,
    priceMad,
    oldPriceMad,
    costPrice: 0, // stripped from public cache
    inStock: row.in_stock ?? true,
    isActive: row.is_active !== false,
    stockQuantity:
      row.stock_quantity != null
        ? Number(row.stock_quantity)
        : row.in_stock === false
        ? 0
        : 25,
    variants: Array.isArray(row.variants) ? row.variants : [],
    ageBracket: ageRanges[0] || "7 - 10 ans",
    ageRanges,
    age_ranges: ageRanges,
    ageRange: row.age_range || ageRanges.join(", "),
    createdAt: row.created_at,
    skills: parseStringArray(row.skills),
    sku: row.sku || row.reference || id,
    reference:
      row.reference ||
      row.sku ||
      `Référence ${id.replace(/[^0-9]/g, "").slice(-5) || "67907"}`,
    images,
    description: row.description || "",
    material: row.material,
    origin: row.origin,
    title_ar: row.title_ar || row.name_ar,
    description_ar: row.description_ar,
    categoryName_ar: row.category_name_ar,
    features: parseStringArray(row.features),
    rating: row.rating != null ? Number(row.rating) : 0,
    reviewsCount:
      row.reviews_count != null ? Number(row.reviews_count) : 0,
  };
}

export const getCachedPublicProductsData = unstable_cache(
  async (): Promise<AdminProduct[]> => {
    const client = getStatelessSupabaseClient();

    let prodRes = await client
      .from("products")
      .select(LEAN_PRODUCT_COLUMNS)
      .neq("is_active", false)
      .order("created_at", { ascending: false });

    if (prodRes.error && (prodRes.error.code === "42703" || prodRes.error.code === "PGRST204")) {
      prodRes = (await client
        .from("products")
        .select(LEAN_PRODUCT_COLUMNS_FALLBACK)
        .order("created_at", { ascending: false })) as typeof prodRes;
    }

    if (prodRes.error || !Array.isArray(prodRes.data)) {
      return [];
    }

    // Fetch only light review rating fields to aggregate star ratings without pulling heavy review media
    let reviewsRes = await client
      .from("product_reviews")
      .select("product_id, product_handle, rating, is_active")
      .neq("is_active", false);

    if (reviewsRes.error && (reviewsRes.error.code === "42703" || reviewsRes.error.code === "PGRST204")) {
      reviewsRes = (await client
        .from("product_reviews")
        .select("product_id, product_handle, rating")) as typeof reviewsRes;
    }

    const statsMap = new Map<string, { count: number; sum: number }>();
    if (!reviewsRes.error && Array.isArray(reviewsRes.data)) {
      for (const r of reviewsRes.data) {
        if ((r as { is_active?: boolean }).is_active === false) continue;
        const ratingVal = Number(r.rating) || 5;
        const pid = r.product_id ? String(r.product_id).trim().toLowerCase() : "";
        const ph = r.product_handle
          ? String(r.product_handle).trim().toLowerCase()
          : "";
        if (pid) {
          const cur = statsMap.get(pid) || { count: 0, sum: 0 };
          statsMap.set(pid, { count: cur.count + 1, sum: cur.sum + ratingVal });
        }
        if (ph && ph !== pid) {
          const cur = statsMap.get(ph) || { count: 0, sum: 0 };
          statsMap.set(ph, { count: cur.count + 1, sum: cur.sum + ratingVal });
        }
      }
    }

    return prodRes.data
      .filter((row: Record<string, any>) => row.is_active !== false)
      .map((row: Record<string, any>) => {
        const mapped = mapLeanRowToAdminProduct(row);
        const stats =
          statsMap.get(mapped.id.trim().toLowerCase()) ||
          (mapped.handle
            ? statsMap.get(mapped.handle.trim().toLowerCase())
            : undefined);
        return {
          ...mapped,
          rating:
            stats && stats.count > 0
              ? Number((stats.sum / stats.count).toFixed(1))
              : 0,
          reviewsCount: stats ? stats.count : 0,
        };
      });
  },
  ["public-products-v1"],
  {
    revalidate: STOREFRONT_REVALIDATE_SECONDS,
    tags: [CACHE_TAGS.products, CACHE_TAGS.reviews],
  }
);

export const getCachedPublicCategoriesData = unstable_cache(
  async (): Promise<AdminCategory[]> => {
    const client = getStatelessSupabaseClient();

    let catRes = await client
      .from("categories")
      .select(
        "id, pillar_key, slug, name, name_ar, subtitle, description, icon_name, icon_url, badge_color, image_url, item_count, sort_order, is_active, created_at"
      )
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });

    if (catRes.error && (catRes.error.code === "42703" || catRes.error.code === "PGRST204")) {
      catRes = (await client
        .from("categories")
        .select("*")
        .order("created_at", { ascending: true })) as typeof catRes;
    }

    let prodCountRes = await client
      .from("products")
      .select("category_slug, category, category_slugs, is_active")
      .neq("is_active", false);

    if (
      prodCountRes.error &&
      (prodCountRes.error.code === "42703" || prodCountRes.error.code === "PGRST204")
    ) {
      prodCountRes = (await client
        .from("products")
        .select("category_slug, category, is_active")) as typeof prodCountRes;
    }

    const countsMap = new Map<string, number>();
    if (!prodCountRes.error && Array.isArray(prodCountRes.data)) {
      for (const row of prodCountRes.data) {
        if (row.is_active === false) continue;
        const rawSlugs = new Set<string>();
        const primary = String(row.category_slug || row.category || "").trim();
        if (primary) rawSlugs.add(primary);
        const multi = (row as { category_slugs?: unknown }).category_slugs;
        if (Array.isArray(multi)) {
          for (const s of multi) {
            const clean = String(s || "").trim();
            if (clean) rawSlugs.add(clean);
          }
        }
        const counted = new Set<string>();
        for (const slugVal of rawSlugs) {
          counted.add(slugVal);
          const pillar = resolveChildStoreCategory(slugVal);
          if (pillar) counted.add(pillar);
        }
        for (const k of counted) {
          countsMap.set(k, (countsMap.get(k) || 0) + 1);
        }
      }
    }

    if (catRes.error || !Array.isArray(catRes.data) || catRes.data.length === 0) {
      return DEFAULT_PILLAR_CATEGORIES.map((d) => {
        const key = resolveChildStoreCategory(d.pillarKey || d.slug);
        const count =
          (key && countsMap.get(key)) ?? countsMap.get(d.slug) ?? d.itemCount;
        return { ...d, itemCount: count };
      });
    }

    const seen = new Set<string>();
    const result: AdminCategory[] = [];
    for (const row of catRes.data) {
      const mapped = mapDbRowToAdminCategory(row, countsMap);
      const key =
        resolveChildStoreCategory(mapped.pillarKey || mapped.slug || mapped.name) ||
        mapped.slug;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(mapped);
    }

    return result;
  },
  ["public-categories-v1"],
  {
    revalidate: STOREFRONT_REVALIDATE_SECONDS,
    tags: [CACHE_TAGS.categories, CACHE_TAGS.products],
  }
);

export const getCachedPublicFaqsData = unstable_cache(
  async (): Promise<Record<string, any>[]> => {
    const client = getStatelessSupabaseClient();
    const { data, error } = await client
      .from("faqs")
      .select(
        "id, scope, product_id, question_fr, question_ar, answer_fr, answer_ar, show_whatsapp_cta, display_order, is_active, created_at"
      )
      .eq("is_active", true)
      .order("display_order", { ascending: true })
      .order("created_at", { ascending: true });

    if (error || !Array.isArray(data)) {
      return [];
    }
    return data;
  },
  ["public-faqs-v1"],
  {
    revalidate: STOREFRONT_REVALIDATE_SECONDS,
    tags: [CACHE_TAGS.faqs],
  }
);

export const getCachedPublicSettingsData = unstable_cache(
  async (): Promise<SiteSettings> => {
    const client = getStatelessSupabaseClient();
    const { data, error } = await client
      .from("site_settings")
      .select(
        "id, whatsapp_phone, whatsapp_enabled, whatsapp_position, instagram_url, shipping_settings, updated_at"
      )
      .eq("id", "default")
      .maybeSingle();

    if (error || !data) {
      return DEFAULT_SITE_SETTINGS;
    }

    const pos: WhatsAppPosition = data.whatsapp_position === "left" ? "left" : "right";

    return {
      whatsapp_phone:
        typeof data.whatsapp_phone === "string" && data.whatsapp_phone.trim().length > 0
          ? data.whatsapp_phone.trim()
          : DEFAULT_SITE_SETTINGS.whatsapp_phone,
      whatsapp_enabled: data.whatsapp_enabled !== false,
      whatsapp_position: pos,
      instagram_url:
        typeof data.instagram_url === "string"
          ? data.instagram_url.trim()
          : DEFAULT_INSTAGRAM_URL,
      shipping_settings: normalizeShippingSettings(data.shipping_settings),
      updated_at: data.updated_at,
    };
  },
  ["public-settings-v1"],
  {
    revalidate: STOREFRONT_REVALIDATE_SECONDS,
    tags: [CACHE_TAGS.settings],
  }
);

export const getCachedPublicReviewsData = unstable_cache(
  async (): Promise<Record<string, any>[]> => {
    const client = getStatelessSupabaseClient();
    let res = await client
      .from("product_reviews")
      .select(
        "id, product_id, product_handle, author_name, author_role, rating, comment, comment_ar, image_url, images, verified, is_active, created_at"
      )
      .neq("is_active", false)
      .order("created_at", { ascending: false });

    if (res.error && (res.error.code === "42703" || res.error.code === "PGRST204")) {
      res = (await client
        .from("product_reviews")
        .select(
          "id, product_id, product_handle, author_name, author_role, rating, comment, image_url, images, verified, created_at"
        )
        .order("created_at", { ascending: false })) as typeof res;
    }

    if (res.error || !Array.isArray(res.data)) {
      return [];
    }
    return res.data.filter((r: any) => r.is_active !== false);
  },
  ["public-reviews-v1"],
  {
    revalidate: STOREFRONT_REVALIDATE_SECONDS,
    tags: [CACHE_TAGS.reviews],
  }
);

export const getCachedTrackingPixelsData = unstable_cache(
  async (): Promise<TrackingPixelsConfig> => {
    const client = getStatelessSupabaseClient();
    const { data, error } = await client
      .from("site_settings")
      .select("tracking_pixels, updated_at")
      .eq("id", "default")
      .maybeSingle();

    if (error || !data || !data.tracking_pixels) {
      return DEFAULT_TRACKING_PIXELS;
    }

    return normalizeTrackingPixelsConfig(
      {
        ...(data.tracking_pixels as Record<string, unknown>),
        updated_at: data.updated_at,
      },
      { stripSecrets: true }
    );
  },
  ["public-tracking-pixels-v1"],
  {
    revalidate: STOREFRONT_REVALIDATE_SECONDS,
    tags: [CACHE_TAGS.pixels],
  }
);

export const getCachedPublicBundlesData = unstable_cache(
  async (): Promise<ProductBundle[]> => {
    const client = getStatelessSupabaseClient();
    const [{ data, error }, products] = await Promise.all([
      client
        .from("product_bundles")
        .select("*")
        .eq("is_active", true)
        .order("display_order", { ascending: true })
        .order("created_at", { ascending: false }),
      getCachedPublicProductsData(),
    ]);

    if (error || !Array.isArray(data)) {
      return [];
    }

    const productsById = new Map<string, AdminProduct>();
    for (const p of products) {
      productsById.set(String(p.id), p);
    }

    return data.map((row) =>
      hydrateBundleRow(row, productsById, { stripCogs: true })
    );
  },
  ["public-bundles-v1"],
  {
    revalidate: STOREFRONT_REVALIDATE_SECONDS,
    tags: [CACHE_TAGS.bundles, CACHE_TAGS.products],
  }
);
