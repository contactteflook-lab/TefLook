import { unstable_cache } from "next/cache";
import { NextResponse } from "next/server";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { bundlePriceInCents, type Bundle, type StorefrontBundle } from "@/lib/bundles";
import type { AdminProduct } from "@/lib/cod-service";
import { CACHE_TAGS, getCachedPublicProductsData, NO_STORE_HEADERS } from "@/lib/storefront-cache";

const readBundles = unstable_cache(async (): Promise<StorefrontBundle[]> => {
  const db = createServiceRoleSupabaseClient();
  const [bundles, products] = await Promise.all([
    db.from("product_bundles").select("*").eq("is_active", true).eq("bundle_archived", false).order("updated_at", { ascending: false }),
    getCachedPublicProductsData(),
  ]);
  if (bundles.error) {
    if (["42P01", "PGRST205"].includes(bundles.error.code)) return [];
    throw bundles.error;
  }
  const catalog = new Map(products.map((product) => [product.id, product]));
  return ((bundles.data ?? []) as Bundle[]).flatMap((bundle) => {
    const components = bundle.product_ids.map((id) => catalog.get(id));
    const included = components.filter((product): product is AdminProduct => Boolean(product && product.isActive !== false));
    if (included.length !== bundle.product_ids.length || included.length < 2) return [];
    const basePrice = included.reduce((sum, product) => sum + Math.round(product.priceMad * 100), 0);
    const price = bundlePriceInCents(bundle, basePrice);
    if (price === null) return [];
    return [{
      id: bundle.id, title: bundle.title_fr, titleAr: bundle.title_ar, price: price / 100, basePrice: basePrice / 100,
      products: included.map((product) => ({
        id: product.id, title: product.title, titleAr: product.title_ar, image: product.images?.[0],
      })),
      available: included.every((product) => product.inStock && (product.stockQuantity ?? 0) > 0),
    }];
  });
}, ["public-product-bundles"], { revalidate: 60, tags: ["product-bundles", CACHE_TAGS.products] });

export async function GET() {
  try {
    return NextResponse.json(await readBundles(), { headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json([], { status: 503, headers: NO_STORE_HEADERS });
  }
}
