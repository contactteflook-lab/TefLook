import { z } from "zod";
import { isAnnouncementLink } from "@/lib/announcement";
import { sanitizeResearchHtml } from "@/lib/research-html";
import type { Locale } from "@/lib/teflook-language";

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

const layoutSchema = z.object({
  visible: z.boolean(),
  spacing: z.number().int().min(0).max(96),
  width: z.number().int().min(25).max(100),
  align: z.enum(["start", "center", "end"]),
  order: z.number().int().min(0).max(MAX_PRODUCT_BLOCKS - 1),
  height: z.number().int().min(100).max(1600),
});

const editorialFields = {
  title: z.string().trim().max(120),
  href: z.string().trim().max(2048).refine(isAnnouncementLink).optional(),
  linkLabel: z.string().trim().max(120).optional(),
};
const richTextFields = { html: z.string().max(18000) };
const altFields = { alt: z.string().trim().max(240) };
const videoFields = {
  video: z.string().trim().max(300).refine((value) => !value || !!youtubeVideoId(value)),
};
const codeFields = { ...richTextFields, css: z.string().max(12000), js: z.string().max(12000) };
const fields = {
  ...editorialFields,
  id: z.string().uuid(),
  mobile: layoutSchema,
  desktop: layoutSchema,
};
const media = {
  ...fields,
  mediaId: z.string().uuid().nullable(),
  src: z.string().max(2048),
  ...altFields,
  ar: z.object({ ...editorialFields, ...altFields }).partial().optional(),
};
const blockSchema = z.discriminatedUnion("type", [
  z.object({ ...fields, ...richTextFields, type: z.literal("richText"),
    ar: z.object({ ...editorialFields, ...richTextFields }).partial().optional() }),
  z.object({ ...media, type: z.literal("image") }),
  z.object({ ...media, type: z.literal("gif") }),
  z.object({ ...fields, ...videoFields, type: z.literal("youtube"),
    ar: z.object({ ...editorialFields, ...videoFields }).partial().optional() }),
  z.object({ ...fields, ...codeFields, type: z.literal("code"),
    ar: z.object({ ...editorialFields, ...codeFields }).partial().optional() }),
]);

export const productBlocksSchema = z.array(blockSchema).max(MAX_PRODUCT_BLOCKS).superRefine((blocks, context) => {
  if (new Set(blocks.map(({ id }) => id)).size !== blocks.length) {
    context.addIssue({ code: "custom", message: "Identifiants de blocs en double." });
  }
  blocks.forEach((block, index) => {
    if (block.type === "youtube" && !block.video && !block.ar?.video) {
      context.addIssue({ code: "custom", path: [index, "video"], message: "Saisissez un lien YouTube en FR ou en AR." });
    }
  });
});

export type ProductBlock = z.infer<typeof blockSchema>;
export type ProductBlockText = Partial<Record<"title" | "href" | "linkLabel" | "html" | "alt" | "video" | "css" | "js", string>>;
export type ProductBlockLayout = z.infer<typeof layoutSchema>;
export type ProductContentPublication = { revision: number; blocks: ProductBlock[] };

export function sanitizeProductRichText(html: string) {
  const sanitized = sanitizeResearchHtml(html);
  const text = sanitized.replace(/<[^>]*>/g, "").replace(/[\s\u200b\u200e\u200f\u2060\ufeff]/g, "");
  return text || /<(?:img|hr)(?:\s|>)/i.test(sanitized) ? sanitized : "";
}

export function localizeProductBlock(block: ProductBlock, locale: Locale): ProductBlock {
  const pick = (fr?: string, ar?: string) =>
    (locale === "ar" ? ar?.trim() || fr?.trim() : fr?.trim() || ar?.trim()) ?? "";
  const primary = locale === "ar" ? block.ar : block;
  const alternate = locale === "ar" ? block : block.ar;
  const link = primary?.href?.trim() ? primary : alternate;
  const common = { title: pick(block.title, block.ar?.title), href: link?.href, linkLabel: link?.linkLabel };
  switch (block.type) {
    case "richText":
      return { ...block, ...common, html: pick(sanitizeProductRichText(block.html), sanitizeProductRichText(block.ar?.html ?? "")) };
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
