import { z } from "zod";

export const adFormats = ["Spark Ads", "Non-Spark Ads"] as const;
export const adObjectives = ["Conversions + Lead Generation", "Conversions", "Lead Generation", "Product Sales", "Catalog Sales"] as const;
export const adDays = ["7", "30", "180"] as const;
export const likeRanges = ["0 - 1K", "1K - 10K", "10K - 50K", "50K - 200K", "200K+"] as const;

export const linkField = z.string().max(4096);
const name = z.string().max(500);
const baseAd = z.object({
  id: z.string().uuid(), storeName: name, productName: name, adLink: linkField,
  discovery: z.enum(["verified", "search-ready"]).optional(),
  source: z.literal("extension").optional(),
});
export const tiktokAd = baseAd.extend({
  format: z.enum(adFormats).optional(),
  objective: z.enum(adObjectives).optional(),
  days: z.enum(adDays).optional(),
  likes: z.enum(likeRanges).optional(),
  exactLikes: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  brandName: name,
});
export const facebookAd = baseAd.extend({
  productLink: linkField,
  productVerified: z.literal(true).optional(),
  images: z.array(linkField.refine((value) => Boolean(imageUrl(value)))).max(3),
  thumbnail: linkField.refine((value) => Boolean(imageUrl(value))).optional(),
  duplicationCount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
});

export type TikTokAd = z.infer<typeof tiktokAd>;
export type FacebookAd = z.infer<typeof facebookAd>;
export type AdPlatform = "tiktok" | "facebook";
export type LinkStatus = "verified" | "invalid" | "blocked";
export type AdVerification = {
  adStatus?: LinkStatus;
  productStatus?: LinkStatus;
  productName?: string;
  storeName?: string;
  productLink?: string;
  isProduct?: boolean;
  images?: string[];
};

export function webUrl(value: string, base?: URL) {
  try {
    const url = new URL(value.trim(), base);
    if ((url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password && url.href.length <= 4096) {
      return url;
    }
  } catch { /* The URL may still be incomplete. */ }
}

export function imageUrl(value: string, base?: URL) {
  const url = webUrl(value, base);
  if (!url || url.port) return;
  const host = url.hostname.replace(/\.$/, "");
  if (/\.[a-z][a-z\d-]*$/i.test(host) && !/\.(?:internal|local|localhost|lan|home\.arpa)$/i.test(host)) return url;
}

export function adDetailUrl(platform: AdPlatform, value: string) {
  const url = webUrl(value);
  if (!url || url.protocol !== "https:" || url.port) return;
  if (platform === "facebook") {
    if ((url.hostname === "facebook.com" || url.hostname.endsWith(".facebook.com"))
      && /^\/ads\/library\/?$/.test(url.pathname) && /^\d+$/.test(url.searchParams.get("id") ?? "")) return url;
  } else if (url.hostname === "ads.tiktok.com"
    && /^\/business\/creativecenter\/topads\/\d+(?:\/pc\/[\w-]+)?\/?$/.test(url.pathname)) return url;
}

export const adDiscoveryBatchSize = 6;
export const adDiscoveryTimeoutMs = 6_000;
export const adKeyword = z.object({ keyword: z.string().trim().min(1).max(250), product: z.string().trim().max(250) });
export type AdKeyword = z.infer<typeof adKeyword>;
export type AdDiscoveryResult<T> = { ads: T[]; notice?: string };

export function adSearchUrl(platform: AdPlatform, keyword: string, country: string, days: NonNullable<TikTokAd["days"]> = "7",
  sales?: { format: NonNullable<TikTokAd["format"]>; objectives: string; likes?: string }) {
  if (platform === "facebook") {
    return `https://www.facebook.com/ads/library/?${new URLSearchParams({
      q: keyword, country, active_status: "active", ad_type: "all", search_type: "keyword_unordered",
    })}`;
  }
  return `https://ads.tiktok.com/business/creativecenter/inspiration/topads/pc/en?${new URLSearchParams({
    keyword, region: country, period: days,
    ...(sales && { object: sales.objectives, adFormat: sales.format === "Spark Ads" ? "1" : "2",
      orderBy: "like", ...(sales.likes && { like: sales.likes }) }),
  })}`;
}

export function likesRange(count: number): TikTokAd["likes"] {
  const index = [1_000, 10_000, 50_000, 200_000].findIndex((limit) => count < limit);
  return likeRanges[index < 0 ? 4 : index];
}
