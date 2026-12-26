export const KPI_PERIODS = [
  ["today", "Aujourd’hui"],
  ["yesterday", "Hier"],
  ["7d", "7 jours"],
  ["30d", "30 jours"],
  ["month", "Ce mois"],
] as const;

export const KPI_FILTERS = ["locale", "device", "source", "product", "city"] as const;
export type KpiPeriod = (typeof KPI_PERIODS)[number][0];
export type KpiFilter = (typeof KPI_FILTERS)[number];

export function parseKpiFilters(params: Pick<URLSearchParams, "get">) {
  const value = (key: KpiFilter) => (params.get(key) ?? "").trim().slice(0, 250);
  const locale = value("locale");
  const device = value("device");
  return {
    period: KPI_PERIODS.find(([id]) => id === params.get("period"))?.[0] ?? "7d",
    locale: locale === "fr" || locale === "ar" ? locale : "",
    device: device === "mobile" || device === "desktop" ? device : "",
    source: value("source"),
    product: value("product"),
    city: value("city"),
  };
}

export type KpiFilters = ReturnType<typeof parseKpiFilters>;

export const KPI_GROUPS = [
  {
    title: "Acquisition",
    metrics: [
      ["visitors", "Visiteurs uniques", "count"],
      ["sessions", "Sessions", "count"],
      ["newVisitors", "Nouveaux visiteurs", "count"],
      ["returningVisitors", "Visiteurs récurrents", "count"],
      ["engagement", "Taux d’engagement", "percent"],
      ["averageTime", "Temps engagé / session", "duration"],
    ],
  },
  {
    title: "Entonnoir e-commerce",
    metrics: [
      ["productViews", "Vues produit", "count"],
      ["cartAdds", "Ajouts panier", "count"],
      ["checkouts", "Checkouts ouverts", "count"],
      ["orders", "Commandes COD", "count"],
      ["conversion", "Taux de conversion", "percent"],
      ["whatsappClicks", "Clics WhatsApp", "count"],
    ],
  },
  {
    title: "Revenus, COD et Meta Ads",
    metrics: [
      ["gross", "CA brut", "money"],
      ["confirmed", "CA confirmé (livré inclus)", "money"],
      ["delivered", "CA livré", "money"],
      ["aov", "Panier moyen", "money"],
      ["confirmationRate", "Taux de confirmation", "percent"],
      ["returnRate", "Taux de retour / annulation", "percent"],
      ["adSpend", "Dépenses Meta Ads", "money"],
      ["cpa", "CPA Meta", "money"],
      ["grossRoas", "ROAS Meta brut", "ratio"],
      ["confirmedRoas", "ROAS Meta confirmé", "ratio"],
      ["deliveredRoas", "ROAS Meta livré", "ratio"],
    ],
  },
] as const;

export type KpiMetric = (typeof KPI_GROUPS)[number]["metrics"][number][0];
export type KpiValues = Record<KpiMetric, number | null>;
export interface KpiOption { value: string; label: string }
export interface KpiProduct extends KpiOption {
  views: number;
  cartAdds: number;
  orders: number;
  conversion: number | null;
  gross: number;
}
export interface KpiSource extends KpiOption {
  sessions: number;
  orders: number;
  gross: number;
}
export interface KpiCity extends KpiOption {
  orders: number;
  gross: number;
  confirmationRate: number | null;
}
export interface KpiDay { date: string; sessions: number; orders: number; gross: number }
export interface KpiWindow { start: string; end: string }

export interface KpiReport {
  current: KpiWindow;
  previous: KpiWindow;
  metrics: KpiValues;
  deltas: Partial<KpiValues>;
  days: KpiDay[];
  products: KpiProduct[];
  sources: KpiSource[];
  cities: KpiCity[];
  devices: { label: string; count: number }[];
  languages: { label: string; count: number }[];
  options: Record<"product" | "source" | "city", KpiOption[]>;
}
