import { NextRequest, NextResponse } from "next/server";
import {
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import {
  CACHE_TAGS,
  NO_STORE_HEADERS,
  revalidateAllCatalogPaths,
  revalidateStorefrontTag,
} from "@/lib/storefront-cache";
import {
  ensureStorageUrlsForImages,
  isBase64DataImageUrl,
  offloadSingleImageToStorage,
} from "@/lib/storage-images";
import { normalizeProductImages } from "@/lib/cod-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && (!auth.permissions.products.view || !auth.permissions.categories.view)) {
    return NextResponse.json({ error: "Permission insuffisante." }, { status: 403, headers: NO_STORE_HEADERS });
  }

  try {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
      return NextResponse.json(
        {
          error: "SUPABASE_SERVICE_ROLE_KEY requise pour scanner les images.",
          productsWithBase64Count: 0,
          categoriesWithBase64Count: 0,
          totalBase64Images: 0,
          estimatedBase64Bytes: 0,
          sampleProducts: [],
        },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    const db = createServiceRoleSupabaseClient();
    const [prodRes, catRes] = await Promise.all([
      db.from("products").select("id, title, name, images, image, image_url"),
      db.from("categories").select("id, name, image_url, icon_url"),
    ]);

    const products = Array.isArray(prodRes.data) ? prodRes.data : [];
    const categories = Array.isArray(catRes.data) ? catRes.data : [];

    let productsWithBase64Count = 0;
    let categoriesWithBase64Count = 0;
    let totalBase64Images = 0;
    let estimatedBase64Bytes = 0;
    const sampleProducts: string[] = [];

    for (const p of products) {
      const imgs = normalizeProductImages(p);
      const base64s = imgs.filter((u) => isBase64DataImageUrl(u));
      if (base64s.length > 0) {
        productsWithBase64Count += 1;
        totalBase64Images += base64s.length;
        for (const b of base64s) estimatedBase64Bytes += b.length;
        if (sampleProducts.length < 5) {
          sampleProducts.push(String(p.title || p.name || p.id));
        }
      }
    }

    for (const c of categories) {
      let hasBase64 = false;
      if (isBase64DataImageUrl(c.image_url)) {
        hasBase64 = true;
        totalBase64Images += 1;
        estimatedBase64Bytes += c.image_url.length;
      }
      if (isBase64DataImageUrl(c.icon_url)) {
        hasBase64 = true;
        totalBase64Images += 1;
        estimatedBase64Bytes += c.icon_url.length;
      }
      if (hasBase64) categoriesWithBase64Count += 1;
    }

    return NextResponse.json(
      {
        productsWithBase64Count,
        categoriesWithBase64Count,
        totalBase64Images,
        estimatedBase64Bytes,
        estimatedBase64Mb:
          Math.round((estimatedBase64Bytes / (1024 * 1024)) * 100) / 100,
        sampleProducts,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("GET /api/admin/migrate-images error:", err);
    return NextResponse.json(
      { error: "Erreur lors du scan des images Base64." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && (!auth.permissions.products.edit || !auth.permissions.categories.edit)) {
    return NextResponse.json(
      { error: "Permission insuffisante." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
      return NextResponse.json(
        { error: "SUPABASE_SERVICE_ROLE_KEY manquante pour la migration Storage." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const db = createServiceRoleSupabaseClient();
    const [prodRes, catRes] = await Promise.all([
      db.from("products").select("id, handle, slug, images, image, image_url"),
      db.from("categories").select("id, slug, image_url, icon_url"),
    ]);

    const products = Array.isArray(prodRes.data) ? prodRes.data : [];
    const categories = Array.isArray(catRes.data) ? catRes.data : [];

    let migratedProducts = 0;
    let migratedCategories = 0;
    let migratedImages = 0;
    let bytesFreed = 0;
    const errors: string[] = [];

    for (const p of products) {
      const currentImgs = normalizeProductImages(p);
      const hasBase64 = currentImgs.some((u) => isBase64DataImageUrl(u));
      if (!hasBase64) continue;

      try {
        const res = await ensureStorageUrlsForImages(currentImgs, {
          fileNameHint: String(p.handle || p.slug || p.id),
          folder: "products",
        });

        if (res.migratedCount > 0) {
          const primaryUrl = res.urls[0] || "";
          const { error: updErr } = await db
            .from("products")
            .update({
              images: res.urls,
              image: primaryUrl,
              image_url: primaryUrl,
              updated_at: new Date().toISOString(),
            })
            .eq("id", p.id);

          if (updErr && (updErr.code === "42703" || updErr.code === "PGRST204")) {
            const { error: fallbackErr } = await db
              .from("products")
              .update({
                images: res.urls,
                image: primaryUrl,
              })
              .eq("id", p.id);
            if (fallbackErr) throw new Error(fallbackErr.message);
          } else if (updErr) {
            throw new Error(updErr.message);
          }

          migratedProducts += 1;
          migratedImages += res.migratedCount;
          bytesFreed += res.bytesFreed;
        }
      } catch (err) {
        errors.push(
          `Produit ${p.id}: ${err instanceof Error ? err.message : "échec"}`
        );
      }
    }

    for (const c of categories) {
      let nextImageUrl = c.image_url;
      let nextIconUrl = c.icon_url;
      let catChanged = false;

      try {
        if (isBase64DataImageUrl(c.image_url)) {
          const out = await offloadSingleImageToStorage(c.image_url, {
            fileNameHint: `cat-${c.slug || c.id}`,
            folder: "categories",
          });
          nextImageUrl = out.url;
          if (out.migrated) {
            migratedImages += 1;
            bytesFreed += out.bytesFreed;
            catChanged = true;
          }
        }
        if (isBase64DataImageUrl(c.icon_url)) {
          const out = await offloadSingleImageToStorage(c.icon_url, {
            fileNameHint: `icon-${c.slug || c.id}`,
            folder: "categories",
          });
          nextIconUrl = out.url;
          if (out.migrated) {
            migratedImages += 1;
            bytesFreed += out.bytesFreed;
            catChanged = true;
          }
        }

        if (catChanged) {
          const { error: catErr } = await db
            .from("categories")
            .update({
              image_url: nextImageUrl,
              icon_url: nextIconUrl,
              updated_at: new Date().toISOString(),
            })
            .eq("id", c.id);
          if (catErr) throw new Error(catErr.message);
          migratedCategories += 1;
        }
      } catch (err) {
        errors.push(
          `Catégorie ${c.slug || c.id}: ${err instanceof Error ? err.message : "échec"}`
        );
      }
    }

    revalidateStorefrontTag(CACHE_TAGS.products);
    revalidateStorefrontTag(CACHE_TAGS.categories);
    revalidateStorefrontTag(CACHE_TAGS.upsells);
    revalidateAllCatalogPaths();

    return NextResponse.json(
      {
        success: true,
        migratedProducts,
        migratedCategories,
        migratedImages,
        freedBytes: bytesFreed,
        freedMb: Math.round((bytesFreed / (1024 * 1024)) * 100) / 100,
        errors,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/admin/migrate-images error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erreur lors de la migration vers Supabase Storage.",
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
