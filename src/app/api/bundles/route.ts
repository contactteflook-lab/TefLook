import { NextRequest, NextResponse } from "next/server";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import {
  computeBundleEconomics,
  hydrateBundleRow,
  normalizeBundleItemsSpec,
  slugifyBundleTitle,
  type BundlePricingMode,
} from "@/lib/bundles";
import { normalizeProductImages, type AdminProduct } from "@/lib/cod-service";
import { isBase64DataImageUrl, offloadSingleImageToStorage } from "@/lib/storage-images";
import {
  CACHE_TAGS,
  getCachedPublicBundlesData,
  NO_STORE_HEADERS,
  PUBLIC_CACHE_HEADERS,
  revalidateAllCatalogPaths,
  revalidateStorefrontTag,
} from "@/lib/storefront-cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getDbClient(req: NextRequest) {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return createServiceRoleSupabaseClient();
  }
  return createRouteSupabaseClient(req).supabase as unknown as ReturnType<
    typeof createServiceRoleSupabaseClient
  >;
}

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = (err.code || "").toUpperCase();
  const msg = (err.message || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table")
  );
}

function mapAdminProductRowForBundle(row: Record<string, any>): AdminProduct {
  return {
    id: String(row.id),
    title: String(row.title || row.name || "Produit TefLook"),
    title_ar: row.title_ar || row.name_ar || "",
    handle: String(row.handle || row.slug || row.id),
    categorySlug: String(row.category_slug || row.category || "discipline-gestion-de-soi"),
    categoryName: String(row.category_name || ""),
    priceMad: Number(row.price_mad ?? row.price ?? 0),
    oldPriceMad:
      row.old_price_mad != null
        ? Number(row.old_price_mad)
        : row.old_price != null
        ? Number(row.old_price)
        : undefined,
    costPrice: Number(row.cost_price ?? 0),
    inStock: row.in_stock !== false,
    isActive: row.is_active !== false,
    stockQuantity: row.stock_quantity != null ? Number(row.stock_quantity) : 25,
    ageBracket: String(row.age_bracket || "7 - 10 ans"),
    sku: String(row.sku || row.reference || row.id),
    images: normalizeProductImages(row),
    description: String(row.description || ""),
  };
}

async function fetchProductsMapFromDb(db: ReturnType<typeof createServiceRoleSupabaseClient>) {
  const { data } = await db.from("products").select("*");
  const map = new Map<string, AdminProduct>();
  for (const row of data || []) {
    const mapped = mapAdminProductRowForBundle(row);
    map.set(mapped.id, mapped);
  }
  return map;
}

export async function GET(req: NextRequest) {
  try {
    const sp = new URL(req.url).searchParams;
    const includeInactive = sp.get("includeInactive") === "true";
    const slugFilter = sp.get("slug")?.trim().toLowerCase() || "";
    const productIdFilter = sp.get("productId")?.trim() || "";

    if (includeInactive) {
      const auth = await requireAdminApiAuth(req);
      if (!auth.authorized) return auth.response;

      const db = getDbClient(req);
      const [{ data, error }, productsById] = await Promise.all([
        db
          .from("product_bundles")
          .select("*")
          .order("display_order", { ascending: true })
          .order("created_at", { ascending: false }),
        fetchProductsMapFromDb(db),
      ]);

      if (error) {
        if (isMissingTableError(error)) {
          return NextResponse.json(
            { bundles: [], needsMigration: true },
            { headers: NO_STORE_HEADERS }
          );
        }
        return NextResponse.json(
          { error: error.message, bundles: [] },
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }

      const bundles = (data || []).map((row) =>
        hydrateBundleRow(row, productsById, { stripCogs: false })
      );
      return NextResponse.json(
        { bundles, needsMigration: false },
        { headers: NO_STORE_HEADERS }
      );
    }

    let bundles = await getCachedPublicBundlesData();
    if (slugFilter) {
      bundles = bundles.filter(
        (b) =>
          b.slug.toLowerCase() === slugFilter || b.id.toLowerCase() === slugFilter
      );
    }
    if (productIdFilter) {
      bundles = bundles.filter((b) =>
        b.items.some((it) => it.product_id === productIdFilter)
      );
    }

    return NextResponse.json({ bundles }, { headers: PUBLIC_CACHE_HEADERS });
  } catch (err) {
    console.error("GET /api/bundles error:", err);
    return NextResponse.json(
      { error: "Erreur lors du chargement des packs.", bundles: [] },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !auth.permissions.products.edit) {
    return NextResponse.json(
      { error: "Permission insuffisante pour créer un pack." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const titleFr = typeof body?.title_fr === "string" ? body.title_fr.trim() : "";
    if (!titleFr) {
      return NextResponse.json(
        { error: "Le titre du pack est obligatoire." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const items = normalizeBundleItemsSpec(body?.items);
    if (items.length === 0) {
      return NextResponse.json(
        { error: "Sélectionnez au moins un produit dans le pack." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const pricingMode: BundlePricingMode =
      body?.pricing_mode === "percentage_discount" ||
      body?.pricing_mode === "fixed_discount"
        ? body.pricing_mode
        : "fixed_price";

    const db = getDbClient(req);
    const productsById = await fetchProductsMapFromDb(db);
    const econ = computeBundleEconomics({
      items,
      productsById,
      pricingMode,
      discountValue: Number(body?.discount_value) || 0,
      fixedBundlePrice: Number(body?.bundle_price) || 0,
    });

    let coverImage =
      typeof body?.cover_image === "string" ? body.cover_image.trim() : "";
    if (coverImage && isBase64DataImageUrl(coverImage)) {
      const offloaded = await offloadSingleImageToStorage(coverImage, {
        fileNameHint: slugifyBundleTitle(titleFr),
        folder: "products",
      });
      coverImage = offloaded.url;
    }

    const rawSlug =
      typeof body?.slug === "string" && body.slug.trim()
        ? slugifyBundleTitle(body.slug)
        : slugifyBundleTitle(titleFr);
    const uniqueSlug = `${rawSlug}-${Date.now().toString(36).slice(-4)}`;

    // Ensure provided slug isn't unnecessarily suffixed if clean and unused
    let finalSlug = rawSlug;
    const { data: existingSlug } = await db
      .from("product_bundles")
      .select("id")
      .eq("slug", rawSlug)
      .maybeSingle();
    if (existingSlug?.id) {
      finalSlug = uniqueSlug;
    }

    const payload = {
      title_fr: titleFr,
      title_ar: typeof body?.title_ar === "string" ? body.title_ar.trim() : "",
      slug: finalSlug,
      description_fr:
        typeof body?.description_fr === "string" ? body.description_fr.trim() : "",
      description_ar:
        typeof body?.description_ar === "string" ? body.description_ar.trim() : "",
      badge_text:
        typeof body?.badge_text === "string" ? body.badge_text.trim() : "",
      items,
      pricing_mode: pricingMode,
      discount_value: Math.max(0, Number(body?.discount_value) || 0),
      bundle_price: econ.bundlePrice,
      compare_at_price: econ.compareAtPrice,
      cover_image: coverImage,
      category_ids: Array.isArray(body?.category_ids)
        ? body.category_ids.map((c: unknown) => String(c)).filter(Boolean)
        : [],
      is_active: body?.is_active !== false,
      display_order: Math.max(0, Math.round(Number(body?.display_order) || 0)),
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await db
      .from("product_bundles")
      .insert([payload])
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        {
          error: error.message,
          needsMigration: isMissingTableError(error),
        },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    revalidateStorefrontTag(CACHE_TAGS.bundles);
    revalidateAllCatalogPaths();

    return NextResponse.json(
      {
        success: true,
        bundle: hydrateBundleRow(data, productsById, { stripCogs: false }),
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/bundles error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la création du pack." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !auth.permissions.products.edit) {
    return NextResponse.json(
      { error: "Permission insuffisante pour modifier un pack." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json(
        { error: "Identifiant du pack requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const db = getDbClient(req);
    const { data: existingRow } = await db
      .from("product_bundles")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (!existingRow) {
      return NextResponse.json(
        { error: "Pack introuvable." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const productsById = await fetchProductsMapFromDb(db);
    const items =
      body?.items !== undefined
        ? normalizeBundleItemsSpec(body.items)
        : normalizeBundleItemsSpec(existingRow.items);
    const pricingMode: BundlePricingMode =
      body?.pricing_mode === "percentage_discount" ||
      body?.pricing_mode === "fixed_discount" ||
      body?.pricing_mode === "fixed_price"
        ? body.pricing_mode
        : (existingRow.pricing_mode as BundlePricingMode) || "fixed_price";
    const discountValue =
      body?.discount_value !== undefined
        ? Math.max(0, Number(body.discount_value) || 0)
        : Number(existingRow.discount_value) || 0;
    const fixedBundlePrice =
      body?.bundle_price !== undefined
        ? Math.max(0, Number(body.bundle_price) || 0)
        : Number(existingRow.bundle_price) || 0;

    const econ = computeBundleEconomics({
      items,
      productsById,
      pricingMode,
      discountValue,
      fixedBundlePrice,
    });

    const updates: Record<string, unknown> = {
      items,
      pricing_mode: pricingMode,
      discount_value: discountValue,
      bundle_price: econ.bundlePrice,
      compare_at_price: econ.compareAtPrice,
      updated_at: new Date().toISOString(),
    };

    if (typeof body?.title_fr === "string" && body.title_fr.trim()) {
      updates.title_fr = body.title_fr.trim();
    }
    if (typeof body?.title_ar === "string") {
      updates.title_ar = body.title_ar.trim();
    }
    if (typeof body?.slug === "string" && body.slug.trim()) {
      updates.slug = slugifyBundleTitle(body.slug);
    }
    if (typeof body?.description_fr === "string") {
      updates.description_fr = body.description_fr.trim();
    }
    if (typeof body?.description_ar === "string") {
      updates.description_ar = body.description_ar.trim();
    }
    if (typeof body?.badge_text === "string") {
      updates.badge_text = body.badge_text.trim();
    }
    if (typeof body?.cover_image === "string") {
      let nextCover = body.cover_image.trim();
      if (nextCover && isBase64DataImageUrl(nextCover)) {
        const offloaded = await offloadSingleImageToStorage(nextCover, {
          fileNameHint: String(updates.slug || existingRow.slug || "pack"),
          folder: "products",
        });
        nextCover = offloaded.url;
      }
      updates.cover_image = nextCover;
    }
    if (Array.isArray(body?.category_ids)) {
      updates.category_ids = body.category_ids
        .map((c: unknown) => String(c))
        .filter(Boolean);
    }
    if (body?.is_active !== undefined) {
      updates.is_active = Boolean(body.is_active);
    }
    if (body?.display_order !== undefined) {
      updates.display_order = Math.max(
        0,
        Math.round(Number(body.display_order) || 0)
      );
    }

    const { data, error } = await db
      .from("product_bundles")
      .update(updates)
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    revalidateStorefrontTag(CACHE_TAGS.bundles);
    revalidateAllCatalogPaths();

    return NextResponse.json(
      {
        success: true,
        bundle: hydrateBundleRow(data, productsById, { stripCogs: false }),
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("PATCH /api/bundles error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour du pack." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !auth.permissions.products.delete) {
    return NextResponse.json(
      { error: "Permission insuffisante pour supprimer un pack." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const id = new URL(req.url).searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json(
        { error: "Identifiant requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const db = getDbClient(req);
    const { error } = await db.from("product_bundles").delete().eq("id", id);
    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    revalidateStorefrontTag(CACHE_TAGS.bundles);
    revalidateAllCatalogPaths();

    return NextResponse.json(
      { success: true, id },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("DELETE /api/bundles error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la suppression du pack." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
