import type { ShopifyProduct } from "@/lib/shopify-storefront";
import type { CartLineItem } from "@/lib/shopify-cart";

export type UpsellOfferType =
  | "product_bundle"
  | "cart_cross_sell"
  | "post_purchase_cod";

export type UpsellTriggerMode =
  | "all_products"
  | "specific_products"
  | "min_cart_amount";

export type UpsellDiscountType = "none" | "percentage" | "fixed_mad";

export interface UpsellOfferedProductSummary {
  id: string;
  handle: string;
  title: string;
  title_ar?: string;
  priceMad: number;
  oldPriceMad?: number;
  imageUrl: string;
  sku?: string;
  inStock: boolean;
}

export interface StorefrontUpsellOffer {
  id: string;
  title: string;
  title_ar: string;
  subtitle: string;
  subtitle_ar: string;
  offer_type: UpsellOfferType;
  trigger_mode: UpsellTriggerMode;
  trigger_product_ids: string[];
  min_cart_amount: number;
  offered_product_id: string;
  discount_type: UpsellDiscountType;
  discount_value: number;
  badge_text: string;
  priority: number;
  is_active: boolean;
  offered_product?: UpsellOfferedProductSummary | null;
}

export interface UpsellOffer extends StorefrontUpsellOffer {
  conversions_count: number;
  revenue_generated_mad: number;
  created_at: string;
}

export interface UpsellPricingResult {
  originalPriceMad: number;
  finalPriceMad: number;
  savingsMad: number;
  discountLabel: string;
}

export function computeUpsellPricing(
  basePriceMad: number,
  discountType: UpsellDiscountType = "none",
  discountValue = 0
): UpsellPricingResult {
  const safeBase = Math.max(0, Math.round((Number(basePriceMad) || 0) * 100) / 100);
  const safeVal = Math.max(0, Number(discountValue) || 0);

  if (safeBase <= 0 || discountType === "none" || safeVal <= 0) {
    return {
      originalPriceMad: safeBase,
      finalPriceMad: safeBase,
      savingsMad: 0,
      discountLabel: "",
    };
  }

  let finalPrice = safeBase;
  let discountLabel = "";

  if (discountType === "percentage") {
    const clampedPct = Math.min(95, safeVal);
    finalPrice = Math.max(
      0,
      Math.round(safeBase * (1 - clampedPct / 100) * 100) / 100
    );
    discountLabel = `-${Math.round(clampedPct)}%`;
  } else if (discountType === "fixed_mad") {
    finalPrice = Math.max(0, Math.round((safeBase - safeVal) * 100) / 100);
    discountLabel = `-${Math.round(Math.min(safeBase, safeVal))} MAD`;
  }

  const savingsMad = Math.max(
    0,
    Math.round((safeBase - finalPrice) * 100) / 100
  );

  return {
    originalPriceMad: safeBase,
    finalPriceMad: finalPrice,
    savingsMad,
    discountLabel,
  };
}

export function doesUpsellMatchContext(
  offer: StorefrontUpsellOffer,
  context: {
    productIdsInContext: string[];
    cartSubtotalMad: number;
  }
): boolean {
  if (!offer.is_active) return false;
  if (!offer.offered_product || !offer.offered_product.inStock) return false;

  // Never suggest an item that is already the only item / already inside the cart/order
  if (context.productIdsInContext.includes(offer.offered_product_id)) {
    return false;
  }

  if (offer.trigger_mode === "all_products") {
    return true;
  }

  if (offer.trigger_mode === "min_cart_amount") {
    return (
      Math.max(0, Number(context.cartSubtotalMad) || 0) >=
      Math.max(0, Number(offer.min_cart_amount) || 0)
    );
  }

  if (offer.trigger_mode === "specific_products") {
    const triggers = new Set(offer.trigger_product_ids || []);
    if (triggers.size === 0) return false;
    return context.productIdsInContext.some((pid) => triggers.has(pid));
  }

  return false;
}

export function buildUpsellCartLineItem(
  offer: StorefrontUpsellOffer,
  quantity = 1
): CartLineItem | null {
  const prod = offer.offered_product;
  if (!prod) return null;

  const pricing = computeUpsellPricing(
    prod.priceMad,
    offer.discount_type,
    offer.discount_value
  );

  const syntheticProduct: ShopifyProduct = {
    id: prod.id,
    title: prod.title,
    title_ar: prod.title_ar,
    handle: prod.handle || prod.id,
    description: offer.subtitle || "",
    vendor: "TefLook",
    productType: offer.title || "Éveil & Développement",
    priceRange: {
      minVariantPrice: {
        amount: String(pricing.finalPriceMad),
        currencyCode: "MAD",
      },
    },
    images: {
      edges: prod.imageUrl
        ? [{ node: { url: prod.imageUrl, altText: prod.title } }]
        : [],
    },
    variants: {
      edges: [
        {
          node: {
            id: `${prod.id}::upsell::${offer.id}`,
            title:
              pricing.discountLabel
                ? `Offre spéciale (${pricing.discountLabel})`
                : "Offre spéciale",
            price: {
              amount: String(pricing.finalPriceMad),
              currencyCode: "MAD",
            },
            availableForSale: prod.inStock,
            selectedOptions: [],
          },
        },
      ],
    },
  };

  return {
    product: syntheticProduct,
    variantId: `${prod.id}::upsell::${offer.id}`,
    variantTitle: pricing.discountLabel
      ? `Offre spéciale (${pricing.discountLabel})`
      : "Offre spéciale",
    price: {
      amount: String(pricing.finalPriceMad),
      currencyCode: "MAD",
    },
    quantity,
    selectedOptions: [],
  };
}
