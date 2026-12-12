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
export const VERDICTS = { s7i7a: "S7i7a", ghalta: "Ghalta" };

const uuid = z.string().uuid();
const text = (max: number) => z.string().trim().max(max);
const required = (max: number) => text(max).min(1);
const fields = (labels: Record<string, string>) =>
  z.object(Object.fromEntries(Object.keys(labels).map((key) => [key, text(600).optional()])));
const position = z.object({ x: z.number().finite(), y: z.number().finite() });
const personaDetails = z.object({
  name: required(100), avatar: z.number().int().min(0).max(AVATARS.length - 1),
  who: text(1500), goals: text(1500), barriers: text(1500),
  inclusive: fields(INCLUSIVE_FIELDS), lifestyle: fields(LIFESTYLE_FIELDS),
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
export const predictionContent = z.object({
  hypothesis: required(1600), rationale: required(2000), test: required(1600),
});

export const personaAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("createPersona"), id: uuid, details: personaDetails, position }),
  z.object({ action: z.literal("editPersona"), id: uuid, details: personaDetails }),
  z.object({ action: z.literal("setPrimary"), id: uuid }),
  z.object({ action: z.literal("move"), id: uuid, kind: z.enum(["persona", "note", "frame"]), position }),
  z.object({ action: z.literal("createItem"), id: uuid, kind: boardKind, details: boardDetails, position }),
  z.object({ action: z.literal("editItem"), id: uuid, details: boardDetails }),
  z.object({ action: z.literal("deleteItem"), id: uuid }),
  z.object({ action: z.literal("createRoutine"), id: uuid, persona_id: uuid, details: routineDetails }),
  z.object({ action: z.literal("editRoutine"), id: uuid, details: routineDetails }),
  z.object({ action: z.literal("deleteRoutine"), id: uuid }),
  z.object({ action: z.literal("predict"), id: uuid, persona_id: uuid, question: required(1000) }),
  z.object({ action: z.literal("validate"), id: uuid, verdict: z.enum(["s7i7a", "ghalta"]), remark: required(1200) }),
]);

export type PersonaAction = z.infer<typeof personaAction>;
export type Position = z.infer<typeof position>;
export type PersonaDetails = z.infer<typeof personaDetails>;
export type Persona = PersonaDetails & Position & { id: string; is_primary: boolean };
export type BoardItem = z.infer<typeof boardDetails> & Position & { id: string; kind: z.infer<typeof boardKind> };
export type RoutineDetails = z.infer<typeof routineDetails>;
export type Routine = RoutineDetails & { id: string; persona_id: string };
export type Prediction = z.infer<typeof predictionContent> & {
  id: string; persona_id: string; question: string; source: "gemini" | "fallback"; created_at: string;
};
export type Remark = { prediction_id: string; verdict: keyof typeof VERDICTS; remark: string; updated_at: string };
export type PersonaBoard = {
  personas: Persona[]; items: BoardItem[]; routines: Routine[];
  predictions: Prediction[]; remarks: Remark[];
  canEdit: boolean; geminiConfigured: boolean;
};
