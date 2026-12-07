import type { AdminProduct } from "@/lib/cod-service";
import type { CartLineItem } from "@/lib/shopify-cart";
import type { ShopifyProduct } from "@/lib/shopify-storefront";

export type BundlePricingMode =
  | "fixed_price"
  | "percentage_discount"
  | "fixed_discount";

export interface BundleItemSpec {
  product_id: string;
  quantity: number;
}

export interface BundleHydratedItem {
  product_id: string;
  quantity: number;
  title: string;
  title_ar?: string;
  handle: string;
  priceMad: number;
  costPrice: number;
  stockQuantity: number;
  inStock: boolean;
  imageUrl: string;
}

export interface ProductBundle {
  id: string;
  title_fr: string;
  title_ar: string;
  slug: string;
  description_fr: string;
  description_ar: string;
  badge_text: string;
  items: BundleItemSpec[];
  pricing_mode: BundlePricingMode;
  discount_value: number;
  bundle_price: number;
  compare_at_price: number;
  cover_image: string;
  category_ids: string[];
  is_active: boolean;
  display_order: number;
  created_at: string;
  updated_at?: string;
  // Hydrated fields computed from catalog
  hydrated_items?: BundleHydratedItem[];
  total_cogs_mad?: number;
  is_in_stock?: boolean;
}

export const BUNDLES_SQL_MIGRATION = `CREATE TABLE IF NOT EXISTS public.product_bundles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title_fr TEXT NOT NULL,
  title_ar TEXT NOT NULL DEFAULT '',
  slug TEXT NOT NULL UNIQUE,
  description_fr TEXT NOT NULL DEFAULT '',
  description_ar TEXT NOT NULL DEFAULT '',
  badge_text TEXT NOT NULL DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  pricing_mode TEXT NOT NULL DEFAULT 'fixed_price'
    CHECK (pricing_mode IN ('fixed_price', 'percentage_discount', 'fixed_discount')),
  discount_value NUMERIC(10, 2) NOT NULL DEFAULT 0,
  bundle_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  compare_at_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  cover_image TEXT NOT NULL DEFAULT '',
  category_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  is_active BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);`;

export function slugifyBundleTitle(input: string): string {
  return (
    input
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 70) || `pack-teflook-${Date.now().toString().slice(-5)}`
  );
}

export function normalizeBundleItemsSpec(raw: unknown): BundleItemSpec[] {
  if (!Array.isArray(raw)) return [];
  const merged = new Map<string, number>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const pid = String(rec.product_id ?? rec.productId ?? "").trim();
    if (!pid) continue;
    const qty = Math.max(1, Math.round(Number(rec.quantity ?? 1) || 1));
    merged.set(pid, (merged.get(pid) || 0) + qty);
  }
  return Array.from(merged.entries()).map(([product_id, quantity]) => ({
    product_id,
    quantity,
  }));
}

export function computeBundleEconomics(params: {
  items: BundleItemSpec[];
  productsById: Map<string, AdminProduct>;
  pricingMode: BundlePricingMode;
  discountValue?: number;
  fixedBundlePrice?: number;
}) {
  const { items, productsById, pricingMode } = params;
  let compareAtPrice = 0;
  let totalCogsMad = 0;
  let isInStock = items.length > 0;
  const hydratedItems: BundleHydratedItem[] = [];

  for (const spec of items) {
    const prod = productsById.get(spec.product_id);
    if (!prod) continue;
    const qty = Math.max(1, Math.round(Number(spec.quantity) || 1));
    const unitPrice = Math.max(0, Number(prod.priceMad) || 0);
    const unitCost = Math.max(0, Number(prod.costPrice) || 0);
    const stockQty =
      prod.stockQuantity != null
        ? Number(prod.stockQuantity)
        : prod.inStock
        ? 25
        : 0;
    const available = prod.inStock !== false && stockQty >= qty;
    if (!available) isInStock = false;

    compareAtPrice += unitPrice * qty;
    totalCogsMad += unitCost * qty;

    hydratedItems.push({
      product_id: prod.id,
      quantity: qty,
      title: prod.title,
      title_ar: prod.title_ar,
      handle: prod.handle || prod.id,
      priceMad: unitPrice,
      costPrice: unitCost,
      stockQuantity: stockQty,
      inStock: prod.inStock !== false && stockQty > 0,
      imageUrl: prod.images?.[0] || "/images/Untitled Design.png",
    });
  }

  let bundlePrice = 0;
  const rawDisc = Math.max(0, Number(params.discountValue) || 0);

  if (pricingMode === "percentage_discount") {
    const clampedPct = Math.min(95, rawDisc);
    bundlePrice = Math.max(
      0,
      Math.round(compareAtPrice * (1 - clampedPct / 100))
    );
  } else if (pricingMode === "fixed_discount") {
    bundlePrice = Math.max(0, Math.round(compareAtPrice - rawDisc));
  } else {
    bundlePrice = Math.max(0, Math.round(Number(params.fixedBundlePrice) || 0));
  }

  const savingsMad = Math.max(0, Math.round(compareAtPrice - bundlePrice));
  const savingsPct =
    compareAtPrice > 0 && savingsMad > 0
      ? Math.round((savingsMad / compareAtPrice) * 100)
      : 0;
  const estimatedMarginMad = Math.round(bundlePrice - totalCogsMad);

  return {
    hydratedItems,
    compareAtPrice: Math.round(compareAtPrice * 100) / 100,
    totalCogsMad: Math.round(totalCogsMad * 100) / 100,
    bundlePrice,
    savingsMad,
    savingsPct,
    estimatedMarginMad,
    isInStock,
  };
}

export function hydrateBundleRow(
  row: Record<string, any>,
  productsById: Map<string, AdminProduct>,
  options?: { stripCogs?: boolean }
): ProductBundle {
  const specs = normalizeBundleItemsSpec(row.items);
  const pricingMode: BundlePricingMode =
    row.pricing_mode === "percentage_discount" ||
    row.pricing_mode === "fixed_discount"
      ? row.pricing_mode
      : "fixed_price";

  const storedBundlePrice = Number(row.bundle_price) || 0;
  const discountVal = Number(row.discount_value) || 0;

  const econ = computeBundleEconomics({
    items: specs,
    productsById,
    pricingMode,
    discountValue: discountVal,
    fixedBundlePrice: storedBundlePrice,
  });

  const finalCompareAt =
    econ.compareAtPrice > 0
      ? econ.compareAtPrice
      : Number(row.compare_at_price) || storedBundlePrice;

  const finalBundlePrice =
    pricingMode === "fixed_price"
      ? storedBundlePrice > 0
        ? storedBundlePrice
        : econ.bundlePrice
      : econ.bundlePrice > 0
      ? econ.bundlePrice
      : storedBundlePrice;

  const hydratedItems = options?.stripCogs
    ? econ.hydratedItems.map((h) => ({ ...h, costPrice: 0 }))
    : econ.hydratedItems;

  return {
    id: String(row.id),
    title_fr: String(row.title_fr || "Pack TefLook"),
    title_ar: String(row.title_ar || ""),
    slug: String(row.slug || row.id),
    description_fr: String(row.description_fr || ""),
    description_ar: String(row.description_ar || ""),
    badge_text: String(row.badge_text || ""),
    items: specs,
    pricing_mode: pricingMode,
    discount_value: discountVal,
    bundle_price: finalBundlePrice,
    compare_at_price: finalCompareAt,
    cover_image: String(row.cover_image || ""),
    category_ids: Array.isArray(row.category_ids)
      ? row.category_ids.map((c: unknown) => String(c))
      : [],
    is_active: row.is_active !== false,
    display_order: Number(row.display_order) || 0,
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
    hydrated_items: hydratedItems,
    total_cogs_mad: options?.stripCogs ? undefined : econ.totalCogsMad,
    is_in_stock: econ.isInStock,
  };
}

export function getBundleThumbnails(bundle: ProductBundle): string[] {
  const fromItems = (bundle.hydrated_items || [])
    .map((h) => h.imageUrl)
    .filter((u) => Boolean(u) && !u.startsWith("data:image/"));
  if (bundle.cover_image && !bundle.cover_image.startsWith("data:image/")) {
    return [bundle.cover_image, ...fromItems.filter((u) => u !== bundle.cover_image)];
  }
  return fromItems.length > 0 ? fromItems : ["/images/Untitled Design.png"];
}

export function getBundleSavings(bundle: ProductBundle) {
  const compareAt = Number(bundle.compare_at_price) || 0;
  const price = Number(bundle.bundle_price) || 0;
  const savingsMad = Math.max(0, Math.round(compareAt - price));
  const savingsPct =
    compareAt > 0 && savingsMad > 0
      ? Math.round((savingsMad / compareAt) * 100)
      : 0;
  return { savingsMad, savingsPct };
}

export function buildBundleCartLineItem(
  bundle: ProductBundle,
  locale: "fr" | "ar" = "fr"
): CartLineItem {
  const thumbs = getBundleThumbnails(bundle);
  const title =
    locale === "ar" && bundle.title_ar?.trim()
      ? bundle.title_ar
      : bundle.title_fr;
  const description =
    locale === "ar" && bundle.description_ar?.trim()
      ? bundle.description_ar
      : bundle.description_fr;
  const { savingsMad, savingsPct } = getBundleSavings(bundle);

  const syntheticProduct: ShopifyProduct = {
    id: `bundle:${bundle.id}`,
    title,
    title_fr: bundle.title_fr,
    title_ar: bundle.title_ar,
    handle: `bundle-${bundle.slug}`,
    description: description || title,
    vendor: "TefLook",
    productType: "Pack & Coffret",
    images: {
      edges: thumbs.map((url) => ({
        node: { url, altText: title },
      })),
    },
    variants: {
      edges: [
        {
          node: {
            id: `bundle:${bundle.id}`,
            title: "Pack",
            availableForSale: bundle.is_in_stock !== false,
            price: { amount: String(bundle.bundle_price), currencyCode: "MAD" },
            compareAtPrice:
              bundle.compare_at_price > bundle.bundle_price
                ? { amount: String(bundle.compare_at_price), currencyCode: "MAD" }
                : undefined,
          },
        },
      ],
    },
    priceRange: {
      minVariantPrice: {
        amount: String(bundle.bundle_price),
        currencyCode: "MAD",
      },
    },
    compareAtPriceRange:
      bundle.compare_at_price > bundle.bundle_price
        ? {
            minVariantPrice: {
              amount: String(bundle.compare_at_price),
              currencyCode: "MAD",
            },
          }
        : undefined,
  };

  return {
    product: syntheticProduct,
    variantId: `bundle:${bundle.id}`,
    variantTitle:
      locale === "ar"
        ? `مجموعة (${(bundle.hydrated_items || bundle.items).length} منتجات)`
        : `Pack (${(bundle.hydrated_items || bundle.items).length} kits)`,
    price: { amount: String(bundle.bundle_price), currencyCode: "MAD" },
    quantity: 1,
    isBundle: true,
    bundleId: bundle.id,
    compareAtPriceMad:
      bundle.compare_at_price > bundle.bundle_price
        ? bundle.compare_at_price
        : undefined,
    savingsBadge:
      bundle.badge_text ||
      (savingsPct > 0
        ? `-${savingsPct}% (${savingsMad} MAD)`
        : undefined),
    bundleComponents: (bundle.hydrated_items || []).map((comp) => ({
      productId: comp.product_id,
      title: comp.title,
      title_ar: comp.title_ar,
      quantity: comp.quantity,
      imageUrl: comp.imageUrl,
    })),
  };
}
