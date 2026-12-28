import { z } from "zod";
import { marketSchema, researchDetailsSchema, researchSectionSchema, scopeSchema } from "./market-model";

const id = z.string().uuid();
export const researchName = z.string().trim().min(1).max(160);
const sessionFields = { id, name: researchName };
const version = { revision: z.number().int().min(1).max(2147483646), receipt: id };
const content = z.object({
  market: marketSchema,
  research_details: researchDetailsSchema.nullish(),
});

export const libraryCommand = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"), ...sessionFields, scope: scopeSchema, folder_id: id.nullable(),
    content: content.optional(), archived: z.boolean().optional(),
  }),
  z.object({ action: z.literal("rename"), ...sessionFields }),
  z.object({ action: z.literal("duplicate"), ...sessionFields, source: id }),
  z.object({ action: z.literal("move"), ids: z.array(id).min(1).max(200), folder_id: id.nullable() }),
  z.object({ action: z.literal("archive"), id, archived: z.boolean() }),
  z.object({ action: z.literal("delete"), id }),
  z.object({ action: z.enum(["create-folder", "rename-folder"]), ...sessionFields }),
  z.object({ action: z.literal("delete-folder"), id }),
  z.object({ action: z.literal("workspace"), id, market: marketSchema, ...version }),
  z.object({ action: z.literal("research-section"), id, research_details: researchSectionSchema, ...version }),
]);

export type LibraryCommand = z.infer<typeof libraryCommand>;
export type SessionSave = Extract<LibraryCommand, { action: "workspace" | "research-section" }>;
export type CatalogCommand = Exclude<LibraryCommand, SessionSave>;
export type ResearchFolder = { id: string; name: string };
export type ResearchSession = z.infer<typeof scopeSchema> & {
  id: string;
  name: string;
  folder_id: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
};
export type ResearchCatalog = { folders: ResearchFolder[]; sessions: ResearchSession[] };
export type LibraryAccess = { userId: string; canEdit: boolean } &
  ({ available: false } | ({ available: true } & ResearchCatalog));

export const sessionColumns = "id,name,track,country,topic,folder_id,created_at,updated_at,archived_at";
export const snapshotColumns = "market,revision,receipt,research_details";
