import { z } from "zod";

export const RADAR_PILLARS = {
  discipline: {
    label: "Discipline & gestion de soi",
    fr: "routine enfant",
    ar: "تنظيم وقت الطفل",
    terms: ["routine", "discipline", "concentration", "organisation", "روتين", "تركيز", "تنظيم"],
  },
  emotions: {
    label: "Intelligence émotionnelle",
    fr: "émotions enfant",
    ar: "مشاعر الطفل",
    terms: ["émotion", "colère", "frustration", "calme", "مشاعر", "غضب", "عصبية"],
  },
  autonomy: {
    label: "Autonomie & compétences",
    fr: "autonomie enfant",
    ar: "استقلالية الطفل",
    terms: ["autonomie", "responsabilité", "motricité", "seul", "استقلالية", "مسؤولية", "مهارات"],
  },
  confidence: {
    label: "Confiance & compétences",
    fr: "confiance en soi enfant",
    ar: "الثقة بالنفس عند الأطفال",
    terms: ["confiance", "timidité", "estime", "ثقة", "الثقة", "خجل"],
  },
  creativity: {
    label: "Créativité & imagination",
    fr: "activité créative enfant",
    ar: "أنشطة إبداعية للأطفال",
    terms: ["créativité", "imagination", "créative", "dessin", "bricolage", "إبداع", "خيال", "رسم"],
  },
  critical: {
    label: "Pensée critique & résolution de problèmes",
    fr: "jeu logique enfant",
    ar: "ألعاب التفكير للأطفال",
    terms: ["logique", "énigme", "puzzle", "réflexion", "stratégie", "منطق", "تفكير", "ألغاز", "تركيب"],
  },
} as const;

export type RadarPillar = keyof typeof RADAR_PILLARS;
export const RADAR_PILLAR_IDS = Object.keys(RADAR_PILLARS) as RadarPillar[];
export const RADAR_LANGUAGES = ["FR", "AR", "FR+AR"] as const;

export const radarTopic = z.object({
  pillar: z.custom<RadarPillar>((value) => RADAR_PILLAR_IDS.includes(value as RadarPillar)).nullable(),
  keyword: z.string().trim().max(100),
  language: z.enum(RADAR_LANGUAGES),
}).refine((input) => input.pillar !== null || input.keyword.length > 0);

export const radarSuggestion = z.object({
  language: z.enum(["fr", "ar"]),
  query: z.string().trim().min(1).max(200),
});

export const CUSTOMER_THEMES = {
  price: { label: "Quel budget prévoir ?", pattern: /prix|budget|cher|dh|taman|bchhal|chhal|ثمن|تمن|غالي|بشحال|شحال/u },
  age: { label: "À quel âge le produit convient-il ?", pattern: /\bage\b|\bans\b|\b3am\b|suitable|عمر|سنوات|عام|سن مناسب/u },
  delivery: { label: "Quels sont les frais ou délais de livraison ?", pattern: /livraison|livrer|delai|transport|توصيل|الشحن|وقت التسليم/u },
  availability: { label: "Le produit est-il disponible ?", pattern: /disponib|stock|dispo|kayn|متوفر|متاح|واش كاين/u },
  usage: { label: "Comment jouer ou utiliser le produit ?", pattern: /comment|utilis|regles|notice|diffic|instructions|kifach|كيفاش|كيفية|طريقة|صعيب/u },
  quality: { label: "La qualité, les matériaux ou la sécurité sont-ils adaptés ?", pattern: /qualite|solide|securite|danger|materiau|جودة|خامة|امن|خطر/u },
  screen: { label: "Peut-on jouer sans écran ?", pattern: /ecran|tablette|screen|telephone|شاشة|هاتف|تابلت/u },
  results: { label: "Quelle compétence le jeu aide-t-il à développer ?", pattern: /competence|appren|progres|efficac|developp|educati|مهارة|تعلم|تطوير|فائدة/u },
  trust: { label: "Quelles sont les conditions de paiement ou de retour ?", pattern: /paiement|rembours|retour|confiance|garantie|دفع|استرجاع|ضمان/u },
  other: { label: "Autres questions ou objections sur le sujet", pattern: /[?؟]|combien|comment|pourquoi|est.ce|peut.on|question|demande|objection|hesit|refus|inquiet|probleme|diffic|cher|trop|impossible|bchhal|chhal|kifach|هل|واش|علاش|كيفاش|شحال|غالي|صعيب|مشكل|ما بغيت/u },
} as const;

export type CustomerTheme = keyof typeof CUSTOMER_THEMES;
export type CustomerSignal = { theme: CustomerTheme; whatsapp: number; persona: number };
export type RadarTopic = z.infer<typeof radarTopic>;
export type RadarSuggestion = z.infer<typeof radarSuggestion>;
export type RadarEvidence = {
  collectedAt: string;
  suggestions: RadarSuggestion[];
  signals: CustomerSignal[];
  notices: string[];
};

const analysisLine = z.string().trim().min(1).max(650);
export const radarAnalysis = z.object({
  solutions: z.array(analysisLine).min(1).max(5),
  gaps: z.array(analysisLine).min(1).max(5),
  ideas: z.array(z.object({
    name: z.string().trim().min(1).max(160),
    concept: analysisLine,
    validation: analysisLine,
  })).min(3).max(5),
});
export type RadarAnalysis = z.infer<typeof radarAnalysis>;
