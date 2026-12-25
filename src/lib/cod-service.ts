import { fetchListPages, ListRequestError } from "@/lib/list-pagination";
import { TEFLOOK_AGE_STAGES, TEFLOOK_TARGET_AGE } from "@/lib/teflook-age-matrix";
import { PRODUCTS, CATEGORIES, REVIEWS } from "@/data/teflookData";
import { supabase } from "@/lib/supabase";
import { isLegacyBundleLine } from "@/lib/legacy-order-items";
import type { WhatsAppLocale, WhatsAppStatus } from "@/lib/whatsapp-types";
import type { OrderConfirmationStatus, OrderRiskLevel } from "@/lib/order-confirmation";
import type { ProductPageContent } from "@/lib/product-page-content";

export interface CODOrderItem {
  variantId?: string;
  productId: string;
  title: string;
  variantTitle?: string;
  price: number;
  quantity: number;
  imageUrl?: string;
}

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "preparing"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "returned";

export interface CODOrderCustomFieldEntry {
  key: string;
  labelFr: string;
  labelAr: string;
  value: string;
}

export interface CODOrder {
  id: string;
  createdAt: string;
  customerName: string;
  customerPhone: string;
  riskFlag?: string | null;
  riskReason?: string | null;
  hasClientIp?: boolean;
  hasClientDevice?: boolean;
  customerCity: string;
  customerAddress: string;
  notes?: string;
  customFields?: Record<string, string | boolean>;
  customFieldsSummary?: CODOrderCustomFieldEntry[];
  items: CODOrderItem[];
  totalMad: number;
  shippingFee?: number;
  couponCode?: string;
  discountMad?: number;
  status: OrderStatus;
  riskLevel?: OrderRiskLevel;
  confirmationStatus?: OrderConfirmationStatus;
  paymentMethod: "COD";
  checkoutLocale?: WhatsAppLocale;
  whatsappStatus?: WhatsAppStatus;
  wasModifiedByCustomer?: boolean;
  modifiedFields?: Record<string, { before: unknown; after: unknown }>;
}

export const MAX_PRODUCT_IMAGES = 6;

export const PRODUCT_AGE_BRACKETS = [
  ...TEFLOOK_AGE_STAGES.map(({ fr }) => fr),
  "9–11 ans",
  "12–14 ans",
  TEFLOOK_TARGET_AGE.fr,
] as const;

export type ProductAgeBracketOption = (typeof PRODUCT_AGE_BRACKETS)[number];

/**
 * Normalizes product age range fields (`age_ranges`, `ageRanges`, `age_bracket`,
 * `ageBracket`, `age_range`, `ageRange`, `ageGroup`) into a clean deduplicated array.
 */
export function normalizeProductAgeRanges(
  input:
    | {
        age_ranges?: unknown;
        ageRanges?: unknown;
        age_bracket?: unknown;
        ageBracket?: unknown;
        age_range?: unknown;
        ageRange?: unknown;
        age_group?: unknown;
        ageGroup?: unknown;
      }
    | null
    | undefined
): string[] {
  if (!input || typeof input !== "object") return [];

  const collected: string[] = [];
  const pushAge = (raw: unknown) => {
    if (typeof raw !== "string") return;
    for (const part of raw.split(/[•,]/)) {
      const trimmed = part.trim();
      if (!trimmed || collected.includes(trimmed)) continue;
      collected.push(trimmed);
    }
  };

  const rawArray = input.age_ranges ?? input.ageRanges;
  if (Array.isArray(rawArray)) {
    for (const entry of rawArray) {
      pushAge(entry);
    }
  } else if (typeof rawArray === "string") {
    const rawStr = rawArray.trim();
    if (rawStr.startsWith("[")) {
      try {
        const parsed = JSON.parse(rawStr);
        if (Array.isArray(parsed)) {
          for (const entry of parsed) pushAge(entry);
        }
      } catch {
        pushAge(rawStr);
      }
    } else {
      pushAge(rawStr);
    }
  }

  if (collected.length === 0) {
    pushAge(input.age_bracket ?? input.ageBracket);
    pushAge(input.age_group ?? input.ageGroup);
    if (collected.length === 0) {
      pushAge(input.age_range ?? input.ageRange);
    }
  }

  return collected;
}

export function formatAgeBracketLabel(
  bracket: string,
  locale: "fr" | "ar" | string
): string {
  const trimmed = bracket.trim();
  if (isAllAges(trimmed)) return TEFLOOK_TARGET_AGE[locale === "ar" ? "ar" : "fr"];
  const span = parseAgeSpan(trimmed);
  if (!span) return trimmed;
  const [min, max] = span;
  const ages = max === Infinity ? `${min}+` : min === max ? String(min) : `${min}–${max}`;
  const unit = locale === "ar" ? (max >= 3 && max <= 10 ? "سنوات" : "سنة") : "ans";
  return `${ages} ${unit}`;
}

function isAllAges(age: string): boolean {
  return /^(?:tous (?:les )?[âa]ges|جميع الأعمار)$/i.test(age.trim());
}

function parseAgeSpan(age: string): [number, number] | null {
  const normalized = age.trim().replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 0xf));
  const unit = "(?:ans?|years?|سنة|سنوات|عام)";
  const range = normalized.match(new RegExp(`^(?:(?:de|من)\\s+)?(\\d{1,2})\\s*(?:[-–—]|à|to|إلى)\\s*(\\d{1,2})(?:\\s*${unit})?$`, "i"));
  if (range) {
    const min = Number(range[1]);
    const max = Number(range[2]);
    return min <= max ? [min, max] : null;
  }
  const single = normalized.match(new RegExp(`^(\\d{1,2})(?:\\s*${unit})?(?:\\s*(?:et\\s*)?(\\+)(?:\\s*${unit})?)?$`, "i"));
  if (!single) return null;
  const min = Number(single[1]);
  return [min, single[2] ? Infinity : min];
}

export function matchesProductAgeFilter(
  product:
    | {
        age_ranges?: unknown;
        ageRanges?: unknown;
        age_bracket?: unknown;
        ageBracket?: unknown;
        age_range?: unknown;
        ageRange?: unknown;
        age_group?: unknown;
        ageGroup?: unknown;
      }
    | null
    | undefined,
  selectedAge: string
): boolean {
  if (!selectedAge || selectedAge === "all") return true;
  const ranges = normalizeProductAgeRanges(product);
  if (ranges.length === 0) return false;

  const normalizedSelected = selectedAge.trim().toLowerCase();
  const selectedSpan = parseAgeSpan(normalizedSelected);
  return ranges.some((r) => {
    if (r.toLowerCase() === normalizedSelected || isAllAges(r)) return true;
    const span = parseAgeSpan(r);
    return Boolean(span && selectedSpan && span[0] <= selectedSpan[1] && selectedSpan[0] <= span[1]);
  });
}

/**
 * Normalizes product image fields (`images` array, `image_url`, `imageUrl`, `image`)
 * into a clean, deduplicated array of image URLs capped at `maxCount`.
 */
export function normalizeProductImages(
  input:
    | {
        images?: unknown;
        image_url?: unknown;
        imageUrl?: unknown;
        image?: unknown;
      }
    | null
    | undefined,
  maxCount = MAX_PRODUCT_IMAGES
): string[] {
  if (!input || typeof input !== "object") return [];

  const collected: string[] = [];
  const pushUrl = (raw: unknown) => {
    if (typeof raw !== "string") return;
    const trimmed = raw.trim();
    if (!trimmed || collected.includes(trimmed)) return;
    collected.push(trimmed);
  };

  if (Array.isArray(input.images)) {
    for (const entry of input.images) {
      if (typeof entry === "string") {
        pushUrl(entry);
      } else if (entry && typeof entry === "object") {
        const maybeObj = entry as { url?: unknown; node?: { url?: unknown } };
        pushUrl(maybeObj.url ?? maybeObj.node?.url);
      }
    }
  } else if (typeof input.images === "string") {
    const rawStr = input.images.trim();
    if (rawStr.startsWith("[")) {
      try {
        const parsed = JSON.parse(rawStr);
        if (Array.isArray(parsed)) {
          for (const entry of parsed) pushUrl(entry);
        }
      } catch {
        pushUrl(rawStr);
      }
    } else {
      pushUrl(rawStr);
    }
  }

  pushUrl(input.image_url);
  pushUrl(input.imageUrl);
  pushUrl(input.image);

  return collected.slice(0, maxCount);
}

/**
 * Normalizes product category slugs from multi-select arrays (`category_slugs` / `categorySlugs`)
 * or legacy single string fields (`category_slug` / `categorySlug` / `category`).
 */
export function normalizeProductCategorySlugs(
  input:
    | {
        categorySlugs?: unknown;
        category_slugs?: unknown;
        categorySlug?: unknown;
        category_slug?: unknown;
        category?: unknown;
      }
    | null
    | undefined
): string[] {
  if (!input || typeof input !== "object") return [];

  const collected: string[] = [];
  const pushSlug = (val: unknown) => {
    if (typeof val !== "string") return;
    const trimmed = val.trim();
    if (!trimmed || collected.includes(trimmed)) return;
    collected.push(trimmed);
  };

  const rawArrays = [input.categorySlugs, input.category_slugs];
  for (const arr of rawArrays) {
    if (Array.isArray(arr)) {
      for (const entry of arr) pushSlug(entry);
    } else if (typeof arr === "string" && arr.trim()) {
      const trimmed = arr.trim();
      if (trimmed.startsWith("[")) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) {
            for (const entry of parsed) pushSlug(entry);
          }
        } catch {
          pushSlug(trimmed);
        }
      } else {
        for (const piece of trimmed.split(",")) pushSlug(piece);
      }
    }
  }

  pushSlug(input.categorySlug);
  pushSlug(input.category_slug);
  pushSlug(input.category);

  return collected;
}

/**
 * Normalizes product category IDs from multi-select arrays (`category_ids` / `categoryIds`)
 * or legacy single ID fields (`category_id` / `categoryId`).
 */
export function normalizeProductCategoryIds(
  input:
    | {
        categoryIds?: unknown;
        category_ids?: unknown;
        categoryId?: unknown;
        category_id?: unknown;
      }
    | null
    | undefined
): string[] {
  if (!input || typeof input !== "object") return [];

  const collected: string[] = [];
  const pushId = (val: unknown) => {
    if (typeof val !== "string") return;
    const trimmed = val.trim();
    if (!trimmed || collected.includes(trimmed)) return;
    collected.push(trimmed);
  };

  const rawArrays = [input.categoryIds, input.category_ids];
  for (const arr of rawArrays) {
    if (Array.isArray(arr)) {
      for (const entry of arr) pushId(entry);
    } else if (typeof arr === "string" && arr.trim()) {
      const trimmed = arr.trim();
      if (trimmed.startsWith("[")) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) {
            for (const entry of parsed) pushId(entry);
          }
        } catch {
          pushId(trimmed);
        }
      } else {
        for (const piece of trimmed.split(",")) pushId(piece);
      }
    }
  }

  pushId(input.categoryId);
  pushId(input.category_id);

  return collected;
}

export interface AdminProduct {
  id: string;
  title: string;
  handle: string;
  categorySlug: string;
  categorySlugs?: string[];
  categoryId?: string | null;
  categoryIds?: string[];
  categoryName: string;
  categoryNames?: string[];
  priceMad: number;
  oldPriceMad?: number;
  costPrice?: number;
  inStock: boolean;
  isActive?: boolean;
  stockQuantity?: number;
  variants?: Array<{
    id?: string;
    title: string;
    sku?: string;
    priceMad?: number;
    stockQuantity?: number;
  }>;
  ageBracket: string;
  ageRanges?: string[];
  age_ranges?: string[];
  ageRange?: string;
  ageGroup?: string;
  createdAt?: string;
  skills?: string[];
  sku?: string;
  reference?: string;
  images: string[];
  image?: string;
  image_url?: string;
  description: string;
  material?: string;
  origin?: string;
  rating?: number;
  reviewsCount?: number;
  features?: string[];
  title_ar?: string;
  description_ar?: string;
  categoryName_ar?: string;
  pageContent?: ProductPageContent;
  page_content?: ProductPageContent;
  showStockBadge?: boolean;
  whatsappOrderEnabled?: boolean;
}

export interface AdminCategory {
  id: string;
  pillarKey?: string;
  slug: string;
  name: string;
  nameAr?: string;
  description?: string;
  iconName?: string;
  iconUrl?: string;
  badgeColor?: string;
  imageUrl: string;
  itemCount: number;
  sortOrder?: number;
}

export interface AdminReview {
  id: string;
  authorName: string;
  city: string;
  rating: number;
  comment: string;
  productName: string;
  productImage: string;
  date: string;
  isVerifiedBuyer: boolean;
  status: "approved" | "pending";
}

// Storage Keys
const PRODUCTS_STORAGE_KEY = "teflook_admin_products_v2";
const CATEGORIES_STORAGE_KEY = "teflook_admin_categories_v2";
const REVIEWS_STORAGE_KEY = "teflook_admin_reviews_v2";

/* ========================================================================= */
/* CLOUD COD ORDERS (SUPABASE `orders` TABLE)                                */
/* ========================================================================= */

export function isMissingOrderColumnError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false;
  const code = (err.code || "").toUpperCase();
  const msg = (err.message || "").toLowerCase();
  return (
    code === "PGRST204" ||
    code === "42703" ||
    (msg.includes("custom_fields") &&
      (msg.includes("column") || msg.includes("schema cache")))
  );
}

export function mapRowToCODOrder(row: Record<string, any>): CODOrder {
  return {
    id: String(row.id),
    createdAt: row.created_at || row.createdAt || new Date().toISOString(),
    customerName: row.customer_name || row.customerName || "",
    customerPhone: row.customer_phone || row.customerPhone || "",
    customerCity: row.customer_city || row.customerCity || "",
    customerAddress: row.customer_address || row.customerAddress || "",
    notes: row.notes || undefined,
    customFields:
      row.custom_fields && typeof row.custom_fields === "object"
        ? row.custom_fields
        : undefined,
    customFieldsSummary: Array.isArray(row.custom_fields_summary)
      ? row.custom_fields_summary
      : undefined,
    items: Array.isArray(row.items)
      ? row.items.filter(Boolean).map((item) => {
          if (!isLegacyBundleLine(item)) return item;
          // Historical lines display their saved order data without a catalog lookup.
          return {
            productId: String(item.productId || item.id || ""),
            title: String(item.title || item.name || "Article archivé"),
            variantTitle: item.variantTitle,
            price: Number(item.price) || 0,
            quantity: Number(item.quantity) || 1,
            imageUrl: item.imageUrl,
          };
        })
      : [],
    totalMad: Number(row.total_mad ?? row.total_price ?? row.totalMad ?? 0) || 0,
    shippingFee: Number(row.shipping_fee ?? row.shippingFee ?? 0),
    discountMad: Number(row.discount_mad ?? row.discountMad ?? 0),
    couponCode: row.coupon_code ?? row.couponCode ?? undefined,
    checkoutLocale: row.checkout_locale ?? row.checkoutLocale,
    whatsappStatus: row.whatsapp_status ?? row.whatsappStatus,
    wasModifiedByCustomer: row.was_modified_by_customer ?? row.wasModifiedByCustomer ?? false,
    modifiedFields: row.modified_fields_json ?? row.modifiedFields,
    status: (row.status || "pending") as OrderStatus,
    riskLevel: row.risk_level ?? row.riskLevel,
    confirmationStatus: row.confirmation_status ?? row.confirmationStatus,
    paymentMethod: "COD",
  };
}

export const COD_ORDER_LIST_COLUMNS = [
  "id", "created_at", "customer_name", "customer_phone", "customer_city", "customer_address",
  "notes", "custom_fields", "custom_fields_summary", "items", "total_mad", "shipping_fee",
  "discount_mad", "coupon_code", "checkout_locale", "whatsapp_status", "was_modified_by_customer",
  "modified_fields_json", "status", "risk_level", "confirmation_status",
] as const;

export async function fetchSyncedCODOrders(
  { signal, throwOnFailure = false }: { signal?: AbortSignal; throwOnFailure?: boolean } = {},
): Promise<CODOrder[]> {
  if (typeof window !== "undefined") {
    try {
      const { rows } = await fetchListPages<CODOrder>("/api/orders", (payload) => {
        if (!Array.isArray(payload)) throw new Error("Invalid orders response");
        return payload;
      }, { cache: "no-store", signal });
      return rows;
    } catch (error) {
      signal?.throwIfAborted();
      if (throwOnFailure) throw error;
      if (error instanceof ListRequestError && (error.offline || error.status === 401 || error.status === 403)) return [];
    }
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    if (throwOnFailure) throw new Error("Orders unavailable offline");
    return [];
  }
  const orders: CODOrder[] = [];
  const fallbackPageSize = 100;
  for (let offset = 0; ; offset += fallbackPageSize) {
    const query = supabase.from("orders").select(COD_ORDER_LIST_COLUMNS.join(","))
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(offset, offset + fallbackPageSize - 1);
    const read = signal ? query.abortSignal(signal) : query;
    const { data, error } = await read.overrideTypes<Record<string, unknown>[], { merge: false }>();
    signal?.throwIfAborted();
    if (error || !Array.isArray(data)) {
      if (throwOnFailure) throw error ?? new Error("Invalid orders response");
      return [];
    }
    for (const row of data) orders.push(mapRowToCODOrder(row));
    if (data.length < fallbackPageSize || typeof window === "undefined") return orders;
  }
}

export async function updateCODOrderStatus(
  orderId: string,
  newStatus: OrderStatus
): Promise<boolean> {
  if (typeof window !== "undefined") {
    try {
      const res = await fetch("/api/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: orderId, status: newStatus }),
      });
      return res.ok;
    } catch {}
  }

  const { error } = await supabase
    .from("orders")
    .update({ status: newStatus })
    .eq("id", orderId);

  return !error;
}

export async function deleteCODOrder(orderId: string): Promise<boolean> {
  if (typeof window !== "undefined") {
    try {
      const res = await fetch(`/api/orders?id=${encodeURIComponent(orderId)}`, {
        method: "DELETE",
      });
      if (res.status === 401 || res.status === 403 || res.headers.has("X-Teflook-Admin-Offline")) return false;
      if (res.ok) return true;
    } catch {}
  }

  const { error } = await supabase.from("orders").delete().eq("id", orderId);
  return !error;
}

/* ========================================================================= */
/* PRODUCTS MANAGEMENT                                                       */
/* ========================================================================= */

const SEEDED_PRODUCTS: AdminProduct[] = PRODUCTS.map((p) => ({
  id: p.id,
  title: p.name,
  handle: p.id,
  categorySlug: p.categorySlug,
  categorySlugs: [p.categorySlug],
  categoryName: p.categoryName,
  categoryNames: [p.categoryName],
  priceMad: p.priceMad,
  oldPriceMad: p.oldPriceMad,
  inStock: p.inStock,
  ageBracket: p.ageBracket,
  ageRanges: [p.ageBracket],
  images: p.images,
  description: p.description,
  material: p.material,
  origin: p.origin,
}));

export function getAdminProducts(): AdminProduct[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(PRODUCTS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => {
      const normalizedAgeRanges = normalizeProductAgeRanges(item);
      const ageRanges =
        normalizedAgeRanges.length > 0
          ? normalizedAgeRanges
          : [item.ageBracket || TEFLOOK_TARGET_AGE.fr];
      return {
        ...item,
        images: normalizeProductImages(item),
        ageRanges,
        ageBracket: ageRanges[0] || item.ageBracket || TEFLOOK_TARGET_AGE.fr,
      };
    });
  } catch {
    return [];
  }
}

function notifyProductSync() {
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(new CustomEvent("teflook:products-updated"));
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel("teflook_sync");
        channel.postMessage({ type: "products_updated", timestamp: Date.now() });
        channel.close();
      }
    } catch (e) {
      console.warn("notifyProductSync error:", e);
    }
  }
}

export function saveAdminProduct(product: Omit<AdminProduct, "id" | "handle"> & { id?: string }): AdminProduct {
  const current = getAdminProducts();
  const id = product.id || `prod-custom-${Date.now()}`;
  const handle = id;
  const normalizedImages = normalizeProductImages(product);
  const primaryImage = normalizedImages[0] || "";
  const normalizedAges = normalizeProductAgeRanges(product);
  const ageRanges = normalizedAges.length > 0 ? normalizedAges : [TEFLOOK_TARGET_AGE.fr];
  const primaryAge = ageRanges[0] || TEFLOOK_TARGET_AGE.fr;

  const newProduct: AdminProduct = {
    ...product,
    id,
    handle,
    ageRanges,
    age_ranges: ageRanges,
    ageBracket: primaryAge,
    ageGroup: primaryAge,
    ageRange: product.ageRange || ageRanges.join(", "),
    images: normalizedImages,
    image: primaryImage || undefined,
    image_url: primaryImage || undefined,
  };

  const existingIndex = current.findIndex((p) => p.id === id);
  let updated: AdminProduct[];
  if (existingIndex >= 0) {
    current[existingIndex] = newProduct;
    updated = [...current];
  } else {
    updated = [newProduct, ...current];
  }

  if (typeof window !== "undefined") {
    localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(updated));
    // Asynchronously sync with Next.js backend store
    fetch("/api/products", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newProduct),
    }).catch((err) => console.warn("API product sync failed:", err));

    notifyProductSync();
  }
  return newProduct;
}

export function deleteAdminProduct(productId: string): boolean {
  const current = getAdminProducts();
  const filtered = current.filter((p) => p.id !== productId);

  if (typeof window !== "undefined") {
    localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(filtered));
    fetch(`/api/products?id=${encodeURIComponent(productId)}`, {
      method: "DELETE",
    }).catch((err) => console.warn("API product delete sync failed:", err));

    notifyProductSync();
  }
  return true;
}

export function clearAllAdminProducts(): boolean {
  if (typeof window !== "undefined") {
    localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify([]));
    fetch("/api/products?all=true", {
      method: "DELETE",
    }).catch((err) => console.warn("API clear all sync failed:", err));

    notifyProductSync();
  }
  return true;
}

export function resetAllAdminProducts(): AdminProduct[] {
  if (typeof window !== "undefined") {
    localStorage.setItem(PRODUCTS_STORAGE_KEY, JSON.stringify(SEEDED_PRODUCTS));
    fetch("/api/products?reset=true", {
      method: "DELETE",
    }).catch((err) => console.warn("API reset sync failed:", err));

    notifyProductSync();
  }
  return SEEDED_PRODUCTS;
}

/* ========================================================================= */
/* CATEGORIES MANAGEMENT                                                     */
/* ========================================================================= */

const SEEDED_CATEGORIES: AdminCategory[] = CATEGORIES.map((c, idx) => ({
  id: c.id,
  pillarKey: c.pillarKey,
  slug: c.slug,
  name: c.name,
  nameAr: c.nameAr,
  description: c.description,
  iconName: c.iconName || "Target",
  iconUrl: c.iconUrl || "",
  badgeColor: c.color || "#4B9393",
  imageUrl: "",
  itemCount: c.itemCount,
  sortOrder: idx + 1,
}));

export const DEFAULT_PILLAR_CATEGORIES: AdminCategory[] = SEEDED_CATEGORIES;

export function getAdminCategories(): AdminCategory[] {
  if (typeof window === "undefined") return SEEDED_CATEGORIES;
  try {
    const raw = localStorage.getItem(CATEGORIES_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(SEEDED_CATEGORIES));
      return SEEDED_CATEGORIES;
    }
    return JSON.parse(raw);
  } catch {
    return SEEDED_CATEGORIES;
  }
}

export function saveAdminCategory(cat: Omit<AdminCategory, "id"> & { id?: string }): AdminCategory {
  const current = getAdminCategories();
  const id = cat.id || `cat-${Date.now()}`;
  const newCat: AdminCategory = { ...cat, id };

  const existingIndex = current.findIndex((c) => c.id === id);
  let updated: AdminCategory[];
  if (existingIndex >= 0) {
    current[existingIndex] = newCat;
    updated = [...current];
  } else {
    updated = [...current, newCat];
  }

  if (typeof window !== "undefined") {
    localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(updated));
  }
  return newCat;
}

export function deleteAdminCategory(categoryId: string): boolean {
  const current = getAdminCategories();
  const filtered = current.filter((c) => c.id !== categoryId);
  if (filtered.length === current.length) return false;

  if (typeof window !== "undefined") {
    localStorage.setItem(CATEGORIES_STORAGE_KEY, JSON.stringify(filtered));
  }
  return true;
}

/* ========================================================================= */
/* REVIEWS & VERIFIED BUYER WATERMARK MANAGEMENT                             */
/* ========================================================================= */

const SEEDED_REVIEWS: AdminReview[] = REVIEWS.map((r) => ({
  id: r.id,
  authorName: r.authorName,
  city: r.city,
  rating: r.rating,
  comment: r.comment,
  productName: r.productName,
  productImage: r.productImage,
  date: r.date,
  isVerifiedBuyer: r.verified ?? true,
  status: "approved",
}));

export function getAdminReviews(): AdminReview[] {
  if (typeof window === "undefined") return SEEDED_REVIEWS;
  try {
    const raw = localStorage.getItem(REVIEWS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(REVIEWS_STORAGE_KEY, JSON.stringify(SEEDED_REVIEWS));
      return SEEDED_REVIEWS;
    }
    return JSON.parse(raw);
  } catch {
    return SEEDED_REVIEWS;
  }
}

export function toggleReviewApproval(reviewId: string): AdminReview | null {
  const current = getAdminReviews();
  const index = current.findIndex((r) => r.id === reviewId);
  if (index === -1) return null;

  const currentStatus = current[index].status;
  const updated = {
    ...current[index],
    status: currentStatus === "approved" ? "pending" : "approved",
  } as AdminReview;
  current[index] = updated;

  if (typeof window !== "undefined") {
    localStorage.setItem(REVIEWS_STORAGE_KEY, JSON.stringify(current));
  }
  return updated;
}

export function toggleReviewVerified(reviewId: string): AdminReview | null {
  const current = getAdminReviews();
  const index = current.findIndex((r) => r.id === reviewId);
  if (index === -1) return null;

  const updated = {
    ...current[index],
    isVerifiedBuyer: !current[index].isVerifiedBuyer,
  };
  current[index] = updated;

  if (typeof window !== "undefined") {
    localStorage.setItem(REVIEWS_STORAGE_KEY, JSON.stringify(current));
  }
  return updated;
}

export function deleteReview(reviewId: string): boolean {
  const current = getAdminReviews();
  const filtered = current.filter((r) => r.id !== reviewId);
  if (filtered.length === current.length) return false;

  if (typeof window !== "undefined") {
    localStorage.setItem(REVIEWS_STORAGE_KEY, JSON.stringify(filtered));
  }
  return true;
}

/* ========================================================================= */
/* ANALYTICS & STATS                                                         */
/* ========================================================================= */

const DELIVERED_PAID_STATUSES = new Set([
  "delivered",
  "livree",
  "livrée",
  "payee",
  "payée",
]);

const EXCLUDED_REVENUE_STATUSES = new Set([
  "pending",
  "confirmed",
  "shipped",
  "en_cours",
  "cancelled",
  "annulee",
  "annulée",
  "returned",
  "retournee",
  "retournée",
]);

/** Returns true strictly for delivered and paid COD order statuses. */
export function isDeliveredPaidOrder(status: unknown): boolean {
  const normalized = String(status ?? "").trim().toLowerCase();
  return !EXCLUDED_REVENUE_STATUSES.has(normalized) && DELIVERED_PAID_STATUSES.has(normalized);
}

export function getDashboardStats(
  orders: CODOrder[] = [],
  productsCountOverride?: number,
  reviewsCountOverride?: number
) {
  const products = getAdminProducts();
  const reviews = getAdminReviews();

  const totalRevenue = orders
    .filter((o) => isDeliveredPaidOrder(o.status))
    .reduce((sum, o) => sum + o.totalMad, 0);

  const pendingOrders = orders.filter((o) => o.status === "pending").length;
  const confirmedOrders = orders.filter((o) => o.status === "confirmed").length;
  const shippedOrders = orders.filter((o) => o.status === "shipped").length;
  const deliveredOrders = orders.filter((o) => isDeliveredPaidOrder(o.status)).length;

  const confirmationRate =
    orders.length > 0
      ? Math.round(((confirmedOrders + shippedOrders + deliveredOrders) / orders.length) * 100)
      : 100;

  return {
    totalRevenue,
    totalOrdersCount: orders.length,
    pendingOrders,
    confirmedOrders,
    shippedOrders,
    deliveredOrders,
    confirmationRate,
    productsCount: productsCountOverride ?? products.length,
    reviewsCount: reviewsCountOverride ?? reviews.length,
    recentOrders: orders.slice(0, 5),
  };
}
