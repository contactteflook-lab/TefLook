import { z } from "zod";
import { layoutMediaUrl, MAX_LAYOUT_SECTIONS, sectionLabels, SINGLETON_SECTIONS } from "@/lib/product-layout";
import { youtubeVideoId } from "@/lib/product-content";

const translated = (max: number) => z.object({ fr: z.string().max(max), ar: z.string().max(max) });
const seo = z.object({ title: translated(120), description: translated(320) });
const color = z.string().regex(/^#[a-f0-9]{6}$/i);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const sectionTypes = Object.keys(sectionLabels) as [keyof typeof sectionLabels, ...(keyof typeof sectionLabels)[]];

const sectionSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(sectionTypes),
  hidden: z.boolean(),
  device: z.enum(["all", "desktop", "mobile"]),
  align: z.enum(["start", "center", "end"]),
  top: int(0, 160),
  bottom: int(0, 160),
  background: z.union([color, z.literal("")]),
  title: translated(240),
  body: translated(20000),
  media: z.string().trim().max(2048),
  buy: z.object({
    price: z.boolean(), savings: z.boolean(), stock: z.boolean(), cod: z.boolean(),
    cart: z.boolean(), whatsapp: z.boolean(), sheen: z.boolean(),
    titleSize: int(16, 72), titleSpacing: int(0, 80),
  }),
}).refine(({ type, media }) =>
  !media || Boolean((type === "video" && youtubeVideoId(media)) || layoutMediaUrl(media)),
  "Lien média invalide.").transform((section) => section.type === "trust"
    ? { ...section, body: { fr: "", ar: "" } }
    : section);

export const productLayoutSchema = z.object({
  version: z.literal(1),
  sections: z.array(sectionSchema).max(MAX_LAYOUT_SECTIONS).refine((sections) =>
    new Set(sections.map(({ id }) => id)).size === sections.length &&
    SINGLETON_SECTIONS.every((type) => sections.filter((section) => section.type === type).length <= 1),
  "Certaines sections ne peuvent figurer qu’une fois."),
  theme: z.object({
    primary: color, accent: color, cta: color, scale: int(75, 150),
    radius: int(0, 48), spacing: int(0, 64), shadow: int(0, 48),
  }),
  seo,
});

const revision = int(0, 2147483646);
const product = z.object({
  slug: z.string().trim().min(1).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  sku: z.string().trim().max(120),
  stock: int(0, 2147483647),
  comparePrice: z.number().min(0).max(99999999).nullable(),
}).partial();

export const productLayoutActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("duplicate"), sourceId: z.string().trim().min(1).max(200), revision, product, seo }),
  z.object({ action: z.enum(["draft", "publish"]), revision, draft: z.object({ layout: productLayoutSchema, product }) }),
]);
