import { marketCities } from "./market-geography";
import {
  activeTrends, cityRows, citySources, filterBatchSize, filterRows, keyOf, lines, monthlyRows, researchBatchSize,
  unique, upsertKeyword, type CityResearch, type CitySource, type Estimate, type IntakeEntry, type Market,
  type MarketScope, type Trend,
} from "./market-model";

export type ResearchStep = "trends" | "monthly" | "cities" | "filter" | "semrush";
export type RequestAssistant = <T>(body: object) => Promise<T>;
type Verdict = NonNullable<Trend["verdict"]>;
type Ideas = Pick<Estimate, "keywords" | "questions">;
type CityIdeas = { related: string; product: string; local: { city: number; keyword: string }[] };
type CityGroup = { keyword: string; rows: { source: CitySource; row: CityResearch }[] };

export async function retryBatch<T>(request: () => Promise<T>, signal: AbortSignal) {
  signal.throwIfAborted();
  try {
    return await request();
  } catch (error) {
    if ((error as { status?: number }).status !== 503) throw error;
    signal.throwIfAborted();
    return request();
  }
}

export async function classifyKeywords(
  rows: IntakeEntry[], request: RequestAssistant, signal: AbortSignal,
  onBatch: (batch: IntakeEntry[], verdicts: Verdict[], done: number) => Promise<void> | void,
) {
  for (let start = 0; start < rows.length; start += filterBatchSize) {
    const batch = rows.slice(start, start + filterBatchSize);
    const { verdicts } = await retryBatch(() => request<{ verdicts: Verdict[] }>({
      action: "filter", keywords: batch.map(({ keyword }) => keyword),
    }), signal);
    if (verdicts.length !== batch.length) throw new Error("Préfiltrage Gemini incomplet.");
    await onBatch(batch, verdicts, start + batch.length);
  }
  signal.throwIfAborted();
}

export function mergeIntake(market: Market, entries: IntakeEntry[], verdicts: Verdict[]): Market {
  const rows = new Map(market.trends.map((row) => [keyOf(row.keyword), row]));
  for (const [index, { keyword, ...metadata }] of entries.entries()) {
    const key = keyOf(keyword);
    const row = rows.get(key);
    const hasMetadata = metadata.volume || metadata.started || metadata.breakdown?.length;
    if (row) {
      const intake = hasMetadata ? {
        volume: metadata.volume ?? row.intake?.volume,
        started: metadata.started ?? row.intake?.started,
        breakdown: unique([...(row.intake?.breakdown ?? []), ...(metadata.breakdown ?? [])]),
      } : row.intake;
      rows.set(key, { ...row, intake, verdict: row.verdict ?? verdicts[index] });
    } else {
      rows.set(key, {
        id: crypto.randomUUID(), keyword, intake: hasMetadata ? metadata : undefined,
        verdict: verdicts[index], rising: "", suggestions: "", questions: "",
      });
    }
  }
  return { ...market, trends: [...rows.values()] };
}

function mergeText(value: string, additions: string[]) {
  return unique([...lines(value), ...additions]).join("\n");
}

function mergeRows<T extends { keyword: string }>(previous: T[], changes: T[]) {
  const rows = new Map(previous.map((row) => [keyOf(row.keyword), row]));
  for (const row of changes) rows.set(keyOf(row.keyword), row);
  return [...rows.values()];
}

function fillCities(row: CityResearch, locations: ReturnType<typeof marketCities>, { related, product, local }: CityIdeas): CityResearch {
  const existing = new Map(row.cities.map((city) => [keyOf(city.name), city]));
  const localKeywords = new Map(local.map(({ city, keyword }) => [city, keyword]));
  for (const [index, [name, geo]] of locations.entries()) {
    const key = keyOf(name);
    const city = existing.get(key) ?? { id: crypto.randomUUID(), name, geo, keywords: "", related: [] };
    const current = city.related.find(({ keyword }) => keyOf(keyword) === keyOf(row.keyword));
    existing.set(key, {
      ...city, geo: city.geo || geo, keywords: mergeText(city.keywords, [row.keyword]),
      related: current?.value.trim() ? city.related : upsertKeyword(city.related, {
        keyword: row.keyword, value: mergeText(related, [localKeywords.get(index) ?? ""]),
      }),
    });
  }
  return { ...row, product: row.product.trim() ? row.product : product, cities: [...existing.values()] };
}

export async function runResearchStep(step: ResearchStep, initial: Market, scope: MarketScope, options: {
  signal: AbortSignal;
  request: RequestAssistant;
  progress: (done: number, total: number) => void;
  checkpoint: (market: Market) => Promise<void>;
  warn: (notice: string) => void;
}) {
  const { signal, request, progress, checkpoint, warn } = options;
  let market = initial;
  let saved = initial;

  async function save() {
    if (market === saved) return;
    saved = market;
    await checkpoint(market);
  }

  async function fill<T extends { keyword: string }, R>(
    rows: T[], apply: (batch: T[], results: R[]) => Market,
  ) {
    progress(0, rows.length);
    for (let start = 0; start < rows.length; start += researchBatchSize) {
      const batch = rows.slice(start, start + researchBatchSize);
      const { results, notice } = await retryBatch(() => request<{ results: R[]; notice: string }>({
        action: "research", stage: step, keywords: batch.map(({ keyword }) => keyword),
      }), signal);
      if (results.length !== batch.length) throw new Error("Recherche Gemini incomplète.");
      if (notice) warn(notice);
      market = apply(batch, results);
      progress(start + batch.length, rows.length);
      if ((start / researchBatchSize + 1) % 5 === 0) await save();
    }
  }

  signal.throwIfAborted();
  try {
    switch (step) {
      case "trends":
        await fill<Trend, Ideas>(activeTrends(market).filter((row) => !row.rising.trim() || !row.questions.trim()), (batch, results) => {
          const byId = new Map(batch.map((row, index) => [row.id, results[index]]));
          return { ...market, trends: market.trends.map((row) => {
            const result = byId.get(row.id);
            return result ? {
              ...row, rising: row.rising.trim() ? row.rising : result.keywords.join("\n"),
              questions: row.questions.trim() ? row.questions : result.questions.join("\n"),
              suggestions: mergeText(row.suggestions, result.keywords),
            } : row;
          }) };
        });
        break;
      case "monthly": {
        const rows = monthlyRows(market);
        market = { ...market, monthly: mergeRows(market.monthly, rows) };
        await fill<typeof rows[number], Ideas>(rows.filter((row) => !row.final.trim() || !row.questions.trim()), (batch, results) => ({
          ...market, monthly: mergeRows(market.monthly, batch.map((row, index) => ({
            ...row, final: row.final.trim() ? row.final : results[index].keywords.join("\n"),
            questions: row.questions.trim() ? row.questions : results[index].questions.join("\n"),
          }))),
        }));
        break;
      }
      case "cities": {
        const locations = marketCities(scope.country);
        const groups = new Map<string, CityGroup>();
        for (const source of citySources) {
          for (const row of cityRows(market, source)) {
            const key = keyOf(row.keyword);
            const complete = row.product.trim() && locations.every(([name]) => row.cities.some((city) =>
              keyOf(city.name) === keyOf(name) && city.keywords.trim() && city.related.some(({ value }) => value.trim()),
            ));
            if (complete) continue;
            const group = groups.get(key) ?? { keyword: row.keyword, rows: [] };
            group.rows.push({ source, row });
            groups.set(key, group);
          }
        }
        await fill<CityGroup, CityIdeas>([...groups.values()], (batch, results) => {
          const changes: Record<CitySource, CityResearch[]> = { trends: [], monthly: [], final: [] };
          batch.forEach((group, index) => {
            for (const { source, row } of group.rows) changes[source].push(fillCities(row, locations, results[index]));
          });
          return { ...market, cities: {
            trends: mergeRows(market.cities.trends, changes.trends),
            monthly: mergeRows(market.cities.monthly, changes.monthly),
            final: mergeRows(market.cities.final, changes.final),
          } };
        });
        break;
      }
      case "filter": {
        const rows = filterRows(market, true);
        progress(rows.length, rows.length);
        const previous = new Map(market.curated.map((row) => [keyOf(row.keyword), row]));
        const notes = rows.map(({ keyword, products }) => {
          const existing = previous.get(keyOf(keyword)) ?? { keyword, questions: "", product: "" };
          return { ...existing, product: existing.product.trim() ? existing.product : products.slice(0, 3).join("\n") };
        });
        market = { ...market, curated: mergeRows(market.curated, notes) };
        break;
      }
      case "semrush": {
        const previous = new Map(market.semrush.map((row) => [keyOf(row.keyword), row]));
        const rows = filterRows(market).map(({ keyword }): Market["semrush"][number] =>
          previous.get(keyOf(keyword)) ?? { keyword, metrics: {} });
        market = { ...market, semrush: mergeRows(market.semrush, rows) };
        await fill<Market["semrush"][number], Estimate>(rows.filter((row) => !row.estimate), (batch, results) => ({
          ...market, semrush: mergeRows(market.semrush, batch.map((row, index) => ({ ...row, estimate: results[index] }))),
        }));
        break;
      }
    }
    signal.throwIfAborted();
  } finally {
    await save();
  }
  return market;
}
