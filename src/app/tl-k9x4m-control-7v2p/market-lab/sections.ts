type Field = {
  key: string;
  label: string;
  kind?: "number" | "url" | "notes";
  options?: readonly string[];
  required?: boolean;
  min?: number;
  max?: number;
  integer?: boolean;
};

type Section = {
  tab: string;
  title: string;
  sources: string;
  description: string;
  fields: readonly Field[];
};

export const niches = ["TefLook", "Beauty & Skincare", "General E-comm", "Custom"];
export const markets = ["MA", "US", "EU", "AF", "ASIA"];
const indicators = ["Observé", "Absent dans le relevé", "Indéterminé"];
const fit = ["Faible", "Moyen", "Fort", "Indéterminé"];

export const sections = {
  china: {
    tab: "China & Early Signals",
    title: "China & Early-Signal Radar",
    sources: "Douyin · Xiaohongshu · Kalodata",
    description: "Suivez les produits, formats et signaux de traction repérés en Chine.",
    fields: [
      { key: "subject", label: "Produit ou tendance", required: true },
      { key: "niche", label: "Niche", options: niches, required: true },
      { key: "customNiche", label: "Niche personnalisée" },
      { key: "traction", label: "Traction et période", kind: "notes" },
      { key: "format", label: "Format ou angle créatif", kind: "notes" },
      { key: "signal", label: "Signal précoce", kind: "notes" },
    ],
  },
  spy: {
    tab: "Multi-Market Spy",
    title: "Multi-Market Spy & Cloaked Radar",
    sources: "Minea · relevés de campagnes",
    description: "Comparez les campagnes par marché. Les indices relevés sur les pixels, redirections et clones servent à orienter la revue.",
    fields: [
      { key: "subject", label: "Campagne ou produit", required: true },
      { key: "market", label: "Marché", options: markets, required: true },
      { key: "pixels", label: "Indices pixels", options: indicators },
      { key: "redirects", label: "Indices redirections", options: indicators },
      { key: "clones", label: "Indices clones", options: indicators },
      { key: "evidence", label: "Observations et indices", kind: "notes" },
    ],
  },
  temu: {
    tab: "Temu & Fast Commerce",
    title: "Temu & Fast-Commerce Radar",
    sources: "Temu · marketplaces fast commerce",
    description: "Évaluez le rythme de vente, les possibilités de bundle, la pertinence du COD et les indices de saturation.",
    fields: [
      { key: "subject", label: "Produit", required: true },
      { key: "velocity", label: "Vélocité et période", kind: "notes" },
      { key: "bundleFit", label: "Potentiel bundle", options: fit },
      { key: "codFit", label: "Potentiel COD", options: fit },
      { key: "saturation", label: "Indice de saturation", kind: "notes" },
    ],
  },
  traffic: {
    tab: "Traffic & Overlap",
    title: "Traffic & Overlap Engine",
    sources: "Similarweb · Websimilar",
    description: "Comparez les domaines sur une période commune et documentez leurs audiences, canaux et technologies.",
    fields: [
      { key: "subject", label: "Domaine", required: true },
      { key: "period", label: "Période" },
      { key: "visits", label: "Visites estimées", kind: "number", min: 0, integer: true },
      { key: "trend", label: "Tendance du trafic" },
      { key: "channels", label: "Canaux et parts", kind: "notes" },
      { key: "comparedDomain", label: "Domaine comparé" },
      { key: "overlap", label: "Overlap d’audience (%)", kind: "number", min: 0, max: 100 },
      { key: "stack", label: "Tech stack", kind: "notes" },
    ],
  },
  verifier: {
    tab: "Zero-Storage Verifier",
    title: "Zero-Storage Live Verifier",
    sources: "Vérification manuelle par URL",
    description: "Ouvrez une URL d’image ou de produit et renseignez votre verdict. Les URL restent en mémoire pendant la session, avec export local à la demande.",
    fields: [
      { key: "kind", label: "Type d’URL", options: ["Image URL", "Product URL"], required: true },
      { key: "url", label: "URL", kind: "url", required: true },
      { key: "status", label: "Statut", options: ["Nouveau", "En hausse", "Brûlé", "Saturé"], required: true },
    ],
  },
  persona: {
    tab: "Persona IG",
    title: "Persona IG Intelligence Bot",
    sources: "Instagram · observations de profils publics",
    description: "Transformez vos relevés Instagram en hypothèses de contenu par persona.",
    fields: [
      { key: "subject", label: "Persona", required: true },
      { key: "profile", label: "Profil et besoins", kind: "notes" },
      { key: "accounts", label: "Comptes et tags", kind: "notes" },
      { key: "hooks", label: "Hooks observés", kind: "notes" },
      { key: "objections", label: "Objections et commentaires", kind: "notes" },
      { key: "gaps", label: "Content gaps", kind: "notes" },
    ],
  },
  sourcing: {
    tab: "Alibaba Sourcing",
    title: "Alibaba Sourcing & Benchmark Matrix",
    sources: "Alibaba · devis fournisseurs",
    description: "Comparez les offres par taux de marge unitaire. Convertissez les devis en MAD et regroupez les autres coûts unitaires, dont le transport, la douane et l’acquisition.",
    fields: [
      { key: "subject", label: "Produit ou offre fournisseur", required: true },
      { key: "price", label: "Prix Alibaba (MAD/unité)", kind: "number", min: 0, required: true },
      { key: "moq", label: "MOQ (unités)", kind: "number", min: 1, integer: true },
      { key: "weight", label: "Poids (g/unité)", kind: "number", min: 0 },
      { key: "sale", label: "Prix de vente cible (MAD)", kind: "number", min: 0.01, required: true },
      { key: "buffer", label: "Buffer COD/retours (MAD/unité)", kind: "number", min: 0, required: true },
      { key: "costs", label: "Autres coûts (MAD/unité)", kind: "number", min: 0, required: true },
    ],
  },
} satisfies Record<string, Section>;

export type SectionId = keyof typeof sections;
export const sectionIds = Object.keys(sections) as SectionId[];
export const sectionDefinition: Record<SectionId, Section> = sections;
