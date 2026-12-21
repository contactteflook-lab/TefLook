import { marketCities } from "./market-geography";
import { adDiscoveryBatchSize, type AdDiscoveryResult, type AdPlatform, type FacebookAd, type TikTokAd } from "./market-ad-model";
import { adTargets, type AdTargetScope } from "./market-ad-targets";
import {
  activeTrends, cityRows, citySources, filterBatchSize, filterRows, keyOf, lines, monthlyRows, researchBatchSize,
  semrushBatchSize, unique, upsertKeyword, type CityResearch, type CitySource, type Estimate, type IntakeEntry, type Market,
  type MarketScope, type Trend,
} from "./market-model";

export type ResearchStep = "trends" | "monthly" | "cities" | "filter" | "semrush" | AdPlatform;
export type RequestAssistant = <T>(body: { action: string; [field: string]: unknown }) => Promise<T>;
type AssistantFailure<T> = Error & { retryable?: boolean; retryAfterMs?: number; fallback?: T };
type Verdict = NonNullable<Trend["verdict"]>;
type Ideas = Pick<Estimate, "keywords" | "questions">;
type CityIdeas = { related: string; product: string; local: { city: number; keyword: string }[] };
type CityGroup = { keyword: string; rows: { source: CitySource; row: CityResearch }[] };
type FilterIdeas = { product: string; question: string };

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
  });
}

export async function requestWithBackoff<T>(
  request: (signal: AbortSignal) => Promise<T>, signal: AbortSignal, progress: (notice: string) => void,
) {
  const delays = [2_000, 4_000, 8_000];
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    const timeout = AbortSignal.timeout(50_000);
    try {
      const result = await request(AbortSignal.any([signal, timeout]));
      signal.throwIfAborted();
      return result;
    } catch (error) {
      signal.throwIfAborted();
      const failure: AssistantFailure<T> = timeout.aborted
        ? Object.assign(new Error("Délai de réponse de l’assistant Hunter dépassé (timeout)"), { retryable: true })
        : error as AssistantFailure<T>;
      if (!failure.retryable) throw failure;
      const retryAfter = failure.retryAfterMs ?? 0;
      if (attempt === delays.length || retryAfter > 60_000) {
        if (failure.fallback !== undefined) return failure.fallback;
        if (retryAfter > 0) throw new Error(`${failure.message}. Réessayez dans ${Math.ceil(retryAfter / 1000)} s.`);
        throw failure;
      }
      const delay = Math.max(delays[attempt], retryAfter);
      progress(`${failure.message} — pause ${Math.ceil(delay / 1000)} s avant la tentative ${attempt + 2}/4…`);
      await pause(delay, signal);
      progress("");
    }
  }
}

export async function classifyKeywords(
  rows: IntakeEntry[], request: RequestAssistant, signal: AbortSignal,
  onBatch: (batch: IntakeEntry[], verdicts: Verdict[], done: number) => Promise<void> | void,
) {
  for (let start = 0; start < rows.length; start += filterBatchSize) {
    signal.throwIfAborted();
    const batch = rows.slice(start, start + filterBatchSize);
    const { verdicts } = await request<{ verdicts: Verdict[] }>({
      action: "filter", keywords: batch.map(({ keyword }) => keyword),
    });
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

function mergeDiscoveredAds<T extends TikTokAd | FacebookAd>(
  previous: { keyword: string; ads: T[] }[], changes: { keyword: string; ads: T[] }[],
) {
  const byKeyword = new Map(previous.map((row) => [keyOf(row.keyword), row]));
  let changed = false;
  for (const { keyword, ads } of changes) {
    const key = keyOf(keyword);
    const existing = byKeyword.get(key);
    const links = new Set(existing?.ads.map((ad) => ad.adLink));
    const additions = ads.filter((ad) => {
      if (links.has(ad.adLink)) return false;
      links.add(ad.adLink);
      return true;
    });
    if (!additions.length) continue;
    changed = true;
    byKeyword.set(key, { keyword: existing?.keyword ?? keyword, ads: [...(existing?.ads ?? []), ...additions] });
  }
  return changed ? [...byKeyword.values()] : previous;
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
  adScope?: AdTargetScope;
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
    const batchSize = step === "semrush" ? semrushBatchSize : step === "filter" ? filterBatchSize : researchBatchSize;
    progress(0, rows.length);
    for (let start = 0; start < rows.length; start += batchSize) {
      signal.throwIfAborted();
      const batch = rows.slice(start, start + batchSize);
      const { results, notice } = await request<{ results: R[]; notice: string }>({
        action: "research", stage: step, keywords: batch.map(({ keyword }) => keyword),
      });
      if (results.length !== batch.length) throw new Error("Recherche Gemini incomplète.");
      if (notice) warn(notice);
      market = apply(batch, results);
      progress(start + batch.length, rows.length);
      if ((start / batchSize + 1) % 5 === 0) await save();
    }
  }

  signal.throwIfAborted();
  try {
    switch (step) {
      case "tiktok":
      case "facebook": {
        const rows = adTargets(market, step, scope.country, options.adScope ?? { mode: "top" });
        let verified = 0;
        let ready = 0;
        progress(0, rows.length);
        for (let start = 0; start < rows.length; start += adDiscoveryBatchSize) {
          signal.throwIfAborted();
          const batch = rows.slice(start, start + adDiscoveryBatchSize);
          const done = start + batch.length;
          const { results, notice } = await request<{ results: AdDiscoveryResult<TikTokAd | FacebookAd>[]; notice?: string }>({
            action: "discover-ads", platform: step, keywords: batch.map((row) => row.request),
          }).catch((failure: Error) => {
            signal.throwIfAborted();
            if (failure.name !== "TimeoutError") throw failure;
            const results = batch.map((): AdDiscoveryResult<TikTokAd | FacebookAd> => ({ ads: [] }));
            return { results, notice: "Délai de réponse atteint pour un lot publicitaire." };
          });
          if (notice) warn(notice);
          if (results.length !== batch.length) throw new Error("Recherche publicitaire incomplète.");
          const changes = results.flatMap(({ ads, notice }, index) => {
            if (notice) warn(notice);
            verified += ads.filter(({ discovery }) => discovery === "verified").length;
            ready += ads.filter(({ discovery }) => discovery === "search-ready").length;
            return ads.length ? [{ keyword: batch[index].keyword, ads }] : [];
          });
          if (changes.length) {
            if (step === "tiktok") {
              const previous = market.tiktokAds ?? [];
              const tiktokAds = mergeDiscoveredAds(previous, changes.map(({ keyword, ads }) => ({
                keyword, ads: ads.filter((ad): ad is TikTokAd => "format" in ad),
              })));
              if (tiktokAds !== previous) market = { ...market, tiktokAds };
            } else {
              const previous = market.facebookAds ?? [];
              const facebookAds = mergeDiscoveredAds(previous, changes.map(({ keyword, ads }) => ({
                keyword, ads: ads.filter((ad): ad is FacebookAd => "productLink" in ad),
              })));
              if (facebookAds !== previous) market = { ...market, facebookAds };
            }
          }
          progress(done, rows.length);
          if (done % (adDiscoveryBatchSize * 5) === 0) await save();
        }
        if (rows.length) warn(`${step === "tiktok" ? "TikTok" : "Meta"} · ${verified} annonce(s) vérifiée(s), ${ready} recherche(s) prête(s).`);
        break;
      }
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
            const complete = row.product.trim() && (row.ordered?.trim() || locations.every(([name]) => row.cities.some((city) =>
              keyOf(city.name) === keyOf(name) && city.keywords.trim() && city.related.some(({ value }) => value.trim()),
            )));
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
        const previous = new Map(market.curated.map((row) => [keyOf(row.keyword), row]));
        const copied: Market["curated"] = [];
        const pending = rows.flatMap(({ keyword, products, questions }) => {
          const existing = previous.get(keyOf(keyword)) ?? { keyword, questions: "", product: "" };
          const note = { ...existing, product: existing.product.trim() ? existing.product : products.slice(0, 3).join("\n") };
          const needsQuestion = !note.questions.trim() && !questions.length;
          if (!note.product.trim() || needsQuestion) return [{ ...note, needsQuestion }];
          if (note.product !== existing.product) copied.push(note);
          return [];
        });
        if (copied.length) market = { ...market, curated: mergeRows(market.curated, copied) };
        await fill<typeof pending[number], FilterIdeas>(pending, (batch, results) => ({
          ...market, curated: mergeRows(market.curated, batch.map(({ keyword, product, questions, needsQuestion }, index) => ({
            keyword, product: product.trim() ? product : results[index].product,
            questions: needsQuestion ? results[index].question : questions,
          }))),
        }));
        break;
      }
      case "semrush": {
        const previous = new Map(market.semrush.map((row) => [keyOf(row.keyword), row]));
        const rows = filterRows(market).map(({ keyword }): Market["semrush"][number] =>
          previous.get(keyOf(keyword)) ?? { keyword, metrics: {} });
        const pending = rows.filter((row) => !row.estimate && !Object.values(row.metrics).some((value) => value?.trim()));
        await fill<Market["semrush"][number], Estimate>(pending, (batch, results) => ({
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
