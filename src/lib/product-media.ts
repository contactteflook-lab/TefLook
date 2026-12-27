export const MAX_PRODUCT_MEDIA = 10;
export const PRODUCT_VIDEO_MAX_BYTES = 20 * 1024 * 1024;
export const PRODUCT_VIDEO_EXTENSIONS = { "video/mp4": "mp4", "video/webm": "webm" } as const;
export const PRODUCT_IMAGE_PLACEHOLDER = "/images/Untitled Design.png";

export type ProductMediaItem = { url: string; position: number } & (
  | { type: "image" }
  | { type: "video"; posterUrl?: string }
);

type MediaSource = {
  media?: unknown;
  images?: unknown;
  image?: unknown;
  image_url?: unknown;
  imageUrl?: unknown;
};

const videoPath = /\.(?:mp4|webm)$/i;
const nonImagePath = /\.(?:mp4|webm|mov|m4v|mkv|ogv|avi|mpeg|mpg|m3u8|mpd)$/i;

function decodedPath(url: URL): string {
  try { return decodeURIComponent(url.pathname); } catch { return url.pathname; }
}

export function isProductVideoMime(mime: string): mime is keyof typeof PRODUCT_VIDEO_EXTENSIONS {
  return Object.hasOwn(PRODUCT_VIDEO_EXTENSIONS, mime);
}

export function isProductVideoUrl(value: string): boolean {
  const url = URL.canParse(value) ? new URL(value) : null;
  return Boolean(url && url.protocol === "https:" && !url.username && !url.password && videoPath.test(decodedPath(url)));
}

export function isProductImageUrl(value: string): boolean {
  if (/^data:image\/(?:png|jpeg|gif|webp|avif);base64,/i.test(value)) return true;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return false;
  const url = value.startsWith("/") && !value.startsWith("//")
    ? new URL(value, "https://teflook.com")
    : URL.canParse(value) ? new URL(value) : null;
  return Boolean(url && ["https:", "http:"].includes(url.protocol) && !url.username && !url.password
    && !nonImagePath.test(decodedPath(url)));
}

export function parseProductMediaItem(raw: unknown): ProductMediaItem | undefined {
  if (!raw || typeof raw !== "object") return;
  const { type, url, position, posterUrl } = raw as Record<string, unknown>;
  if (typeof url !== "string" || typeof position !== "number" || !Number.isSafeInteger(position) || position < 0) return;
  const src = url.trim();
  if (type === "image" && isProductImageUrl(src)) return { type, url: src, position };
  if (type !== "video" || !isProductVideoUrl(src)) return;
  if (posterUrl == null || (typeof posterUrl === "string" && !posterUrl.trim())) return { type, url: src, position };
  if (typeof posterUrl !== "string") return;
  const poster = posterUrl.trim();
  if (!isProductImageUrl(poster) || !/^(?:https:\/\/|\/)/i.test(poster)) return;
  return { type, url: src, position, posterUrl: poster };
}

export function getLegacyProductImages(product: MediaSource): string[] {
  let images = product.images;
  if (typeof images === "string" && images.trim().startsWith("[")) {
    try { images = JSON.parse(images); } catch { images = []; }
  }
  const edges = images && typeof images === "object" && "edges" in images ? images.edges : undefined;
  const entries: unknown[] = Array.isArray(images) ? images : Array.isArray(edges) ? edges : [images];
  const collected = new Set<string>();
  for (const entry of [...entries, product.image_url, product.imageUrl, product.image]) {
    const item = entry && typeof entry === "object" ? entry as { type?: unknown; url?: unknown; node?: { type?: unknown; url?: unknown } } : undefined;
    if (item?.type === "video" || item?.node?.type === "video") continue;
    const value = typeof entry === "string" ? entry : item?.url ?? item?.node?.url;
    if (typeof value === "string" && isProductImageUrl(value.trim())) collected.add(value.trim());
  }
  return [...collected];
}

export function getProductGalleryMedia(product: MediaSource): ProductMediaItem[] {
  if (!Array.isArray(product.media)) {
    return getLegacyProductImages(product).map((url, position) => ({ type: "image", url, position }));
  }
  return product.media.flatMap((entry) => parseProductMediaItem(entry) ?? []).sort((a, b) => a.position - b.position);
}

export function getProductCardCoverImage(product: MediaSource): string {
  return getProductGalleryMedia(product).find((item) => item.type === "image")?.url ?? PRODUCT_IMAGE_PLACEHOLDER;
}
