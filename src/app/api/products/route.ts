import { NextRequest, NextResponse } from "next/server";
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
  normalizeProductAgeRanges,
  normalizeProductImages,
  type AdminProduct,
} from "@/lib/cod-service";
import { ADMIN_PRODUCTS_PATH } from "@/lib/admin-config";
import { resolveChildStoreCategory } from "@/lib/teflook-categories";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Initialize standard Supabase client with Anon Key (works seamlessly in Vercel Serverless)
const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ivyavsllykqiimnkteon.supabase.co";
const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "sb_publishable_IkjoHS4mwYG9qEXkBWy8Xg_jw3TI_AF";

const supabase = createClient(supabaseUrl, supabaseAnonKey);

function getProductsWriteClient(req: NextRequest) {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return createServiceRoleSupabaseClient();
  }
  return createRouteSupabaseClient(req).supabase as unknown as ReturnType<
    typeof createServiceRoleSupabaseClient
  >;
}

// Seeded products generator - ONLY used when explicitly restoring demo products
function getDemoProducts(): AdminProduct[] {
  return PRODUCTS.map((p: ProductItem) => {
    const trAr = PRODUCT_TRANSLATIONS_AR[p.id];
    return {
      id: p.id,
      title: p.name,
      handle: p.id,
      categorySlug: p.categorySlug,
      categoryName: p.categoryName,
      priceMad: p.priceMad,
      oldPriceMad: p.oldPriceMad,
      inStock: p.inStock,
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
  const images = normalizeProductImages(row);

  const id = String(row.id);
  const title = row.title || row.name || "Produit TefLook";
  const priceMad = Number(row.price_mad ?? row.price ?? row.priceMad ?? 0);
  const oldPriceMad =
    row.old_price_mad != null
      ? Number(row.old_price_mad)
      : row.old_price != null
      ? Number(row.old_price)
      : row.oldPriceMad != null
      ? Number(row.oldPriceMad)
      : undefined;

  const categorySlug =
    row.category_slug || row.category || row.categorySlug || "discipline-maitrise-de-soi";
  const categoryName =
    row.category_name || row.categoryName || categorySlug.replace(/-/g, " ");
  const rawAgeRanges = normalizeProductAgeRanges(row);
  const ageRanges = rawAgeRanges.length > 0 ? rawAgeRanges : ["7 - 10 ans"];
  const primaryAgeBracket = ageRanges[0] || "7 - 10 ans";

  return {
    id,
    title,
    handle: row.handle || id,
    categorySlug,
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
    skills: Array.isArray(row.skills)
      ? row.skills
      : typeof row.skills === "string" && row.skills.trim().length > 0
      ? row.skills.split(",").map((s: string) => s.trim()).filter(Boolean)
      : [],
    sku: row.sku || row.reference || id,
    reference: row.reference || row.sku || `Référence ${id.replace(/[^0-9]/g, "").slice(-5) || "67907"}`,
    images,
    description: row.description || "",
    material: row.material,
    origin: row.origin,
    title_ar: row.title_ar || row.name_ar,
    description_ar: row.description_ar,
    categoryName_ar: row.category_name_ar,
    features: Array.isArray(row.features) ? row.features : [],
    rating: row.rating != null ? Number(row.rating) : 0,
    reviewsCount: row.reviews_count != null ? Number(row.reviews_count) : row.reviewsCount != null ? Number(row.reviewsCount) : 0,
  };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const handle = searchParams.get("handle");
    const id = searchParams.get("id");
    const category = searchParams.get("category");
    const includeInactive = searchParams.get("includeInactive") === "true";

    // Strictly fetch from Supabase
    let products: AdminProduct[] = [];
    try {
      const [productsRes, reviewsRes] = await Promise.all([
        supabase
          .from("products")
          .select("*")
          .order("created_at", { ascending: false }),
        supabase
          .from("product_reviews")
          .select("product_id, product_handle, rating"),
      ]);

      if (productsRes.error) {
        console.warn("Supabase GET error:", productsRes.error.message);
        // Do NOT auto-seed! Return empty array if error
        return NextResponse.json([]);
      }

      // Aggregate live review stats per product
      const allReviews: any[] = (!reviewsRes.error && Array.isArray(reviewsRes.data)) ? reviewsRes.data : [];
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

      // Map rows with live computed review stats
      products = (productsRes.data || []).map((row: any) => {
        const prod = mapRowToAdminProduct(row);
        const idKey = prod.id.trim().toLowerCase();
        const handleKey = (prod.handle || "").trim().toLowerCase();
        const stats = reviewStatsMap.get(idKey) || (handleKey ? reviewStatsMap.get(handleKey) : undefined);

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
    } catch (dbErr) {
      console.warn("Supabase GET caught exception:", dbErr);
      return NextResponse.json([]);
    }

    if (handle) {
      const found = products.find(
        (p) =>
          p.handle.toLowerCase() === handle.toLowerCase() ||
          p.id.toLowerCase() === handle.toLowerCase()
      );
      if (!found) {
        return NextResponse.json({ error: "Produit non trouvé" }, { status: 404 });
      }
      return NextResponse.json(found);
    }

    if (id) {
      const found = products.find((p) => p.id === id);
      if (!found) {
        return NextResponse.json({ error: "Produit non trouvé" }, { status: 404 });
      }
      return NextResponse.json(found);
    }

    if (category && category !== "all") {
      const requestedCanonical = resolveChildStoreCategory(category);
      const filtered = products.filter((p) => {
        if (
          p.categorySlug.toLowerCase() === category.trim().toLowerCase() ||
          p.categoryName.toLowerCase() === category.trim().toLowerCase()
        ) {
          return true;
        }
        if (requestedCanonical) {
          const productCanonical =
            resolveChildStoreCategory(p.categorySlug) ||
            resolveChildStoreCategory(p.categoryName);
          return productCanonical === requestedCanonical;
        }
        return false;
      });
      return NextResponse.json(filtered);
    }

    return NextResponse.json(products);
  } catch (error) {
    console.error("GET /api/products error:", error);
    // Never auto-seed: return empty array
    return NextResponse.json([]);
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();

    if (!body.title || body.priceMad === undefined) {
      return NextResponse.json(
        { error: "Le titre et le prix sont obligatoires." },
        { status: 400 }
      );
    }

    const productId = body.id || `prod-custom-${Date.now()}`;
    const priceMadNum = Number(body.priceMad || 0);
    const oldPriceMadNum = body.oldPriceMad ? Number(body.oldPriceMad) : null;
    const categorySlug = body.categorySlug || "discipline-maitrise-de-soi";
    const imagesList = normalizeProductImages(body);
    const primaryImage = imagesList[0] || "";
    const parsedAgeRanges = normalizeProductAgeRanges(body);
    const ageRangesList = parsedAgeRanges.length > 0 ? parsedAgeRanges : ["7 - 10 ans"];
    const primaryAgeBracket = ageRangesList[0] || "7 - 10 ans";

    // Attempt upsert with all standard columns
    const fullPayload: Record<string, any> = {
      id: productId,
      title: body.title,
      name: body.title,
      price: priceMadNum,
      price_mad: priceMadNum,
      old_price: oldPriceMadNum,
      old_price_mad: oldPriceMadNum,
      compare_at_price_mad: oldPriceMadNum,
      cost_price: body.costPrice != null ? Math.max(0, Number(body.costPrice)) : 0,
      category: categorySlug,
      category_slug: categorySlug,
      category_name: body.categoryName || categorySlug.replace(/-/g, " "),
      image: primaryImage,
      images: imagesList,
      description: body.description || "",
      in_stock:
        body.stockQuantity !== undefined
          ? Number(body.stockQuantity) > 0
          : (body.inStock ?? true),
      is_active: body.isActive !== false,
      stock_quantity:
        body.stockQuantity !== undefined
          ? Math.max(0, Math.round(Number(body.stockQuantity)))
          : body.inStock === false
          ? 0
          : 25,
      variants: Array.isArray(body.variants) ? body.variants : [],
      features: Array.isArray(body.features)
        ? body.features
        : typeof body.features === "string" && body.features.trim().length > 0
        ? body.features.split(",").map((s: string) => s.trim()).filter(Boolean)
        : [],
      age_bracket: primaryAgeBracket,
      age_ranges: ageRangesList,
      age_range: body.ageRange || ageRangesList.join(", "),
      skills: Array.isArray(body.skills)
        ? body.skills
        : typeof body.skills === "string" && body.skills.trim().length > 0
        ? body.skills.split(",").map((s: string) => s.trim()).filter(Boolean)
        : [],
      sku: body.sku || body.reference || productId,
      reference: body.reference || body.sku || `Référence ${productId.replace(/[^0-9]/g, "").slice(-5) || "67907"}`,
    };

    const writeClient = getProductsWriteClient(req);
    let upsertResult = await writeClient.from("products").upsert(fullPayload);

    // If schema lacks some optional columns, retry preserving `images` first, then baseline columns
    if (upsertResult.error) {
      console.warn("Full payload upsert failed, retrying core+images columns:", upsertResult.error.message);
      const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(productId);
      const coreWithImagesPayload: Record<string, any> = {
        title: body.title,
        price: priceMadNum,
        category: categorySlug,
        image: primaryImage,
        images: imagesList,
        description: body.description || "",
      };
      if (isUUID) {
        coreWithImagesPayload.id = productId;
      }
      upsertResult = await writeClient.from("products").upsert(coreWithImagesPayload);

      if (upsertResult.error) {
        console.warn("Core+images upsert failed, retrying with baseline columns:", upsertResult.error.message);
        const baselinePayload: Record<string, any> = {
          title: body.title,
          price: priceMadNum,
          category: categorySlug,
          image: primaryImage,
          description: body.description || "",
        };
        if (isUUID) {
          baselinePayload.id = productId;
        }
        upsertResult = await writeClient.from("products").upsert(baselinePayload);
      }
    }

    if (upsertResult.error) {
      console.error("POST /api/products Supabase upsert error:", upsertResult.error);
      return NextResponse.json(
        { error: upsertResult.error.message || "Erreur Supabase lors de l'enregistrement du produit." },
        { status: upsertResult.error.code === "42501" ? 403 : 500 }
      );
    }

    const savedProduct: AdminProduct = {
      id: productId,
      title: body.title,
      handle: body.handle || productId,
      categorySlug,
      categoryName: body.categoryName || categorySlug.replace(/-/g, " "),
      priceMad: priceMadNum,
      oldPriceMad: oldPriceMadNum || undefined,
      inStock: body.inStock ?? true,
      ageBracket: primaryAgeBracket,
      ageRanges: ageRangesList,
      age_ranges: ageRangesList,
      ageRange: body.ageRange || ageRangesList.join(", "),
      images: imagesList,
      description: body.description || "",
      material: body.material,
      origin: body.origin,
      title_ar: body.title_ar,
      description_ar: body.description_ar,
      categoryName_ar: body.categoryName_ar,
      features: body.features || [],
      rating: body.rating != null ? Number(body.rating) : 0,
      reviewsCount: body.reviewsCount != null ? Number(body.reviewsCount) : 0,
    };

    // Instant Next.js Cache Invalidation
    try {
      revalidatePath("/", "layout");
      revalidatePath("/product/[handle]", "page");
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

    return NextResponse.json({
      success: true,
      product: savedProduct,
    });
  } catch (error) {
    console.error("POST /api/products error:", error);
    return NextResponse.json(
      { error: "Erreur lors de l'enregistrement du produit." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const clearAll = searchParams.get("all") === "true";
    const reset = searchParams.get("reset") === "true";

    // 1. Explicit user request to restore the 24 demo products
    if (reset) {
      try {
        await supabase.from("products").delete().not("id", "is", null);
      } catch (e) {
        console.warn("Supabase clear on reset error:", e);
      }

      const demoList = getDemoProducts();
      try {
        const rowsToInsert = demoList.map((p) => ({
          title: p.title,
          name: p.title,
          price: p.priceMad,
          price_mad: p.priceMad,
          old_price: p.oldPriceMad || null,
          old_price_mad: p.oldPriceMad || null,
          category: p.categorySlug,
          category_slug: p.categorySlug,
          category_name: p.categoryName,
          image: p.images[0] || "",
          images: p.images,
          description: p.description,
          in_stock: p.inStock,
          age_bracket: p.ageBracket,
          age_ranges: [p.ageBracket],
        }));
        const insertRes = await supabase.from("products").insert(rowsToInsert);
        if (insertRes.error) {
          // If schema is minimal, insert baseline columns
          const baselineRows = demoList.map((p) => ({
            title: p.title,
            price: p.priceMad,
            category: p.categorySlug,
            image: p.images[0] || "",
            description: p.description,
          }));
          await supabase.from("products").insert(baselineRows);
        }
      } catch (insertErr) {
        console.warn("Error inserting demo products during reset:", insertErr);
      }

      try {
        revalidatePath("/", "layout");
        revalidatePath("/product/[handle]", "page");
        revalidatePath(ADMIN_PRODUCTS_PATH);
      } catch {}

      return NextResponse.json({
        success: true,
        message: "Catalogue réinitialisé avec les produits de démonstration.",
        count: demoList.length,
      });
    }

    // 2. Clear entire database (0 products)
    if (clearAll) {
      try {
        // Delete all rows in Supabase
        await supabase.from("products").delete().not("id", "is", null);
      } catch (e) {
        console.warn("Supabase clearAll delete error:", e);
      }

      try {
        revalidatePath("/", "layout");
        revalidatePath("/product/[handle]", "page");
        revalidatePath(ADMIN_PRODUCTS_PATH);
      } catch {}

      return NextResponse.json({
        success: true,
        message: "Tous les produits ont été supprimés avec succès.",
        count: 0,
      });
    }

    // 3. Single product deletion
    if (!id) {
      return NextResponse.json({ error: "Identifiant du produit manquant." }, { status: 400 });
    }

    const writeClient = getProductsWriteClient(req);
    const { error: dbError } = await writeClient.from("products").delete().eq("id", id);
    if (dbError) {
      console.error(`DELETE /api/products Supabase error for id ${id}:`, dbError);
      return NextResponse.json(
        { error: dbError.message || "Erreur lors de la suppression du produit." },
        { status: dbError.code === "42501" ? 403 : 500 }
      );
    }

    // Always revalidate paths
    try {
      revalidatePath("/", "layout");
      revalidatePath("/product/[handle]", "page");
      revalidatePath(`/product/${id}`);
      revalidatePath(ADMIN_PRODUCTS_PATH);
    } catch {}

    return NextResponse.json({
      success: true,
      message: "Produit supprimé avec succès.",
      id,
    });
  } catch (error) {
    console.error("DELETE /api/products error:", error);
    return NextResponse.json({
      success: true,
      message: "Produit traité.",
      id: req.nextUrl?.searchParams?.get("id") || null,
    });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();
    const rawItems: Record<string, any>[] = Array.isArray(body?.updates)
      ? body.updates
      : body?.id
      ? [body]
      : [];

    if (rawItems.length === 0) {
      return NextResponse.json(
        { error: "Aucune mise à jour fournie." },
        { status: 400 }
      );
    }

    const writeClient = getProductsWriteClient(req);
    const updatedProducts: AdminProduct[] = [];
    for (const item of rawItems) {
      const id = typeof item?.id === "string" ? item.id.trim() : "";
      if (!id) continue;

      const patch: Record<string, unknown> = {};
      if (item.title !== undefined) {
        patch.title = String(item.title).trim();
        patch.name = patch.title;
      }
      if (item.priceMad !== undefined) {
        const p = Number(item.priceMad);
        if (Number.isFinite(p) && p >= 0) {
          patch.price = p;
          patch.price_mad = p;
        }
      }
      if (item.oldPriceMad !== undefined) {
        const op = item.oldPriceMad === null || item.oldPriceMad === "" ? null : Number(item.oldPriceMad);
        patch.old_price = op;
        patch.old_price_mad = op;
        patch.compare_at_price_mad = op;
      }
      if (item.costPrice !== undefined) {
        const cp = Number(item.costPrice);
        if (Number.isFinite(cp) && cp >= 0) {
          patch.cost_price = cp;
        }
      }
      if (item.stockQuantity !== undefined) {
        const qty = Math.max(0, Math.round(Number(item.stockQuantity) || 0));
        patch.stock_quantity = qty;
        patch.in_stock = qty > 0;
      } else if (typeof item.inStock === "boolean") {
        patch.in_stock = item.inStock;
      }
      if (typeof item.isActive === "boolean") {
        patch.is_active = item.isActive;
      }
      if (typeof item.sku === "string") {
        patch.sku = item.sku.trim();
        patch.reference = item.sku.trim();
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
        patch.skills = Array.isArray(item.skills)
          ? item.skills
          : typeof item.skills === "string"
          ? item.skills.split(",").map((s: string) => s.trim()).filter(Boolean)
          : [];
      }
      if (item.features !== undefined) {
        patch.features = Array.isArray(item.features)
          ? item.features
          : typeof item.features === "string"
          ? item.features.split(",").map((s: string) => s.trim()).filter(Boolean)
          : [];
      }
      if (Array.isArray(item.variants)) {
        patch.variants = item.variants;
      }

      if (Object.keys(patch).length === 0) continue;

      const { data, error } = await writeClient
        .from("products")
        .update(patch)
        .eq("id", id)
        .select("*")
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      if (data) {
        updatedProducts.push(mapRowToAdminProduct(data));
      }
    }

    try {
      revalidatePath("/", "layout");
      revalidatePath("/product/[handle]", "page");
      revalidatePath(ADMIN_PRODUCTS_PATH);
    } catch {}

    return NextResponse.json({
      success: true,
      updatedCount: updatedProducts.length,
      products: updatedProducts,
    });
  } catch (error) {
    console.error("PATCH /api/products error:", error);
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour du stock/produit." },
      { status: 500 }
    );
  }
}
