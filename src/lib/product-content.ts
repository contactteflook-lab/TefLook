import type { ProductBlock, ProductBlockLayout } from "@/lib/product-content-validation";
import type { Locale } from "@/lib/teflook-language";

export type { ProductBlock, ProductBlockLayout } from "@/lib/product-content-validation";

export const MAX_PRODUCT_BLOCKS = 16;
export const PRODUCT_MEDIA_LIMIT = 4 * 1024 * 1024;
export const PRODUCT_CONTENT_API = "/api/product-content";
export const ADMIN_PRODUCT_CONTENT_API = "/api/admin/product-content";

export const productBlockLabels = {
  richText: "Texte riche",
  image: "Image",
  gif: "GIF",
  youtube: "Vidéo YouTube",
  code: "Code personnalisé",
};

export function youtubeVideoId(value: string) {
  const validId = /^[\w-]{11}$/;
  const source = value.trim();
  if (validId.test(source)) return source;
  if (!URL.canParse(source)) return null;
  const url = new URL(source);
  if (!["http:", "https:"].includes(url.protocol)) return null;
  const host = url.hostname.replace(/^www\./, "");
  const [, route, id] = url.pathname.split("/");
  const candidate = host === "youtu.be" ? route
    : ["youtube.com", "m.youtube.com", "youtube-nocookie.com"].includes(host)
      ? route === "watch" ? url.searchParams.get("v") : ["embed", "shorts", "live"].includes(route) ? id : null
      : null;
  return candidate && validId.test(candidate) ? candidate : null;
}

export type ProductBlockText = Partial<Record<"title" | "href" | "linkLabel" | "html" | "alt" | "video" | "css" | "js", string>>;
export type ProductContentPublication = { revision: number; blocks: ProductBlock[] };

export function localizeProductBlock(block: ProductBlock, locale: Locale): ProductBlock {
  const pick = (fr?: string, ar?: string) =>
    (locale === "ar" ? ar?.trim() || fr?.trim() : fr?.trim() || ar?.trim()) ?? "";
  const primary = locale === "ar" ? block.ar : block;
  const alternate = locale === "ar" ? block : block.ar;
  const link = primary?.href?.trim() ? primary : alternate;
  const common = { title: pick(block.title, block.ar?.title), href: link?.href, linkLabel: link?.linkLabel };
  switch (block.type) {
    case "richText":
      return { ...block, ...common, html: pick(block.html, block.ar?.html) };
    case "image":
    case "gif":
      return { ...block, ...common, alt: pick(block.alt, block.ar?.alt) };
    case "youtube":
      return { ...block, ...common, video: pick(block.video, block.ar?.video) };
    case "code": {
      const [preferred, fallback] = locale === "ar" ? [block.ar, block] : [block, block.ar];
      // An HTML document and the code that targets it must use the same version.
      const code = [preferred?.html, preferred?.css, preferred?.js].some((value) => value?.trim()) ? preferred : fallback;
      return { ...block, ...common, html: code?.html ?? "", css: code?.css ?? "", js: code?.js ?? "" };
    }
  }
}

export function createProductBlock(type: ProductBlock["type"], order: number): ProductBlock {
  const layout: ProductBlockLayout = { visible: true, spacing: 16, width: 100, align: "center", order, height: 360 };
  const base = { id: crypto.randomUUID(), title: "", mobile: { ...layout }, desktop: { ...layout } };
  switch (type) {
    case "richText": return { ...base, type, html: "" };
    case "image":
    case "gif": return { ...base, type, mediaId: null, src: "", alt: "" };
    case "youtube": return { ...base, type, video: "" };
    case "code": return { ...base, type, html: "", css: "", js: "" };
  }
}
