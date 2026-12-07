export interface TrackingPixelsConfig {
  meta_pixel_id: string;
  meta_enabled: boolean;
  meta_capi_token?: string;
  tiktok_pixel_id: string;
  tiktok_enabled: boolean;
  google_ads_id: string;
  google_ads_conversion_label: string;
  google_enabled: boolean;
  ga4_measurement_id: string;
  ga4_enabled: boolean;
  snapchat_pixel_id: string;
  snapchat_enabled: boolean;
  custom_head_scripts: string;
  updated_at?: string;
}

export const DEFAULT_TRACKING_PIXELS: TrackingPixelsConfig = {
  meta_pixel_id: "",
  meta_enabled: false,
  meta_capi_token: "",
  tiktok_pixel_id: "",
  tiktok_enabled: false,
  google_ads_id: "",
  google_ads_conversion_label: "",
  google_enabled: false,
  ga4_measurement_id: "",
  ga4_enabled: false,
  snapchat_pixel_id: "",
  snapchat_enabled: false,
  custom_head_scripts: "",
};

function cleanId(val: unknown): string {
  return typeof val === "string" ? val.trim().replace(/\s+/g, "") : "";
}

export function normalizeTrackingPixelsConfig(
  raw: unknown,
  options?: { stripSecrets?: boolean }
): TrackingPixelsConfig {
  const src =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  return {
    meta_pixel_id: cleanId(src.meta_pixel_id),
    meta_enabled: Boolean(src.meta_enabled),
    meta_capi_token: options?.stripSecrets
      ? ""
      : typeof src.meta_capi_token === "string"
      ? src.meta_capi_token.trim()
      : "",
    tiktok_pixel_id: cleanId(src.tiktok_pixel_id),
    tiktok_enabled: Boolean(src.tiktok_enabled),
    google_ads_id: cleanId(src.google_ads_id).toUpperCase(),
    google_ads_conversion_label: cleanId(src.google_ads_conversion_label),
    google_enabled: Boolean(src.google_enabled),
    ga4_measurement_id: cleanId(src.ga4_measurement_id).toUpperCase(),
    ga4_enabled: Boolean(src.ga4_enabled),
    snapchat_pixel_id: cleanId(src.snapchat_pixel_id),
    snapchat_enabled: Boolean(src.snapchat_enabled),
    custom_head_scripts:
      typeof src.custom_head_scripts === "string"
        ? src.custom_head_scripts.trim()
        : "",
    updated_at:
      typeof src.updated_at === "string" ? src.updated_at : undefined,
  };
}

export type EcommercePixelEventName =
  | "PageView"
  | "ViewContent"
  | "AddToCart"
  | "InitiateCheckout"
  | "Purchase";

export interface EcommerceEventItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
  category?: string;
}

export interface EcommerceEventPayload {
  orderId?: string;
  eventId?: string;
  pagePath?: string;
  contentId?: string;
  contentIds?: string[];
  contentName?: string;
  category?: string;
  value?: number;
  currency?: string;
  numItems?: number;
  items?: EcommerceEventItem[];
}

declare global {
  interface Window {
    fbq?: (...args: any[]) => void;
    ttq?: {
      page?: () => void;
      track?: (event: string, data?: Record<string, any>) => void;
    };
    gtag?: (...args: any[]) => void;
    snaptr?: (...args: any[]) => void;
    __TEFLOOK_PIXELS_CONFIG__?: TrackingPixelsConfig;
  }
}

/**
 * Unified multi-platform storefront event dispatcher for Meta, TikTok, Google Ads / GA4, and Snapchat.
 */
export function trackEcommerceEvent(
  eventName: EcommercePixelEventName,
  payload: EcommerceEventPayload = {}
): void {
  if (typeof window === "undefined") return;

  const currency = payload.currency || "MAD";
  const value = Math.max(0, Math.round((Number(payload.value) || 0) * 100) / 100);
  const items = Array.isArray(payload.items) ? payload.items : [];
  const contentIds =
    payload.contentIds && payload.contentIds.length > 0
      ? payload.contentIds
      : items.length > 0
      ? items.map((i) => i.id).filter(Boolean)
      : payload.contentId
      ? [payload.contentId]
      : [];
  const numItems =
    typeof payload.numItems === "number" && payload.numItems > 0
      ? payload.numItems
      : items.reduce((acc, i) => acc + Math.max(1, Number(i.quantity) || 1), 0) ||
        (contentIds.length > 0 ? 1 : 0);

  const eventId =
    payload.eventId ||
    payload.orderId ||
    `${eventName.toLowerCase()}-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;

  const cfg = window.__TEFLOOK_PIXELS_CONFIG__;

  try {
    // 1. Meta / Facebook Pixel
    if (typeof window.fbq === "function") {
      if (eventName === "PageView") {
        window.fbq("track", "PageView", {}, { eventID: eventId });
      } else {
        const fbData: Record<string, any> = {
          currency,
          value,
          content_type: "product",
          ...(contentIds.length > 0 ? { content_ids: contentIds } : {}),
          ...(payload.contentName ? { content_name: payload.contentName } : {}),
          ...(payload.category ? { content_category: payload.category } : {}),
          ...(numItems > 0 ? { num_items: numItems } : {}),
          ...(items.length > 0
            ? {
                contents: items.map((i) => ({
                  id: i.id,
                  quantity: Math.max(1, i.quantity || 1),
                  item_price: i.price,
                })),
              }
            : {}),
        };
        window.fbq("track", eventName, fbData, { eventID: eventId });
      }
    }

    // 2. TikTok Pixel
    if (window.ttq && typeof window.ttq.track === "function") {
      if (eventName === "PageView") {
        window.ttq.page?.();
      } else {
        const ttEventName =
          eventName === "Purchase" ? "CompletePayment" : eventName;
        window.ttq.track(ttEventName, {
          currency,
          value,
          ...(contentIds[0] ? { content_id: contentIds[0] } : {}),
          ...(payload.contentName ? { content_name: payload.contentName } : {}),
          content_type: "product",
          ...(numItems > 0 ? { quantity: numItems } : {}),
          ...(items.length > 0
            ? {
                contents: items.map((i) => ({
                  content_id: i.id,
                  content_name: i.name,
                  quantity: Math.max(1, i.quantity || 1),
                  price: i.price,
                })),
              }
            : {}),
        });
      }
    }

    // 3. Google Analytics 4 + Google Ads Conversion
    if (typeof window.gtag === "function") {
      const gaItems =
        items.length > 0
          ? items.map((i) => ({
              item_id: i.id,
              item_name: i.name,
              price: i.price,
              quantity: Math.max(1, i.quantity || 1),
              ...(i.category ? { item_category: i.category } : {}),
            }))
          : contentIds.length > 0
          ? [
              {
                item_id: contentIds[0],
                item_name: payload.contentName || contentIds[0],
                price: value,
                quantity: Math.max(1, numItems || 1),
              },
            ]
          : [];

      if (eventName === "PageView") {
        if (cfg?.ga4_enabled && cfg.ga4_measurement_id) {
          window.gtag("event", "page_view", {
            page_path: payload.pagePath || window.location.pathname,
            send_to: cfg.ga4_measurement_id,
          });
        }
      } else if (eventName === "ViewContent") {
        window.gtag("event", "view_item", {
          currency,
          value,
          items: gaItems,
        });
      } else if (eventName === "AddToCart") {
        window.gtag("event", "add_to_cart", {
          currency,
          value,
          items: gaItems,
        });
      } else if (eventName === "InitiateCheckout") {
        window.gtag("event", "begin_checkout", {
          currency,
          value,
          items: gaItems,
        });
      } else if (eventName === "Purchase") {
        window.gtag("event", "purchase", {
          transaction_id: payload.orderId || eventId,
          currency,
          value,
          items: gaItems,
        });

        if (
          cfg?.google_enabled &&
          cfg.google_ads_id &&
          cfg.google_ads_conversion_label
        ) {
          window.gtag("event", "conversion", {
            send_to: `${cfg.google_ads_id}/${cfg.google_ads_conversion_label}`,
            value,
            currency,
            transaction_id: payload.orderId || eventId,
          });
        }
      }
    }

    // 4. Snapchat Pixel
    if (typeof window.snaptr === "function") {
      if (eventName === "PageView") {
        window.snaptr("track", "PAGE_VIEW");
      } else {
        const snapMap: Record<
          Exclude<EcommercePixelEventName, "PageView">,
          string
        > = {
          ViewContent: "VIEW_CONTENT",
          AddToCart: "ADD_CART",
          InitiateCheckout: "START_CHECKOUT",
          Purchase: "PURCHASE",
        };
        window.snaptr("track", snapMap[eventName], {
          currency,
          price: value,
          ...(contentIds.length > 0 ? { item_ids: contentIds } : {}),
          ...(numItems > 0 ? { number_items: numItems } : {}),
          ...(eventName === "Purchase"
            ? { transaction_id: payload.orderId || eventId }
            : {}),
        });
      }
    }
  } catch {
    // Analytics must never interrupt customer storefront experience
  }
}

export interface ParsedMetaTag {
  name?: string;
  property?: string;
  content: string;
}

/**
 * Safely extracts <meta name="..." content="..." /> or <meta property="..." content="..." />
 * tags from custom_head_scripts so Next.js RootLayout renders them natively inside <head>.
 */
export function extractMetaTagsFromHtml(rawHtml: string): ParsedMetaTag[] {
  if (!rawHtml || typeof rawHtml !== "string") return [];
  const tags: ParsedMetaTag[] = [];
  const metaRegex = /<meta\s+([^>]*?)\s*\/?>/gi;
  let match: RegExpExecArray | null;

  while ((match = metaRegex.exec(rawHtml)) !== null) {
    const attrs = match[1];
    const nameMatch = attrs.match(/\bname\s*=\s*["']([^"']+)["']/i);
    const propMatch = attrs.match(/\bproperty\s*=\s*["']([^"']+)["']/i);
    const contentMatch = attrs.match(/\bcontent\s*=\s*["']([^"']+)["']/i);
    if (contentMatch && (nameMatch || propMatch)) {
      tags.push({
        ...(nameMatch ? { name: nameMatch[1].trim() } : {}),
        ...(propMatch ? { property: propMatch[1].trim() } : {}),
        content: contentMatch[1].trim(),
      });
    }
  }
  return tags;
}

/**
 * Extracts inline JS blocks inside <script>...</script> from custom_head_scripts.
 */
export function extractScriptSnippetsFromHtml(rawHtml: string): {
  externalSrcs: string[];
  inlineCodes: string[];
} {
  if (!rawHtml || typeof rawHtml !== "string") {
    return { externalSrcs: [], inlineCodes: [] };
  }
  const externalSrcs: string[] = [];
  const inlineCodes: string[] = [];
  const scriptRegex = /<script([^>]*)>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;

  while ((match = scriptRegex.exec(rawHtml)) !== null) {
    const attrs = match[1] || "";
    const body = (match[2] || "").trim();
    const srcMatch = attrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
    if (srcMatch && srcMatch[1]) {
      externalSrcs.push(srcMatch[1].trim());
    } else if (body) {
      inlineCodes.push(body);
    }
  }
  return { externalSrcs, inlineCodes };
}
