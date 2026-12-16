import { adDays, adDetailUrl, adFormats, adObjectives, imageUrl, likeRanges, likesRange, webUrl, type FacebookAd, type TikTokAd } from "./market-ad-model";

const labels = new Map(Object.entries({
  "brand name": "brandName", brand: "brandName", advertiser: "brandName",
  "store name": "storeName", store: "storeName", "nom de la boutique": "storeName",
  "product name": "productName", "product title": "productName", "nom du produit": "productName",
  "link ad": "adLink", "ad link": "adLink", "ad url": "adLink", "lien de la publicité": "adLink",
  "product page link": "productLink", "product url": "productLink", "product page": "productLink", "website url": "productLink",
  "product imgbb": "images", "product image": "images", "product images": "images", "image url": "images",
  "ad format": "format", format: "format", objective: "objective", "campaign objective": "objective",
  days: "days", "time frame": "days", likes: "likes", "exact likes": "exactLikes",
  "library id": "libraryId", "id de la bibliothèque": "libraryId",
}));

function readPaste(text: string) {
  const fields = new Map<string, string>();
  let pending: string | undefined;
  for (const line of text.split(/\r?\n/).map((value) => value.trim()).filter(Boolean)) {
    const match = /^([^:\t：]+)(?:[:\t：]\s*(.*))?$/.exec(line);
    const key = match && labels.get(match[1].trim().toLowerCase());
    if (key) {
      const value = match?.[2]?.trim();
      if (value) fields.set(key, value);
      pending = value ? undefined : key;
    } else if (pending) {
      fields.set(pending, line);
      pending = undefined;
    }
  }
  const urlTokens = (value: string) => [...value.matchAll(/https?:\/\/[^\s<>"“”]+/gi)].map(([url]) => url.replace(/[),.;]+$/, ""));
  const field = (key: string) => fields.get(key)?.slice(0, 500);
  const links = [...new Set(urlTokens(text))];
  const firstUrl = (key: string) => urlTokens(fields.get(key) ?? "").find((value) => webUrl(value));
  return { fields, field, links, firstUrl, urlTokens };
}

export function parseTikTokPaste(text: string): Partial<TikTokAd> {
  const { fields, field, links, firstUrl } = readPaste(text);
  const parsed: Partial<TikTokAd> = {};
  const adLink = [firstUrl("adLink"), ...links].find((url) => url && adDetailUrl("tiktok", url));
  if (adLink) parsed.adLink = adLink;
  for (const key of ["brandName", "storeName", "productName"] as const) {
    const value = field(key);
    if (value) parsed[key] = value;
  }
  const format = adFormats.find((value) => value.toLowerCase() === field("format")?.toLowerCase());
  if (format) parsed.format = format;
  const objective = adObjectives.find((value) => value.toLowerCase() === field("objective")?.toLowerCase());
  if (objective) parsed.objective = objective;
  const days = adDays.find((value) => new RegExp(`^(?:last )?${value}(?:\\s*(?:days?|d|j))?$`, "i").test(field("days") ?? ""));
  if (days) parsed.days = days;
  const likes = fields.get("likes")?.toUpperCase().replace(/[–—]/g, "-").replace(/\s*-\s*/g, " - ");
  const range = likeRanges.find((value) => value === likes);
  if (range) parsed.likes = range;
  const count = (fields.get("exactLikes") ?? likes ?? "").replace(/[,\s\u202f]/g, "");
  if (/^\d+$/.test(count) && Number.isSafeInteger(Number(count))) {
    parsed.exactLikes = Number(count);
    parsed.likes ??= likesRange(parsed.exactLikes);
  }
  return parsed;
}

export function parseFacebookPaste(text: string): Partial<FacebookAd> {
  const { field, links, firstUrl, urlTokens, fields } = readPaste(text);
  const parsed: Partial<FacebookAd> = {};
  const id = field("libraryId");
  const adLink = [firstUrl("adLink"), ...links].find((url) => url && adDetailUrl("facebook", url));
  if (adLink) parsed.adLink = adLink;
  else if (id && /^\d+$/.test(id)) parsed.adLink = `https://www.facebook.com/ads/library/?id=${id}`;
  for (const key of ["storeName", "productName"] as const) {
    const value = field(key);
    if (value) parsed[key] = value;
  }
  const images = new Set(urlTokens(fields.get("images") ?? "").filter((url) => imageUrl(url)));
  for (const link of links) {
    const url = imageUrl(link);
    if (url && /\.(?:avif|gif|jpe?g|png|webp)$/i.test(url.pathname)) images.add(link);
  }
  if (images.size) parsed.images = [...images].slice(0, 3);
  const productLink = firstUrl("productLink") ?? links.find((link) => {
    const url = webUrl(link);
    return url && !images.has(link) && !/(^|\.)(?:facebook\.com|fb\.com|fbcdn\.net|tiktok\.com|imgbb\.com|ibb\.co)$/i.test(url.hostname);
  });
  if (productLink) parsed.productLink = productLink;
  return parsed;
}
