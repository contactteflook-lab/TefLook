import { z } from "zod";
import { isAnnouncementLink } from "@/lib/announcement";
import { MAX_PRODUCT_BLOCKS, youtubeVideoId } from "@/lib/product-content";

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

export const productContentPublicationSchema = z.object({
  revision: z.number().int().min(0).max(2147483646),
  blocks: productBlocksSchema,
});

export type ProductBlock = z.infer<typeof blockSchema>;
export type ProductBlockLayout = z.infer<typeof layoutSchema>;
