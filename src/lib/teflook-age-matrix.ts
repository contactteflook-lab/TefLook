export const TEFLOOK_TARGET_AGE = { fr: "3–14 ans", ar: "3–14 سنة" } as const;

export const TEFLOOK_AGE_STAGES = [
  { fr: "3–5 ans", ar: "3–5 سنوات", focusFr: "Éveil et routine", focusAr: "إيقاظ وروتين" },
  { fr: "6–8 ans", ar: "6–8 سنوات", focusFr: "Confiance et discipline", focusAr: "ثقة وانضباط" },
  { fr: "9–14 ans", ar: "9–14 سنة", focusFr: "Résilience, concentration et personnalité", focusAr: "صلابة وتركيز وشخصية" },
] as const;

export const TEFLOOK_STAGE_SUMMARY = {
  fr: TEFLOOK_AGE_STAGES.map(({ fr, focusFr }) => `${fr} (${focusFr})`).join(", "),
  ar: TEFLOOK_AGE_STAGES.map(({ ar, focusAr }) => `${ar} (${focusAr})`).join("، "),
};

export const TEFLOOK_MATRIX_PROMPT = [
  `TefLook est une boutique marocaine d’outils et d’activités sans écran pour les enfants et jeunes adolescents de ${TEFLOOK_TARGET_AGE.fr} (${TEFLOOK_TARGET_AGE.ar}).`,
  "Les six piliers s’appliquent à tous les âges et à chacune des trois étapes : discipline et gestion de soi, intelligence émotionnelle, autonomie et compétences de vie, confiance et compétences sociales, créativité et imagination, pensée critique et résolution de problèmes.",
  `Étapes : ${TEFLOOK_STAGE_SUMMARY.fr}. En arabe : ${TEFLOOK_STAGE_SUMMARY.ar}.`,
  "Pour les 9–14 ans, parle d’outils, de projets, d’activités et de défis adaptés à leur âge. Évite le vocabulaire infantilisant comme « jouets » ou « toys » pour cette étape.",
  "Utilise un langage non clinique, sans promesse médicale : réduire le temps d’écran, renforcer la confiance, structurer la routine et accompagner votre enfant.",
].join(" ");

export const TEFLOOK_AGE_FAQ = {
  questionFr: "Quel est l'âge recommandé pour les kits TefLook ?",
  questionAr: "ما هو العمر الموصى به لمجموعات تيفلوك؟",
  answerFr: `Nos outils et activités sans écran s’adressent aux enfants et aux jeunes adolescents de ${TEFLOOK_TARGET_AGE.fr}. Les six piliers s’appliquent à tous les âges, à chacune des trois étapes : ${TEFLOOK_STAGE_SUMMARY.fr}. Chaque fiche produit indique l’âge recommandé.`,
  answerAr: `أدواتنا وأنشطتنا بعيدًا عن الشاشات موجهة للأطفال واليافعين من ${TEFLOOK_TARGET_AGE.ar}. تنطبق الركائز الست على جميع الأعمار في كل مرحلة من المراحل الثلاث: ${TEFLOOK_STAGE_SUMMARY.ar}. توضح صفحة كل منتج العمر الموصى به.`,
};

export function isTefLookAgeFaq(questionFr: string, questionAr: string): boolean {
  return questionFr.trim().replace(/’/g, "'") === TEFLOOK_AGE_FAQ.questionFr ||
    questionAr.trim() === TEFLOOK_AGE_FAQ.questionAr;
}
