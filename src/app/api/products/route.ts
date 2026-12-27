import { TEFLOOK_TARGET_AGE } from "@/lib/teflook-age-matrix";
import { after, NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { sendAdminPushNotification } from "@/lib/admin-push-server";
import { PRODUCTS, type ProductItem } from "@/data/teflookData";
import { PRODUCT_TRANSLATIONS_AR } from "@/lib/product-localization";
import {
  DEFAULT_PILLAR_CATEGORIES,
  normalizeProductAgeRanges,
  normalizeProductCategoryIds,
  normalizeProductCategorySlugs,
  normalizeProductImages,
  type AdminProduct,
} from "@/lib/cod-service";
import { ADMIN_PRODUCTS_PATH } from "@/lib/admin-config";
import { resolveChildStoreCategory } from "@/lib/teflook-categories";
import { ensureStorageUrlsForImages, offloadSingleImageToStorage } from "@/lib/storage-images";
import { getProductGalleryMedia, MAX_PRODUCT_MEDIA, type ProductMediaItem } from "@/lib/product-media";
import { cleanupProductContentMedia } from "@/lib/product-content-server";
import { normalizeProductPageContent } from "@/lib/product-page-content";
import {
  CACHE_TAGS,
  PUBLIC_CACHE_HEADERS,
  getCachedPublicProductsData,
  revalidateAllCatalogPaths,
  revalidateStorefrontTag,
} from "@/lib/storefront-cache";

export const runtime = "nodejs";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ivyavsllykqiimnkteon.supabase.co";
const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "sb_publishable_IkjoHS4mwYG9qEXkBWy8Xg_jw3TI_AF";

function getProductsReadClient() {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return createServiceRoleSupabaseClient();
  }
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getProductsWriteClient(req: NextRequest) {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return createServiceRoleSupabaseClient();
  }
  return createRouteSupabaseClient(req).supabase as unknown as ReturnType<
    typeof createServiceRoleSupabaseClient
  >;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseNullableNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : null;
}

function parseNonNegativeNumber(raw: unknown, fallback = 0): number {
  if (raw === null || raw === undefined || raw === "") return fallback;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : fallback;
}

function parseIntNonNegative(raw: unknown, fallback = 0): number {
  if (raw === null || raw === undefined || raw === "") return fallback;
  const num = Number(raw);
  return Number.isFinite(num) ? Math.max(0, Math.round(num)) : fallback;
}

function parseNullableUuid(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return UUID_REGEX.test(trimmed) ? trimmed : null;
}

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

function getDemoProducts(): AdminProduct[] {
  return PRODUCTS.map((p: ProductItem) => {
    const trAr = PRODUCT_TRANSLATIONS_AR[p.id];
    return {
      id: p.id,
      title: p.name,
      handle: p.id,
      categorySlug: p.categorySlug,
      categorySlugs: [p.categorySlug],
      categoryName: p.categoryName,
      categoryNames: [p.categoryName],
      priceMad: p.priceMad,
      oldPriceMad: p.oldPriceMad,
      costPrice: 0,
      inStock: p.inStock,
      isActive: true,
      stockQuantity: p.inStock ? 25 : 0,
      ageBracket: p.ageBracket,
      images:
        p.images && p.images.length > 0
          ? p.images
          : ["https://images.unsplash.com/photo-1515488042361-ee00e0ddd4e4?q=80&w=800&auto=format&fit=crop"],
      description: p.description,
      material: p.material,
      origin: p.origin,
      title_ar: trAr?.title,
      description_ar: trAr?.description,
      categoryName_ar: trAr?.categoryName,
      features: p.features,
      rating: 0,
      reviewsCount: 0,
    };
  });
}

function mapRowToAdminProduct(row: any): AdminProduct {
  const images = normalizeProductImages(row, Array.isArray(row.media) ? MAX_PRODUCT_MEDIA : undefined);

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
      : row.oldPriceMad != null
      ? Number(row.oldPriceMad)
      : undefined;

  const rawSlugs = normalizeProductCategorySlugs(row);
  const categorySlugs =
    rawSlugs.length > 0 ? rawSlugs : ["discipline-gestion-de-soi"];
  const categoryIds = normalizeProductCategoryIds(row);
  const categorySlug =
    row.category_slug || row.category || row.categorySlug || categorySlugs[0];
  const categoryName =
    row.category_name || row.categoryName || categorySlug.replace(/-/g, " ");
  const rawAgeRanges = normalizeProductAgeRanges(row);
  const ageRanges = rawAgeRanges.length > 0 ? rawAgeRanges : [TEFLOOK_TARGET_AGE.fr];
  const primaryAgeBracket = ageRanges[0] || TEFLOOK_TARGET_AGE.fr;

  return {
    id,
    title,
    handle: row.handle || row.slug || id,
    categorySlug,
    categorySlugs,
    categoryId: parseNullableUuid(row.category_id) || categoryIds[0] || null,
    categoryIds,
    categoryName,
    priceMad,
    oldPriceMad,
    costPrice: row.cost_price != null ? Number(row.cost_price) : 0,
    inStock: row.in_stock ?? row.inStock ?? true,
    isActive: row.is_active !== false,
    stockQuantity:
      row.stock_quantity != null
        ? Number(row.stock_quantity)
        : row.in_stock === false
        ? 0
        : 25,
    variants: Array.isArray(row.variants) ? row.variants : [],
    ageBracket: primaryAgeBracket,
    ageRanges,
    age_ranges: ageRanges,
    ageRange: row.age_range || row.ageRange || ageRanges.join(", "),
    createdAt: row.created_at || row.createdAt,
    skills: parseStringArray(row.skills),
    sku: row.sku || row.reference || id,
    reference:
      row.reference ||
      row.sku ||
      `Référence ${id.replace(/[^0-9]/g, "").slice(-5) || "67907"}`,
    images,
    media: Array.isArray(row.media) ? getProductGalleryMedia(row) : undefined,
    description: row.description || "",
    material: row.material,
    origin: row.origin,
    title_ar: row.title_ar || row.name_ar,
    description_ar: row.description_ar,
    categoryName_ar: row.category_name_ar,
    features: parseStringArray(row.features),
    rating: row.rating != null ? Number(row.rating) : 0,
    reviewsCount:
      row.reviews_count != null
        ? Number(row.reviews_count)
        : row.reviewsCount != null
        ? Number(row.reviewsCount)
        : 0,
    pageContent: normalizeProductPageContent(row.page_content),
    showStockBadge: Boolean(row.show_stock_badge ?? row.showStockBadge ?? false),
    whatsappOrderEnabled:
      (row.whatsapp_order_enabled ?? row.whatsappOrderEnabled) !== false,
  };
}

function publicProduct(product: AdminProduct) {
  const {
    id, title, handle, categorySlug, categorySlugs, categoryId, categoryIds,
    categoryName, priceMad, oldPriceMad, inStock, isActive, stockQuantity,
    ageBracket, ageRanges, ageRange, createdAt, skills, sku, reference, images, media,
    description, material, origin, title_ar, description_ar, categoryName_ar,
    features, rating, reviewsCount, showStockBadge, whatsappOrderEnabled,
  } = product;
  return {
    id, title, handle, categorySlug, categorySlugs, categoryId, categoryIds,
    categoryName, priceMad, oldPriceMad, inStock, isActive, stockQuantity,
    ageBracket, ageRanges, age_ranges: ageRanges, ageRange, createdAt, skills, sku, reference, images, media,
    description, material, origin, title_ar, description_ar, categoryName_ar,
    features, rating, reviewsCount, pageContent: normalizeProductPageContent(product.pageContent),
    showStockBadge: Boolean(showStockBadge),
    whatsappOrderEnabled: whatsappOrderEnabled !== false,
  };
}

function parseGallery(raw: unknown): ProductMediaItem[] | undefined {
  if (!Array.isArray(raw) || raw.length > MAX_PRODUCT_MEDIA) return;
  const media = getProductGalleryMedia({ media: raw });
  if (media.length !== raw.length || new Set(media.map(({ url }) => url)).size !== media.length) return;
  return media.map((item, position) => ({ ...item, position }));
}

function invalidGalleryResponse() {
  return NextResponse.json({
    error: `Galerie invalide. Ajoutez jusqu’à ${MAX_PRODUCT_MEDIA} médias distincts. Les vidéos doivent utiliser une URL HTTPS directe MP4 ou WebM.`,
  }, { status: 400, headers: NO_STORE_HEADERS });
}

async function galleryColumns(media: ProductMediaItem[], fileNameHint: string) {
  const storedMedia = await Promise.all(media.map(async (item) => {
    if (item.type !== "image" || !/^data:/i.test(item.url)) return item;
    const { url } = await offloadSingleImageToStorage(item.url, { fileNameHint, folder: "products" });
    return { ...item, url };
  }));
  const images = normalizeProductImages({ media: storedMedia }, MAX_PRODUCT_MEDIA);
  return { media: storedMedia, images, image: images[0] ?? "", image_url: images[0] ?? "" };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const handle = searchParams.get("handle");
    const id = searchParams.get("id");
    const category = searchParams.get("category");
    const includeInactive = searchParams.get("includeInactive") === "true";

    // Public catalog requests: serve from Next.js unstable_cache (5-min ISR) with Edge CDN headers
    if (!includeInactive) {
      const products = (await getCachedPublicProductsData())
        .filter((product) => product.isActive === true)
        .map(publicProduct);

      if (handle) {
        const normalizedHandle = handle.trim().toLowerCase();
        const found = products.find(
          (p) =>
            p.handle.toLowerCase() === normalizedHandle ||
            p.id.toLowerCase() === normalizedHandle
        );
        if (!found) {
          return NextResponse.json(
            { error: "Produit non trouvé" },
            { status: 404, headers: PUBLIC_CACHE_HEADERS }
          );
        }
        return NextResponse.json(found, { headers: PUBLIC_CACHE_HEADERS });
      }

      if (id) {
        const found = products.find((p) => p.id === id);
        if (!found) {
          return NextResponse.json(
            { error: "Produit non trouvé" },
            { status: 404, headers: PUBLIC_CACHE_HEADERS }
          );
        }
        return NextResponse.json(found, { headers: PUBLIC_CACHE_HEADERS });
      }

      if (category && category !== "all") {
        const requestedLower = category.trim().toLowerCase();
        const requestedCanonical = resolveChildStoreCategory(category);
        const filtered = products.filter((p) => {
          const slugCandidates = Array.from(
            new Set(
              [
                p.categorySlug,
                ...(Array.isArray(p.categorySlugs) ? p.categorySlugs : []),
                ...(Array.isArray(p.categoryIds) ? p.categoryIds : []),
              ].filter(Boolean)
            )
          );
          if (slugCandidates.some((s) => s.toLowerCase() === requestedLower)) {
            return true;
          }
          if (requestedCanonical) {
            if (
              slugCandidates.some((s) => resolveChildStoreCategory(s) === requestedCanonical)
            ) {
              return true;
            }
            return resolveChildStoreCategory(p.categoryName) === requestedCanonical;
          }
          return false;
        });
        return NextResponse.json(filtered, { headers: PUBLIC_CACHE_HEADERS });
      }

      return NextResponse.json(products, { headers: PUBLIC_CACHE_HEADERS });
    }

    const auth = await requireAdminApiAuth(req);
    if (!auth.authorized) return auth.response;
    if (!auth.isSuperAdmin && !auth.permissions.products.view) {
      return NextResponse.json({ error: "Permission insuffisante." }, { status: 403, headers: NO_STORE_HEADERS });
    }
    const readClient = getProductsReadClient();
    // Authenticated catalog management.
    const [productsRes, reviewsRes] = await Promise.all([
      readClient
        .from("products")
        .select("*")
        .order("created_at", { ascending: false }),
      readClient
        .from("product_reviews")
        .select("product_id, product_handle, rating, is_active"),
    ]);

    if (productsRes.error) {
      console.warn("Supabase GET /api/products error:", productsRes.error.message);
      return NextResponse.json([], { headers: NO_STORE_HEADERS });
    }

    const allReviews: any[] =
      !reviewsRes.error && Array.isArray(reviewsRes.data)
        ? reviewsRes.data.filter((r: any) => r.is_active !== false)
        : [];
    const reviewStatsMap = new Map<string, { count: number; sum: number }>();

    for (const r of allReviews) {
      const ratingVal = Number(r.rating) || 5;
      if (r.product_id) {
        const key = String(r.product_id).trim().toLowerCase();
        const curr = reviewStatsMap.get(key) || { count: 0, sum: 0 };
        reviewStatsMap.set(key, { count: curr.count + 1, sum: curr.sum + ratingVal });
      }
      if (r.product_handle) {
        const key = String(r.product_handle).trim().toLowerCase();
        if (key !== String(r.product_id || "").trim().toLowerCase()) {
          const curr = reviewStatsMap.get(key) || { count: 0, sum: 0 };
          reviewStatsMap.set(key, { count: curr.count + 1, sum: curr.sum + ratingVal });
        }
      }
    }

    let products: AdminProduct[] = (productsRes.data || []).map((row: any) => {
      const prod = mapRowToAdminProduct(row);
      const idKey = prod.id.trim().toLowerCase();
      const handleKey = (prod.handle || "").trim().toLowerCase();
      const stats =
        reviewStatsMap.get(idKey) || (handleKey ? reviewStatsMap.get(handleKey) : undefined);

      if (stats && stats.count > 0) {
        prod.reviewsCount = stats.count;
        prod.rating = Number((stats.sum / stats.count).toFixed(1));
      } else {
        prod.reviewsCount = 0;
        prod.rating = 0;
      }

      return prod;
    });

    if (!includeInactive) {
      products = products.filter((p) => p.isActive !== false);
    }

    if (handle) {
      const found = products.find(
        (p) =>
          p.handle.toLowerCase() === handle.toLowerCase() ||
          p.id.toLowerCase() === handle.toLowerCase()
      );
      if (!found) {
        return NextResponse.json({ error: "Produit non trouvé" }, { status: 404, headers: NO_STORE_HEADERS });
      }
      return NextResponse.json(found, { headers: NO_STORE_HEADERS });
    }

    if (id) {
      const found = products.find((p) => p.id === id);
      if (!found) {
        return NextResponse.json({ error: "Produit non trouvé" }, { status: 404, headers: NO_STORE_HEADERS });
      }
      return NextResponse.json(found, { headers: NO_STORE_HEADERS });
    }

    if (category && category !== "all") {
      const requestedLower = category.trim().toLowerCase();
      const requestedCanonical = resolveChildStoreCategory(category);
      const filtered = products.filter((p) => {
        const slugCandidates = Array.from(
          new Set([
            p.categorySlug,
            ...(Array.isArray(p.categorySlugs) ? p.categorySlugs : []),
            ...(Array.isArray(p.categoryIds) ? p.categoryIds : []),
          ].filter(Boolean))
        );
        if (slugCandidates.some((s) => s.toLowerCase() === requestedLower)) {
          return true;
        }
        if (requestedCanonical) {
          if (
            slugCandidates.some((s) => resolveChildStoreCategory(s) === requestedCanonical)
          ) {
            return true;
          }
          return resolveChildStoreCategory(p.categoryName) === requestedCanonical;
        }
        return false;
      });
      return NextResponse.json(filtered, { headers: NO_STORE_HEADERS });
    }

    return NextResponse.json(products, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error("GET /api/products error:", error);
    return NextResponse.json([], { headers: NO_STORE_HEADERS });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !auth.permissions.products.edit) {
    return NextResponse.json(
      { error: "Permission insuffisante pour modifier les produits." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Corps JSON invalide." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const media = parseGallery(body.media);
    if (body.media !== undefined && !media) return invalidGalleryResponse();

    const cleanTitle = typeof body.title === "string" ? body.title.trim() : "";
    const parsedPrice = parseNullableNumber(body.priceMad ?? body.price);
    if (!cleanTitle || parsedPrice === null) {
      return NextResponse.json(
        { error: "Le titre et un prix valide (>= 0 MAD) sont obligatoires." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const productId =
      typeof body.id === "string" && body.id.trim()
        ? body.id.trim()
        : `prod-custom-${Date.now()}`;
    const handleSlug =
      typeof body.handle === "string" && body.handle.trim()
        ? body.handle.trim()
        : typeof body.slug === "string" && body.slug.trim()
        ? body.slug.trim()
        : productId;
    const oldPriceMadNum = parseNullableNumber(
      body.oldPriceMad ?? body.compare_at_price ?? body.old_price_mad
    );
    const costPriceNum = parseNonNegativeNumber(body.costPrice ?? body.cost_price, 0);
    const stockQuantityNum = parseIntNonNegative(
      body.stockQuantity ?? body.stock_quantity,
      body.inStock === false ? 0 : 25
    );
    const inStockBool =
      body.stockQuantity !== undefined || body.stock_quantity !== undefined
        ? stockQuantityNum > 0
        : body.inStock !== false;
    const isActiveBool = body.isActive !== false && body.is_active !== false;

    const writeClient = getProductsWriteClient(req);

    // Resolve multi-category slugs & IDs cleanly against public.categories + default pillars
    const incomingSlugs = normalizeProductCategorySlugs(body);
    const incomingIds = normalizeProductCategoryIds(body);

    const { data: dbCategories } = await writeClient
      .from("categories")
      .select("id, slug, pillar_key, name");

    const catRows = Array.isArray(dbCategories) ? dbCategories : [];
    const byId = new Map<string, { id: string; slug: string; name: string }>();
    const bySlugOrPillar = new Map<string, { id: string; slug: string; name: string }>();

    for (const c of catRows) {
      const entry = {
        id: String(c.id || "").trim(),
        slug: String(c.slug || "").trim(),
        name: String(c.name || "").trim(),
      };
      if (entry.id) byId.set(entry.id.toLowerCase(), entry);
      if (entry.slug) bySlugOrPillar.set(entry.slug.toLowerCase(), entry);
      const pillar = resolveChildStoreCategory(String(c.pillar_key || c.slug || c.name || ""));
      if (pillar) bySlugOrPillar.set(pillar.toLowerCase(), entry);
    }

    const resolvedSlugs: string[] = [];
    const resolvedIds: string[] = [];
    const resolvedNames: string[] = [];

    const addResolved = (slugVal?: string, idVal?: string, fallbackName?: string) => {
      const cleanSlug = (slugVal || "").trim();
      const cleanId = (idVal || "").trim();
      if (cleanSlug && !resolvedSlugs.includes(cleanSlug)) {
        resolvedSlugs.push(cleanSlug);
      }
      if (cleanId && !resolvedIds.includes(cleanId)) {
        resolvedIds.push(cleanId);
      }
      const nameToUse =
        fallbackName ||
        DEFAULT_PILLAR_CATEGORIES.find(
          (d) =>
            d.slug === cleanSlug ||
            resolveChildStoreCategory(d.slug) === resolveChildStoreCategory(cleanSlug)
        )?.name ||
        cleanSlug.replace(/-/g, " ");
      if (nameToUse && !resolvedNames.includes(nameToUse)) {
        resolvedNames.push(nameToUse);
      }
    };

    for (const rawId of incomingIds) {
      const match = byId.get(rawId.toLowerCase());
      if (match) {
        addResolved(match.slug, match.id, match.name);
      } else {
        addResolved(undefined, rawId);
      }
    }

    for (const rawSlug of incomingSlugs) {
      const pillar = resolveChildStoreCategory(rawSlug);
      const match =
        bySlugOrPillar.get(rawSlug.toLowerCase()) ||
        (pillar ? bySlugOrPillar.get(pillar.toLowerCase()) : undefined);
      if (match) {
        addResolved(match.slug, match.id, match.name);
      } else {
        addResolved(rawSlug);
      }
    }

    if (resolvedSlugs.length === 0) {
      addResolved("discipline-gestion-de-soi", bySlugOrPillar.get("discipline-gestion-de-soi")?.id);
    }

    const categorySlug = resolvedSlugs[0] || "discipline-gestion-de-soi";
    const categoryName =
      typeof body.categoryName === "string" && body.categoryName.trim()
        ? body.categoryName.trim()
        : resolvedNames[0] || categorySlug.replace(/-/g, " ");
    const categoryId = parseNullableUuid(resolvedIds[0] ?? body.category_id ?? body.categoryId);

    let imageColumns: { images: string[]; image: string; image_url: string } | undefined;
    if (media) {
      imageColumns = await galleryColumns(media, handleSlug);
    } else if ([body.images, body.image, body.imageUrl, body.image_url].some((value) => value !== undefined)) {
      const { urls: images } = await ensureStorageUrlsForImages(normalizeProductImages(body), {
        fileNameHint: handleSlug,
        folder: "products",
      });
      imageColumns = { images, image: images[0] ?? "", image_url: images[0] ?? "" };
    }
    const parsedAgeRanges = normalizeProductAgeRanges(body);
    const ageRangesList = parsedAgeRanges.length > 0 ? parsedAgeRanges : [TEFLOOK_TARGET_AGE.fr];
    const primaryAgeBracket = ageRangesList[0] || TEFLOOK_TARGET_AGE.fr;
    const skillsArray = parseStringArray(body.skills);
    const featuresArray = parseStringArray(body.features);
    const skuClean =
      typeof body.sku === "string" && body.sku.trim()
        ? body.sku.trim()
        : typeof body.reference === "string" && body.reference.trim()
        ? body.reference.trim()
        : productId;

    const fullPayload: Record<string, unknown> = {
      id: productId,
      handle: handleSlug,
      slug: handleSlug,
      title: cleanTitle,
      name: cleanTitle,
      price: parsedPrice,
      price_mad: parsedPrice,
      old_price: oldPriceMadNum,
      old_price_mad: oldPriceMadNum,
      compare_at_price: oldPriceMadNum,
      compare_at_price_mad: oldPriceMadNum,
      cost_price: costPriceNum,
      category: categorySlug,
      category_slug: categorySlug,
      category_slugs: resolvedSlugs,
      category_name: categoryName,
      category_id: categoryId,
      category_ids: resolvedIds,
      ...imageColumns,
      description: typeof body.description === "string" ? body.description.trim() : "",
      in_stock: inStockBool,
      is_active: isActiveBool,
      stock_quantity: stockQuantityNum,
      variants: Array.isArray(body.variants) ? body.variants : [],
      features: featuresArray,
      age_bracket: primaryAgeBracket,
      age_ranges: ageRangesList,
      age_range:
        typeof body.ageRange === "string" && body.ageRange.trim()
          ? body.ageRange.trim()
          : ageRangesList.join(", "),
      skills: skillsArray,
      sku: skuClean,
      reference:
        typeof body.reference === "string" && body.reference.trim()
          ? body.reference.trim()
          : skuClean,
      ...(body.pageContent !== undefined || body.page_content !== undefined
        ? {
            page_content: normalizeProductPageContent(
              body.pageContent ?? body.page_content
            ),
          }
        : {}),
      show_stock_badge: Boolean(body.showStockBadge ?? body.show_stock_badge ?? false),
      whatsapp_order_enabled:
        (body.whatsappOrderEnabled ?? body.whatsapp_order_enabled) !== false,
      updated_at: new Date().toISOString(),
    };

    let { data, error } = await writeClient
      .from("products")
      .upsert(fullPayload, { onConflict: "id" })
      .select("*")
      .single();

    // Compatibility retry if optional/new columns (e.g. category_ids, category_slugs, slug, compare_at_price, category_id, image_url, page_content, show_stock_badge, whatsapp_order_enabled, updated_at) don't exist yet
    if (error && (error.code === "42703" || error.code === "PGRST204")) {
      console.warn("POST /api/products retrying without optional alias columns:", error.message);
      const {
        slug: _slug,
        compare_at_price: _cap,
        category_id: _cid,
        category_ids: _cids,
        category_slugs: _cslugs,
        image_url: _imgUrl,
        page_content: _pageContent,
        show_stock_badge: _showStockBadge,
        whatsapp_order_enabled: _whatsappOrderEnabled,
        updated_at: _upd,
        ...compatPayload
      } = fullPayload;
      const retry = await writeClient
        .from("products")
        .upsert(compatPayload, { onConflict: "id" })
        .select("*")
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data) {
      console.error("POST /api/products Supabase upsert error:", error);
      return NextResponse.json(
        {
          error:
            error?.message ||
            "Erreur Supabase lors de l'enregistrement du produit.",
        },
        {
          status: error?.code === "42501" ? 403 : 500,
          headers: NO_STORE_HEADERS,
        }
      );
    }

    const savedProduct = mapRowToAdminProduct(data);

    try {
      revalidateStorefrontTag(CACHE_TAGS.products);
      revalidateStorefrontTag(CACHE_TAGS.categories);
      revalidateStorefrontTag(CACHE_TAGS.upsells);
      revalidateAllCatalogPaths();
      revalidatePath(ADMIN_PRODUCTS_PATH);
      if (savedProduct.handle) {
        revalidatePath(`/product/${savedProduct.handle}`);
      }
    } catch (e) {
      console.warn("revalidatePath warning:", e);
    }

    await sendAdminPushNotification({
      eventType: "stock",
      title: `Alerte Stock • ${savedProduct.title}`,
      body:
        savedProduct.inStock === false
          ? "Statut : Rupture de stock • Catalogue TefLook"
          : `Produit mis à jour (${savedProduct.priceMad} MAD) • En stock`,
      icon: "https://teflook.com/logo-icon.png",
      badge: "https://teflook.com/logo-icon.png",
      url: "https://teflook.com/tl-k9x4m-control-7v2p/products",
      tag: `stock-${savedProduct.id}`,
      vibrate: [200, 100, 200],
      actions: [{ action: "view", title: "Voir le produit" }],
    }).catch((err) => console.error("Product stock push notification error:", err));

    return NextResponse.json(
      { success: true, product: savedProduct },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error("POST /api/products error:", error);
    return NextResponse.json(
      { error: "Erreur serveur lors de l'enregistrement du produit." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PUT(req: NextRequest) {
  return POST(req);
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !auth.permissions.products.edit) {
    return NextResponse.json(
      { error: "Permission insuffisante pour modifier les produits." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const rawItems: Record<string, any>[] = Array.isArray(body?.updates)
      ? body.updates
      : body?.id
      ? [body]
      : [];

    if (rawItems.length === 0) {
      return NextResponse.json(
        { error: "Aucune mise à jour fournie." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const galleries = rawItems.map((item) => parseGallery(item?.media));
    if (rawItems.some((item, index) => item?.media !== undefined && !galleries[index])) return invalidGalleryResponse();

    const writeClient = getProductsWriteClient(req);
    const updatedProducts: AdminProduct[] = [];

    for (const [index, item] of rawItems.entries()) {
      const id = typeof item?.id === "string" ? item.id.trim() : "";
      if (!id) continue;

      const patch: Record<string, unknown> = {};
      const media = galleries[index];
      if (media) Object.assign(patch, await galleryColumns(media, id));
      if (typeof item.title === "string" && item.title.trim()) {
        patch.title = item.title.trim();
        patch.name = patch.title;
      }
      if (item.priceMad !== undefined || item.price !== undefined) {
        const p = parseNullableNumber(item.priceMad ?? item.price);
        if (p === null) {
          return NextResponse.json(
            { error: "Prix de vente invalide." },
            { status: 400, headers: NO_STORE_HEADERS }
          );
        }
        patch.price = p;
        patch.price_mad = p;
      }
      if (item.oldPriceMad !== undefined || item.compare_at_price !== undefined) {
        const op = parseNullableNumber(item.oldPriceMad ?? item.compare_at_price);
        patch.old_price = op;
        patch.old_price_mad = op;
        patch.compare_at_price_mad = op;
      }
      if (item.costPrice !== undefined || item.cost_price !== undefined) {
        patch.cost_price = parseNonNegativeNumber(item.costPrice ?? item.cost_price, 0);
      }
      if (item.stockQuantity !== undefined || item.stock_quantity !== undefined) {
        const qty = parseIntNonNegative(item.stockQuantity ?? item.stock_quantity, 0);
        patch.stock_quantity = qty;
        patch.in_stock = qty > 0;
      } else if (typeof item.inStock === "boolean") {
        patch.in_stock = item.inStock;
      }
      if (typeof item.isActive === "boolean") {
        patch.is_active = item.isActive;
      } else if (typeof item.is_active === "boolean") {
        patch.is_active = item.is_active;
      }
      if (typeof item.sku === "string") {
        const cleanSku = item.sku.trim();
        patch.sku = cleanSku || id;
        patch.reference = cleanSku || id;
      }
      if (typeof item.ageRange === "string") {
        patch.age_range = item.ageRange.trim();
        const ranges = normalizeProductAgeRanges({ ageRange: item.ageRange });
        if (ranges.length > 0) {
          patch.age_ranges = ranges;
          patch.age_bracket = ranges[0];
        }
      }
      if (item.skills !== undefined) {
        patch.skills = parseStringArray(item.skills);
      }
      if (item.features !== undefined) {
        patch.features = parseStringArray(item.features);
      }
      if (item.categorySlugs !== undefined || item.category_slugs !== undefined) {
        const nextSlugs = normalizeProductCategorySlugs(item);
        if (nextSlugs.length > 0) {
          patch.category_slugs = nextSlugs;
          patch.category_slug = nextSlugs[0];
          patch.category = nextSlugs[0];
        }
      }
      if (item.categoryIds !== undefined || item.category_ids !== undefined) {
        const nextIds = normalizeProductCategoryIds(item);
        patch.category_ids = nextIds;
        patch.category_id = parseNullableUuid(nextIds[0]);
      }
      if (item.variants && Array.isArray(item.variants)) {
        patch.variants = item.variants;
      }
      if (item.pageContent !== undefined || item.page_content !== undefined) {
        patch.page_content = normalizeProductPageContent(
          item.pageContent ?? item.page_content
        );
      }
      if (typeof item.showStockBadge === "boolean") {
        patch.show_stock_badge = item.showStockBadge;
      } else if (typeof item.show_stock_badge === "boolean") {
        patch.show_stock_badge = item.show_stock_badge;
      }
      if (typeof item.whatsappOrderEnabled === "boolean") {
        patch.whatsapp_order_enabled = item.whatsappOrderEnabled;
      } else if (typeof item.whatsapp_order_enabled === "boolean") {
        patch.whatsapp_order_enabled = item.whatsapp_order_enabled;
      }

      if (Object.keys(patch).length === 0) continue;

      let { data, error } = await writeClient
        .from("products")
        .update(patch)
        .eq("id", id)
        .select("*")
        .single();

      if (error && (error.code === "42703" || error.code === "PGRST204")) {
        const {
          show_stock_badge: _showStockBadge,
          whatsapp_order_enabled: _whatsappOrderEnabled,
          ...compatPatch
        } = patch;
        delete compatPatch.image_url;
        if (Object.keys(compatPatch).length > 0) {
          const retry = await writeClient
            .from("products")
            .update(compatPatch)
            .eq("id", id)
            .select("*")
            .single();
          data = retry.data;
          error = retry.error;
        }
      }

      if (error || !data) {
        console.error("PATCH /api/products Supabase error:", error);
        return NextResponse.json(
          { error: error?.message || "Erreur lors de la mise à jour du produit." },
          {
            status: error?.code === "42501" ? 403 : 500,
            headers: NO_STORE_HEADERS,
          }
        );
      }
      updatedProducts.push(mapRowToAdminProduct(data));
    }

    try {
      revalidateStorefrontTag(CACHE_TAGS.products);
      revalidateStorefrontTag(CACHE_TAGS.categories);
      revalidateStorefrontTag(CACHE_TAGS.upsells);
      revalidateAllCatalogPaths();
      revalidatePath(ADMIN_PRODUCTS_PATH);
    } catch {}

    return NextResponse.json(
      {
        success: true,
        updatedCount: updatedProducts.length,
        products: updatedProducts,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error("PATCH /api/products error:", error);
    return NextResponse.json(
      { error: "Erreur serveur lors de la mise à jour du stock/produit." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id")?.trim() || "";
    const clearAll = searchParams.get("all") === "true";
    const reset = searchParams.get("reset") === "true";

    if ((clearAll || !reset) && !auth.isSuperAdmin && !auth.permissions.products.delete) {
      return NextResponse.json(
        { error: "Permission insuffisante pour supprimer des produits." },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    if (reset && !auth.isSuperAdmin && !auth.permissions.products.edit) {
      return NextResponse.json(
        { error: "Permission insuffisante pour restaurer le catalogue." },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const writeClient = getProductsWriteClient(req);

    // 1. Restore the 24 demo products
    if (reset) {
      const delRes = await writeClient.from("products").delete().not("id", "is", null);
      if (delRes.error) {
        console.error("DELETE /api/products?reset clear error:", delRes.error);
        return NextResponse.json(
          { error: delRes.error.message },
          { status: delRes.error.code === "42501" ? 403 : 500, headers: NO_STORE_HEADERS }
        );
      }

      after(() => cleanupProductContentMedia());
      const demoList = getDemoProducts();
      const rowsToInsert = demoList.map((p) => ({
        id: p.id,
        handle: p.handle,
        title: p.title,
        name: p.title,
        price: p.priceMad,
        price_mad: p.priceMad,
        old_price: p.oldPriceMad || null,
        old_price_mad: p.oldPriceMad || null,
        compare_at_price_mad: p.oldPriceMad || null,
        cost_price: 0,
        category: p.categorySlug,
        category_slug: p.categorySlug,
        category_slugs: [p.categorySlug],
        category_name: p.categoryName,
        image: p.images[0] || "",
        images: p.images,
        description: p.description,
        in_stock: p.inStock,
        is_active: true,
        stock_quantity: p.inStock ? 25 : 0,
        age_bracket: p.ageBracket,
        age_ranges: [p.ageBracket],
        features: p.features || [],
      }));

      const insertRes = await writeClient
        .from("products")
        .upsert(rowsToInsert, { onConflict: "id" })
        .select("*");
      if (insertRes.error) {
        console.error("DELETE /api/products?reset insert error:", insertRes.error);
        return NextResponse.json(
          { error: insertRes.error.message },
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }

      try {
        revalidateStorefrontTag(CACHE_TAGS.products);
        revalidateStorefrontTag(CACHE_TAGS.categories);
        revalidateStorefrontTag(CACHE_TAGS.upsells);
        revalidateAllCatalogPaths();
        revalidatePath(ADMIN_PRODUCTS_PATH);
      } catch {}

      return NextResponse.json(
        {
          success: true,
          message: "Catalogue réinitialisé avec les produits de démonstration.",
          count: demoList.length,
          products: (insertRes.data || []).map(mapRowToAdminProduct),
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    // 2. Clear entire database (0 products)
    if (clearAll) {
      const { error: clearErr } = await writeClient
        .from("products")
        .delete()
        .not("id", "is", null);
      if (clearErr) {
        console.error("DELETE /api/products?all=true error:", clearErr);
        return NextResponse.json(
          { error: clearErr.message },
          { status: clearErr.code === "42501" ? 403 : 500, headers: NO_STORE_HEADERS }
        );
      }

      after(() => cleanupProductContentMedia());
      try {
        revalidateStorefrontTag(CACHE_TAGS.products);
        revalidateStorefrontTag(CACHE_TAGS.categories);
        revalidateStorefrontTag(CACHE_TAGS.upsells);
        revalidateAllCatalogPaths();
        revalidatePath(ADMIN_PRODUCTS_PATH);
      } catch {}

      return NextResponse.json(
        {
          success: true,
          message: "Tous les produits ont été supprimés avec succès.",
          count: 0,
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    // 3. Single product deletion
    if (!id) {
      return NextResponse.json(
        { error: "Identifiant du produit manquant." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { error: dbError } = await writeClient.from("products").delete().eq("id", id);
    if (dbError) {
      console.error(`DELETE /api/products Supabase error for id ${id}:`, dbError);
      return NextResponse.json(
        { error: dbError.message || "Erreur lors de la suppression du produit." },
        { status: dbError.code === "42501" ? 403 : 500, headers: NO_STORE_HEADERS }
      );
    }

    after(() => cleanupProductContentMedia(undefined, id));
    try {
      revalidateStorefrontTag(CACHE_TAGS.products);
      revalidateStorefrontTag(CACHE_TAGS.categories);
      revalidateStorefrontTag(CACHE_TAGS.upsells);
      revalidateAllCatalogPaths();
      revalidatePath(`/product/${id}`);
      revalidatePath(ADMIN_PRODUCTS_PATH);
    } catch {}

    return NextResponse.json(
      {
        success: true,
        message: "Produit supprimé avec succès.",
        id,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error("DELETE /api/products error:", error);
    return NextResponse.json(
      { error: "Erreur serveur lors de la suppression du produit." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
