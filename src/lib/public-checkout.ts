import { z } from "zod";
import { BUNDLE_ITEM_PREFIX, bundlePriceInCents, type Bundle } from "@/lib/bundles";
import { getSupabaseAdmin } from "@/lib/review-server";
import { normalizeProductAgeRanges, normalizeProductImages } from "@/lib/cod-service";
import { normalizeProductPageContent } from "@/lib/product-page-content";
import { calculateShippingFee, normalizeShippingSettings } from "@/lib/site-settings";
import { DEFAULT_CHECKOUT_FIELDS, normalizeCheckoutField, storefrontCheckoutFields } from "@/lib/checkout-fields";
import { PublicRequestError, type RequestLocale } from "@/lib/public-request";

const identifier = z.string().regex(/^[\p{L}\p{N}_.:-]+$/u).max(128);
const amount = z.number().finite().nonnegative().max(10_000_000);
const line = z.object({
  productId: identifier,
  variantId: z.string().regex(/^[\p{L}\p{N}_.:-]+$/u).max(256),
  quantity: z.number().int().min(1).max(100),
  price: amount,
});
const items = z.array(line).min(1).max(40).refine(
  (cart) => cart.reduce((sum, item) => sum + item.quantity, 0) <= 200,
);
const code = z.string().trim().max(80).transform((value) => value.toUpperCase().replace(/\s+/g, ""));
export const orderInput = z.object({
  checkoutLocale: z.enum(["fr", "ar"]).default("fr"),
  items,
  customFields: z.record(z.string().max(100), z.union([z.string().trim().max(2000), z.boolean()]))
    .refine((fields) => Object.keys(fields).length <= 50),
  shippingFee: amount,
  totalMad: amount,
  discountMad: amount,
  couponCode: code.optional(),
});
export const couponInput = z.object({ items, code: code.pipe(z.string().min(1)) });
export type OrderInput = z.infer<typeof orderInput>;
type Db = ReturnType<typeof getSupabaseAdmin>;

export const invalidCheckout = new PublicRequestError(
  400, "Veuillez vérifier les informations de votre commande.", "يرجى التحقق من معلومات طلبك.",
);
export const changedQuote = new PublicRequestError(
  409, "Le prix ou les frais de livraison ont changé. Vérifiez votre panier avant de réessayer.",
  "تغيّر السعر أو ثمن التوصيل. راجع سلة المشتريات قبل إعادة المحاولة.",
);
export const unavailable = new PublicRequestError(
  409, "Un article ou une quantité du panier n’est plus disponible.",
  "أحد المنتجات أو الكميات في سلتك لم يعد متاحاً.",
);
export const invalidCoupon = new PublicRequestError(
  409, "Ce code promo n’est plus applicable à votre panier.", "لم يعد رمز الخصم صالحاً لسلة المشتريات.",
);

export const cents = (value: number) => Math.round(value * 100);

export async function pricePublicCart(db: Db, cart: OrderInput["items"], locale: RequestLocale) {
  const bundleIds = [...new Set(cart.filter((item) => item.productId.startsWith(BUNDLE_ITEM_PREFIX))
    .map((item) => item.productId.slice(BUNDLE_ITEM_PREFIX.length)))];
  if (bundleIds.some((id) => !z.string().uuid().safeParse(id).success)) throw unavailable;
  const bundles = new Map<string, Bundle>();
  if (bundleIds.length) {
    const { data, error } = await db.from("product_bundles").select("*").eq("is_active", true).eq("bundle_archived", false).in("id", bundleIds);
    if (error) throw error;
    for (const bundle of (data ?? []) as Bundle[]) bundles.set(BUNDLE_ITEM_PREFIX + bundle.id, bundle);
    if (bundles.size !== bundleIds.length) throw unavailable;
  }
  const ids = [...new Set(cart.flatMap((item) => bundles.get(item.productId)?.product_ids ?? [item.productId]))];
  const { data, error } = await db.from("products")
    .select("id, title, name, title_ar, price, price_mad, page_content, age_ranges, age_range, age_bracket, images, image, image_url, in_stock, stock_quantity")
    .eq("is_active", true).in("id", ids);
  if (error) throw error;
  const products = new Map((data ?? []).map((product) => [String(product.id), product]));
  type Reservation = {
    product_id: string; quantity: number; snapshot: Record<string, unknown>;
  };
  const reservations = new Map<string, Reservation>();

  function reserve(productId: string, quantity: number) {
    const product = products.get(productId);
    if (!product || product.in_stock === false) throw unavailable;
    const reservation: Reservation = reservations.get(productId) ?? {
      product_id: productId, quantity: 0,
      snapshot: { price: product.price, price_mad: product.price_mad, page_content: product.page_content },
    };
    reservation.quantity += quantity;
    if (reservation.quantity > Number(product.stock_quantity ?? 0)) throw unavailable;
    reservations.set(productId, reservation);
    return product;
  }

  function productLine(productId: string, variantId: string, quantity: number, unit: number,
    product: ReturnType<typeof reserve>, variantTitle: string) {
    return {
      productId, variantId, quantity, price: unit / 100, variantTitle,
      title: String((locale === "ar" && product.title_ar) || product.title || product.name || "TefLook"),
      imageUrl: normalizeProductImages(product)[0],
    };
  }

  const priced = cart.flatMap((item) => {
    const baseId = `var-${item.productId}`;
    const bundle = bundles.get(item.productId);
    if (bundle) {
      if (item.variantId !== baseId) throw unavailable;
      const components = bundle.product_ids.map((id) => {
        const product = reserve(id, item.quantity);
        const price = Number(product.price_mad ?? product.price);
        if (!Number.isFinite(price) || price < 0) throw unavailable;
        return { id, product, unit: cents(price) };
      });
      const subtotal = components.reduce((sum, component) => sum + component.unit, 0);
      const price = bundlePriceInCents(bundle, subtotal);
      if (price === null) throw unavailable;
      if (price !== cents(item.price)) throw changedQuote;
      const title = locale === "ar" ? bundle.title_ar || bundle.title_fr : bundle.title_fr;
      // Split the bundle price over real products, preserving the total to the cent.
      let cumulative = 0;
      let allocated = 0;
      return components.map(({ id, product, unit }) => {
        cumulative += unit;
        const next = Math.round(cumulative / subtotal * price);
        const componentPrice = next - allocated;
        allocated = next;
        return productLine(id, `var-${id}`, item.quantity, componentPrice, product, title);
      });
    }
    const product = reserve(item.productId, item.quantity);
    // The public catalog exposes one base variant and the configured packs.
    // Inventory variants that are not published by the storefront are not saleable here.
    const pack = item.variantId.startsWith(`${baseId}__`)
      ? normalizeProductPageContent(product.page_content).packs.find(
          (entry) => `${baseId}__${entry.id}` === item.variantId,
        )
      : undefined;
    if (item.variantId !== baseId && !pack) throw unavailable;
    if (pack && item.quantity < pack.quantity) throw unavailable;
    const currentPrice = pack ? pack.price_mad / pack.quantity
      : Number(product.price_mad ?? product.price);
    if (!Number.isFinite(currentPrice) || currentPrice < 0) throw unavailable;
    const unit = cents(currentPrice);
    if (unit !== cents(item.price)) throw changedQuote;
    return [productLine(item.productId, item.variantId, item.quantity, unit, product,
      pack?.label ?? (normalizeProductAgeRanges(product).join(" • ") || "Standard"))];
  });
  return {
    priced,
    reservations: [...reservations.values()],
    bundles: [...bundles.values()].map(({ id, updated_at }) => ({ id, updated_at })),
    subtotal: priced.reduce((total, item) => total + cents(item.price) * item.quantity, 0),
  };
}

export async function priceCoupon(db: Db, couponCode: string | undefined, subtotal: number) {
  if (!couponCode) return { coupon: null, discount: 0 };
  const { data: coupon, error } = await db.from("coupons")
    .select("code, discount_type, discount_value, min_order_amount, usage_limit, used_count, is_active, expires_at")
    .eq("code", couponCode).maybeSingle();
  if (error) throw error;
  if (!coupon?.is_active || (coupon.expires_at && Date.parse(coupon.expires_at) <= Date.now()) ||
      (coupon.usage_limit != null && Number(coupon.used_count) >= Number(coupon.usage_limit)) ||
      subtotal < cents(Number(coupon.min_order_amount))) throw invalidCoupon;
  const value = Number(coupon.discount_value);
  if (!Number.isFinite(value) || value < 0 || !["percentage", "fixed"].includes(coupon.discount_type)) {
    throw invalidCoupon;
  }
  const discount = Math.min(subtotal, coupon.discount_type === "percentage"
    ? Math.round(subtotal * value / 100) : cents(value));
  return { coupon, discount };
}

export async function readCheckoutDetails(db: Db, input: OrderInput, subtotal: number) {
  const [fields, settings] = await Promise.all([
    db.from("checkout_fields").select("*").order("display_order"),
    db.from("site_settings").select("shipping_settings").eq("id", "default").maybeSingle(),
  ]);
  if (fields.error && !["42P01", "PGRST205"].includes(fields.error.code)) throw fields.error;
  if (settings.error) throw settings.error;
  const configs = storefrontCheckoutFields(
    fields.data?.length ? fields.data.map(normalizeCheckoutField) : DEFAULT_CHECKOUT_FIELDS,
  );
  const customFields: Record<string, string | boolean> = Object.create(null);
  const summary = [];
  const latinDigits = (value: string) => value.replace(/[\u0660-\u0669\u06f0-\u06f9]/g,
    (digit) => String(digit.charCodeAt(0) & 15));
  const validPhone = (value: string) => /^\+?[0-9]{8,15}$/.test(latinDigits(value).replace(/[\s.()\-]/g, ""));
  for (const field of configs) {
    const value = Object.hasOwn(input.customFields, field.field_key) ? input.customFields[field.field_key] : undefined;
    const text = typeof value !== "string" ? "" :
      field.field_key === "phone" || field.field_type === "tel" ? latinDigits(value) : value;
    const checkbox = field.field_type === "checkbox";
    const invalidType = value !== undefined && (checkbox ? typeof value !== "boolean" : typeof value !== "string");
    if (invalidType || (field.is_required && !(checkbox ? value === true : text)) ||
        (text && ((field.field_key === "phone" || field.field_type === "tel") && !validPhone(text) ||
          field.field_type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ||
          field.field_type === "url" && (!URL.canParse(text) || !["https:", "http:"].includes(new URL(text).protocol)) ||
          field.field_type === "number" && !Number.isFinite(Number(text)) ||
          field.field_type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(text) ||
          field.field_type === "time" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(text) ||
          field.field_key !== "city" && ["select", "radio"].includes(field.field_type) &&
            Boolean(field.options?.length) && !field.options?.includes(text)))) {
      throw new PublicRequestError(400, `Veuillez vérifier le champ « ${field.label_fr} ».`,
        `يرجى التحقق من حقل « ${field.label_ar || field.label_fr} ».`);
    }
    customFields[field.field_key] = checkbox ? value === true : text;
    if (checkbox || text) summary.push({
      key: field.field_key, labelFr: field.label_fr, labelAr: field.label_ar,
      value: checkbox ? value ? "Oui / نعم" : "Non / لا" : text,
    });
  }
  const city = String(customFields.city ?? "");
  const phone = String(customFields.phone ?? "");
  if (city.length < 2 || city.length > 100 || !/\p{L}/u.test(city) ||
      /[\u0000-\u001f\u007f]/.test(city)) throw invalidCheckout;
  const neighborhood = String(customFields.neighborhood ?? "");
  const shippingSettings = settings.data?.shipping_settings ?? null;
  const shipping = cents(calculateShippingFee(subtotal / 100, normalizeShippingSettings(shippingSettings), city).fee);
  return {
    shipping, shippingSettings, customFields, summary,
    name: String(customFields.full_name ||
      (input.checkoutLocale === "ar" ? "زبون تيفلوك" : "Client TefLook")).slice(0, 160),
    phone, city,
    address: String(customFields.address || neighborhood || "-"),
    notes: [neighborhood && `Quartier: ${neighborhood}`, customFields.notes].filter(Boolean).join(" • ") || null,
    email: configs.find((field) => field.field_type === "email" && customFields[field.field_key])?.field_key,
  };
}
