import { z } from "zod";

export const AVATARS = ["👩🏽", "👨🏽", "👩🏻‍🦱", "👨🏾‍🦱", "👩🏽‍🦳", "👨🏻‍🦳", "👩🏻‍🦰", "👨🏽‍🦲", "🧕🏽", "🧑🏾"];
export const INCLUSIVE_FIELDS = {
  age: "Âge et génération",
  gender: "Genre et identité",
  family: "Situation familiale",
  language: "Langue et aisance de lecture",
  accessibility: "Accessibilité et handicap",
  sensory: "Besoins sensoriels",
  learning: "Besoins d’apprentissage",
  culture: "Culture et références",
  budget: "Budget et accessibilité du prix",
  digital: "Accès et autonomie numériques",
  mobility: "Mobilité et accès à la livraison",
  availability: "Horaires et disponibilité",
};
export const LIFESTYLE_FIELDS = {
  city: "Ville au Maroc",
  neighborhood: "Type de quartier",
  income: "Revenus et niveau de vie",
  platforms: "Réseaux sociaux actifs",
  stores: "Marjane / Carrefour et 7wanet",
  priorities: "Essentiels et achats plaisir",
  decision: "Décideur de l’achat",
  travel: "Déplacements et voyages",
  online: "Expérience d’achat en ligne",
};
export const PERIODS = {
  daily: "Quotidien", week: "Semaine", weekend: "Week-end",
  summer: "Été", winter: "Hiver", school: "Rentrée",
};
export const TIMES = { morning: "Matin", afternoon: "Après-midi", evening: "Soir" };
export const VERDICTS = { s7i7a: "S7i7a", ghalta: "Ghalta", unknown: "I don't know" };
export const RAW_DATA_CHANNELS = ["WhatsApp", "Instagram", "TikTok", "Commandes", "Terrain", "Sondage", "Autre"] as const;
export const MAX_ENRICHMENT_ENTRIES = 100;
export const PRIORITY_TIERS = [
  { value: 1, label: "ICP Principal" },
  { value: 2, label: "Fort Potentiel" },
  { value: 3, label: "Secondaire" },
  { value: 4, label: "Faible Priorité / Difficile à convertir" },
] as const;
export type PriorityTier = (typeof PRIORITY_TIERS)[number]["value"];
export const PERSONA_TYPES = ["Parents", "Famille / Cadeau", "Éducatif / École", "Sensible au prix"] as const;
export const priorityLabel = (tier: PriorityTier) => PRIORITY_TIERS[tier - 1].label;
export const comparePersonaPriority = (a: Persona, b: Persona) =>
  a.priority_tier - b.priority_tier || a.name.localeCompare(b.name, "fr");
export const PERSONA_AUDIO_MAX_BYTES = 4 * 1024 * 1024;
export const PERSONA_AUDIO_EXTENSIONS = [".mp3", ".ogg", ".opus", ".m4a", ".wav", ".webm"] as const;

const uuid = z.string().uuid();
const text = (max: number) => z.string().trim().max(max);
const required = (max: number) => text(max).min(1);
const fields = (labels: Record<string, string>) =>
  z.object(Object.fromEntries(Object.keys(labels).map((key) => [key, text(600).optional()])));
const position = z.object({ x: z.number().finite(), y: z.number().finite() });
const profileDetails = z.object({
  name: required(100), avatar: z.number().int().min(0).max(AVATARS.length - 1),
  who: text(1500), goals: text(1500), barriers: text(1500),
  inclusive: fields(INCLUSIVE_FIELDS), lifestyle: fields(LIFESTYLE_FIELDS),
});
const personaDetails = profileDetails.extend({
  priority_tier: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  persona_type: text(100),
  conversion_difficulty_note: text(1200),
});
const boardKind = z.enum(["note", "frame"]);
const boardDetails = z.object({
  title: required(100), body: text(1200),
  width: z.number().int().min(160).max(3000), height: z.number().int().min(120).max(2000),
});
const routineDetails = z.object({
  period: z.enum(["daily", "week", "weekend", "summer", "winter", "school"]),
  time_of_day: z.enum(["morning", "afternoon", "evening"]),
  title: required(100), bullets: z.array(required(400)).min(1).max(10),
});
const rawDataDetails = z.object({
  title: required(160), source_channel: z.enum(RAW_DATA_CHANNELS), content: required(8000),
  linked_persona_id: uuid.nullable(), tags: z.array(required(50)).max(20),
});
export const personaEnrichment = profileDetails.omit({ avatar: true }).extend({
  routines: z.array(routineDetails).max(12),
});
export const predictionContent = z.object({
  reaction: required(1600), hypothesis: required(1600), rationale: required(2000), test: required(1600),
});

export const personaAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("createPersona"), id: uuid, details: personaDetails, position }),
  z.object({ action: z.literal("editPersona"), id: uuid, details: personaDetails }),
  z.object({ action: z.literal("move"), id: uuid, kind: z.enum(["persona", "note", "frame"]), position }),
  z.object({ action: z.literal("createItem"), id: uuid, kind: boardKind, details: boardDetails, position }),
  z.object({ action: z.literal("editItem"), id: uuid, details: boardDetails }),
  z.object({ action: z.literal("deleteItem"), id: uuid }),
  z.object({ action: z.literal("createRoutine"), id: uuid, persona_id: uuid, details: routineDetails }),
  z.object({ action: z.literal("editRoutine"), id: uuid, details: routineDetails }),
  z.object({ action: z.literal("deleteRoutine"), id: uuid }),
  z.object({ action: z.literal("createRawData"), id: uuid, details: rawDataDetails }),
  z.object({ action: z.literal("editRawData"), id: uuid, details: rawDataDetails }),
  z.object({ action: z.literal("deleteRawData"), id: uuid }),
  z.object({ action: z.literal("enrichPersona"), id: uuid, persona_id: uuid.nullable(),
    raw_data_ids: z.array(uuid).min(1).max(MAX_ENRICHMENT_ENTRIES).refine((ids) => new Set(ids).size === ids.length),
  }),
  z.object({ action: z.literal("predict"), id: uuid, persona_id: uuid, question: required(1000) }),
  z.object({ action: z.literal("validate"), id: uuid, verdict: z.enum(["s7i7a", "ghalta", "unknown"]), remark: required(1200) }),
]);

export type PersonaAction = z.infer<typeof personaAction>;
export type Position = z.infer<typeof position>;
export type PersonaDetails = z.infer<typeof personaDetails>;
export type Persona = PersonaDetails & Position & { id: string };
export type BoardItem = z.infer<typeof boardDetails> & Position & { id: string; kind: z.infer<typeof boardKind> };
export type RoutineDetails = z.infer<typeof routineDetails>;
export type Routine = RoutineDetails & { id: string; persona_id: string };
export type RawDataDetails = z.infer<typeof rawDataDetails>;
export type RawData = RawDataDetails & { id: string; created_at: string };
export type PersonaEnrichment = z.infer<typeof personaEnrichment>;
export type EnrichmentResult = { persona: Persona; routines: Routine[]; rawData: RawData[]; source: Prediction["source"] };
export type Prediction = Omit<z.infer<typeof predictionContent>, "reaction"> & {
  reaction: string | null;
  id: string; persona_id: string; question: string; source: "gemini" | "fallback"; created_at: string;
};
export type Remark = { prediction_id: string; verdict: keyof typeof VERDICTS; remark: string; updated_at: string };
export type PersonaBoard = {
  personas: Persona[]; items: BoardItem[]; routines: Routine[];
  predictions: Prediction[]; remarks: Remark[];
  rawData: RawData[];
  canEdit: boolean; geminiConfigured: boolean;
};
