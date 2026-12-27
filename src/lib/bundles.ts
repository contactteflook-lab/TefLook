export const BUNDLE_ITEM_PREFIX = "pack:";

export interface BundleInput {
  title_fr: string;
  title_ar: string | null;
  product_ids: string[];
  price_mode: "fixed" | "percentage";
  price_value: number;
  is_active: boolean;
}

export interface Bundle extends BundleInput {
  id: string;
  updated_at: string;
  slug: string;
  bundle_archived: boolean;
}

export interface StorefrontBundle {
  id: string;
  title: string;
  titleAr: string | null;
  products: { id: string; title: string; titleAr?: string; image?: string }[];
  price: number;
  basePrice: number;
  available: boolean;
}

export function bundlePriceInCents(bundle: Pick<BundleInput, "price_mode" | "price_value">, subtotal: number) {
  const price = bundle.price_mode === "fixed"
    ? Math.round(bundle.price_value * 100)
    : Math.round(subtotal * (100 - bundle.price_value) / 100);
  return Number.isFinite(price) && price > 0 && price <= subtotal ? price : null;
}
