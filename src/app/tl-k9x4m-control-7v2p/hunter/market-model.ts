import { z } from "zod";
import { parseCsvText } from "@/lib/data-transfer";

export const countries = [
  ["MA", "Maroc"], ["SA", "Arabie saoudite"], ["AE", "Émirats arabes unis"],
  ["FR", "France"], ["US", "États-Unis"], ["GB", "Royaume-Uni"], ["CA", "Canada"],
  ["BE", "Belgique"], ["DE", "Allemagne"], ["ES", "Espagne"], ["IT", "Italie"],
  ["EG", "Égypte"], ["TR", "Turquie"], ["KW", "Koweït"], ["QA", "Qatar"],
  ["TN", "Tunisie"], ["DZ", "Algérie"],
] as const;

export const scopeSchema = z.object({
  track: z.enum(["24h", "7j"]),
  country: z.string().regex(/^[A-Z]{2}$/),
  topic: z.enum(["teflook", "mixed"]),
});
export type MarketScope = z.infer<typeof scopeSchema>;
export const defaultScope: MarketScope = { track: "24h", country: "MA", topic: "teflook" };
export const scopeKey = (scope: MarketScope) => `${scope.track}:${scope.country}:${scope.topic}`;

const field = z.string().max(40_000);
const term = z.string().trim().min(1).max(250);
const id = z.string().uuid();
const trend = z.object({
  id, keyword: term, rising: field, questions: field, suggestions: field,
  origin: z.literal("ai").optional(),
  verdict: z.enum(["strong", "doubtful", "off-topic"]).optional(),
});
const monthly = z.object({ keyword: term, final: field, questions: field, manual: z.boolean() });
const city = z.object({
  id, name: z.string().max(150), geo: z.string().max(30), keywords: field,
  related: z.array(z.object({ keyword: term, value: field })),
});
const cityResearch = z.object({
  keyword: term, cities: z.array(city), ordered: field.nullable(), product: field,
  status: z.enum(["", "Win", "Test", "Drop"]),
});
export const citySources = ["trends", "monthly", "final"] as const;
export type CitySource = typeof citySources[number];

export const semrushLabels = {
  volume: "Volume",
  global: "Global Volume",
  difficulty: "Keyword Difficulty (KD %)",
  variations: "Keyword Variations",
  keywords: "Keywords",
  questions: "Questions",
  questionKeywords: "KEYWORD QUESTIONS",
} as const;
export type Metrics = Partial<Record<keyof typeof semrushLabels, string>>;
const metrics = z.object({
  volume: field, global: field, difficulty: field, variations: field,
  keywords: field, questions: field, questionKeywords: field,
}).partial();
export const marketSchema = z.object({
  trends: z.array(trend),
  monthly: z.array(monthly),
  cities: z.object({ trends: z.array(cityResearch), monthly: z.array(cityResearch), final: z.array(cityResearch) }),
  curated: z.array(z.object({ keyword: term, product: field, questions: field })),
  semrush: z.array(z.object({
    keyword: term, metrics, estimate: z.object({
      demand: z.enum(["faible", "moyenne", "forte", "indéterminée"]),
      rationale: field, keywords: z.array(term), questions: z.array(term),
    }).optional(),
  })),
});
export type Market = z.infer<typeof marketSchema>;
export type Trend = z.infer<typeof trend>;
export type AutoTrendsResult = {
  scanned: number;
  kept: { keyword: string; verdict: "strong" | "doubtful" }[];
  notice: string;
};
export type Monthly = z.infer<typeof monthly>;
export type City = z.infer<typeof city>;
export type CityResearch = z.infer<typeof cityResearch>;
export type Estimate = NonNullable<Market["semrush"][number]["estimate"]>;
export type Snapshot = { revision: number; receipt: string | null; market: Market };
export const emptyMarket: Market = {
  trends: [], monthly: [], cities: { trends: [], monthly: [], final: [] }, curated: [], semrush: [],
};

export const keyOf = (value: string) => value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
export const lines = (value: string) => value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
export const unique = (values: string[]) => {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = keyOf(value);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export function parseKeywordImport(value: string) {
  const header = lines(value.replace(/^\uFEFF/, ""))[0] ?? "";
  const keywordHeader = /^(?:trends?|keyword\b[^,;]*|mot[- ]cl[ée]\b[^,;]*|requ[êe]te\b[^,;]*)$/i;
  const columns = header.split(/[,;]/).map((cell) => cell.trim().replace(/^"|"$/g, ""));
  const index = columns.findIndex((cell) => keywordHeader.test(cell));
  if (index >= 0) {
    return unique(parseCsvText(value).map((row) => row[columns[index]] ?? ""));
  }
  return unique(lines(value.replace(/^\uFEFF/, "")).map((line) => line.replace(/^"|"$/g, "").replace(/""/g, '"')));
}

export function upsertKeyword<T extends { keyword: string }>(rows: T[], row: T): T[] {
  const key = keyOf(row.keyword);
  const index = rows.findIndex((item) => keyOf(item.keyword) === key);
  return index === -1 ? [...rows, row] : rows.map((item, i) => i === index ? row : item);
}

export function trendsLink(geo: string, keyword: string, date: string) {
  return `https://trends.google.com/trends/explore?date=${encodeURIComponent(date)}&geo=${encodeURIComponent(geo)}&q=${encodeURIComponent(keyword)}`;
}

export const trackDate = (track: MarketScope["track"]) => track === "24h" ? "now 1-d" : "now 7-d";
export const validGeo = (country: string, value: string) => new RegExp(`^${country}-[A-Z0-9]+(?:-[A-Z0-9]+)*$`).test(value.trim().toUpperCase());

function rankedTerms(value: string) {
  return lines(value).map((line) => {
    const [keyword, score] = line.split(/\s*[|\t]\s*/, 2);
    const number = Number(score?.replace(/[\s\u202f]/g, "").replace(",", ".").replace(/%$/, ""));
    return { keyword: keyword.trim(), score: Number.isFinite(number) && score ? number : -1 };
  }).filter(({ keyword }) => keyword && keyword.length <= 250);
}

export const extractedTerms = (value: string) => unique(rankedTerms(value).map(({ keyword }) => keyword));
export const activeTrends = (market: Market) => market.trends.filter((row) => row.verdict !== "off-topic");

export function monthlyRows(market: Market) {
  const research = new Map(market.monthly.map((row) => [keyOf(row.keyword), row]));
  return unique([
    ...activeTrends(market).flatMap((row) => extractedTerms(row.rising)),
    ...market.monthly.filter((row) => row.manual).map((row) => row.keyword),
  ]).map((keyword): Monthly => research.get(keyOf(keyword)) ?? { keyword, final: "", questions: "", manual: false });
}

export function cityRows(market: Market, source: CitySource): CityResearch[] {
  const rows = new Map(market.cities[source].map((row) => [keyOf(row.keyword), row]));
  const monthly = monthlyRows(market);
  const keywords = {
    trends: activeTrends(market).map((row) => row.keyword),
    monthly: monthly.map((row) => row.keyword),
    final: monthly.flatMap((row) => extractedTerms(row.final)),
  }[source];
  return unique(keywords).map((keyword) => rows.get(keyOf(keyword)) ?? { keyword, cities: [], ordered: null, product: "", status: "" });
}

function cityTerms(city: City) {
  const base = rankedTerms(city.keywords);
  const keys = new Set(base.map(({ keyword }) => keyOf(keyword)));
  return [...base, ...city.related.filter((row) => keys.has(keyOf(row.keyword))).flatMap((row) => rankedTerms(row.value))];
}

export function finalCityTerms(row: CityResearch) {
  if (row.ordered !== null) return extractedTerms(row.ordered);
  return unique(row.cities.flatMap(cityTerms).sort((a, b) => b.score - a.score).map(({ keyword }) => keyword));
}

export function filterRows(market: Market) {
  const linkedQuestions = new Map<string, string[]>();
  function link(keyword: string, questions: string[]) {
    const key = keyOf(keyword);
    linkedQuestions.set(key, unique([...(linkedQuestions.get(key) ?? []), ...questions]));
  }
  for (const row of activeTrends(market)) {
    for (const keyword of [row.keyword, ...extractedTerms(row.rising)]) link(keyword, lines(row.questions));
  }
  for (const row of monthlyRows(market)) {
    const questions = [...(linkedQuestions.get(keyOf(row.keyword)) ?? []), ...lines(row.questions)];
    for (const keyword of [row.keyword, ...extractedTerms(row.final)]) link(keyword, questions);
  }
  const result = new Map<string, { keyword: string; cities: string[]; questions: string[]; products: string[] }>();
  for (const source of citySources) {
    for (const row of cityRows(market, source)) {
      const citiesByKeyword = new Map<string, string[]>();
      for (const city of row.cities) {
        for (const { keyword } of cityTerms(city)) {
          const key = keyOf(keyword);
          citiesByKeyword.set(key, [...(citiesByKeyword.get(key) ?? []), city.name.trim()]);
        }
      }
      for (const keyword of finalCityTerms(row)) {
        const key = keyOf(keyword);
        const item = result.get(key) ?? { keyword, cities: [], questions: [], products: [] };
        item.cities = unique([...item.cities, ...(citiesByKeyword.get(key) ?? [])]);
        item.questions = unique([...item.questions, ...(linkedQuestions.get(key) ?? []), ...(linkedQuestions.get(keyOf(row.keyword)) ?? [])]);
        if (row.status === "Win") item.products = unique([...item.products, ...lines(row.product)]);
        result.set(key, item);
      }
    }
  }
  return [...result.values()];
}
