import { z } from "zod";
import { niches, sectionIds, type SectionId } from "@/app/tl-k9x4m-control-7v2p/market-lab/sections";
import type { MarketResearchRecord } from "@/app/tl-k9x4m-control-7v2p/market-lab/records";
import type { ConnectorStatus, Result, ScanInput } from "./contracts";
import { claimRateLimit, digest, LabError, prepareRecord, readJson, researchDb, tables } from "./server";
import { instagramPayload, instagramRecords } from "./instagram";

type Adapter = {
  id: string;
  label: string;
  cacheVersion: string;
  budgetKey: string;
  collect: (input: ScanInput) => Promise<{ records: unknown[]; code?: string }>;
};

const slots = {
  china: [["DOUYIN", "Douyin"], ["XIAOHONGSHU", "Xiaohongshu"], ["KALODATA", "Kalodata"]],
  spy: [["ADS_LIBRARY", "Bibliothèques publicitaires"]],
  temu: [["TEMU", "Temu"]],
  traffic: [["SIMILARWEB", "Similarweb"], ["WEBSIMILAR", "Websimilar"]],
  verifier: [["COD", "Logistique COD"]],
  persona: [["INSTAGRAM", "Instagram API"]],
  sourcing: [["ALIBABA", "Alibaba"]],
} satisfies Record<SectionId, [string, string][]>;

const webSources = {
  china: " (site:douyin.com OR site:xiaohongshu.com OR site:kalodata.com)",
  spy: "",
  temu: " site:temu.com",
  sourcing: " site:alibaba.com",
};
type WebSection = keyof typeof webSources;

function trustedEndpoint(value: string | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    const allowed = (process.env.MARKET_LAB_CONNECTOR_ORIGINS ?? "").split(",").map((origin) => origin.trim());
    return url.protocol === "https:" && !url.username && !url.password && allowed.includes(url.origin) ? url : null;
  } catch {
    return null;
  }
}

async function fetchPayload(url: URL, init: RequestInit = {}) {
  const response = await fetch(url, {
    ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(9_000),
  });
  if (!response.ok) throw new LabError(response.status === 429 ? "quota" : "provider_error", 502);
  return readJson(response, 768 * 1024);
}

export async function loadAdapters() {
  const { data, error } = await researchDb().from(tables.connectors).select("id,endpoint,enabled");
  if (error) throw error;
  const config = new Map(data.map((row) => [row.id, row]));
  const keys = (process.env.SERPAPI_KEYS ?? "").split(/[\s,;]+/).filter((key) => key && !/^(your_|placeholder)/i.test(key));
  return Object.fromEntries(sectionIds.map((section) => {
    const adapters: Adapter[] = [];
    const unavailable: string[] = [];
    for (const [id, label] of slots[section]) {
      const row = config.get(id);
      if (row?.enabled === false) {
        unavailable.push(label);
        continue;
      }
      const url = trustedEndpoint(process.env[`MARKET_LAB_${id}_URL`]?.trim() || row?.endpoint);
      if (!url) {
        unavailable.push(label);
        continue;
      }
      const secret = process.env[`MARKET_LAB_${id}_TOKEN`]?.trim();
      adapters.push({
        id, label, cacheVersion: digest(url.href), budgetKey: id,
        async collect(input) {
          const payload = await fetchPayload(url, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...(secret ? { Authorization: `Bearer ${secret}` } : {}) },
            body: JSON.stringify({ version: 1, section, ...input }),
          });
          const records = section === "persona"
            ? z.union([instagramPayload, z.object({ batches: z.array(instagramPayload).max(5) })])
              .transform((result) => "batches" in result ? result.batches.flatMap(instagramRecords) : instagramRecords(result)).parse(payload)
            : z.object({ records: z.array(z.unknown()).max(100) }).parse(payload).records;
          return { records };
        },
      });
    }
    if (Object.hasOwn(webSources, section)) {
      if (keys.length) adapters.push(searchAdapter(section as WebSection, keys));
      else unavailable.push("SerpApi");
    }
    if (section === "spy" && keys.length) adapters.push(trendsAdapter(keys));
    return [section, { adapters, unavailable }];
  })) as Record<SectionId, { adapters: Adapter[]; unavailable: string[] }>;
}

const searchResponse = z.object({
  organic_results: z.array(z.object({ title: z.string(), link: z.string().url(), snippet: z.string().optional() })).optional(),
  error: z.string().optional(),
});

async function acrossMarkets(input: ScanInput, collect: (market: ScanInput["markets"][number]) => Promise<unknown[]>) {
  const results = await Promise.allSettled(input.markets.map(collect));
  const success = results.filter((result) => result.status === "fulfilled");
  if (!success.length) throw new LabError("provider_error", 502);
  return {
    records: success.flatMap((result) => result.value),
    code: success.length < results.length ? "partial_markets" : undefined,
  };
}

function region(market: ScanInput["markets"][number]) {
  if (market === "MA" || market === "US") return market;
  return ["SA", "AE", "CN"].includes(market) ? "ASIA" : "EU";
}

function serpKey(keys: string[]) {
  return keys[Math.floor(Math.random() * keys.length)];
}

function searchAdapter(section: WebSection, keys: string[]): Adapter {
  const label = "SerpApi · Google";
  return {
    id: "SERPAPI", label, cacheVersion: "google-v1", budgetKey: `serpapi:${section}`,
    collect(input) {
      return acrossMarkets(input, async (market) => {
        const params = new URLSearchParams({
          engine: "google", q: input.query + webSources[section], gl: market.toLowerCase(),
          hl: market === "MA" || market === "FR" ? "fr" : market === "CN" ? "zh-cn" : "en",
          api_key: serpKey(keys),
        });
        const body = searchResponse.parse(await fetchPayload(new URL(`https://serpapi.com/search.json?${params}`)));
        if (body.error) throw new LabError("provider_error", 502);
        return (body.organic_results ?? []).slice(0, 10).map(({ title, link, snippet }) => {
          const signals: MarketResearchRecord["signals"] = { subject: title, country: market, evidence: snippet ?? "" };
          if (section === "china") {
            signals.niche = niches.includes(input.niche) ? input.niche : "Custom";
            signals.customNiche = input.niche;
            signals.signal = snippet ?? "";
          }
          if (section === "spy") {
            signals.market = region(market);
          }
          return { source: label, rawRef: link, fetchedAt: new Date().toISOString(), signals };
        });
      });
    },
  };
}

const trendsResponse = z.object({
  error: z.string().optional(),
  interest_over_time: z.object({
    timeline_data: z.array(z.object({
      date: z.string(),
      values: z.array(z.object({ query: z.string().optional(), extracted_value: z.number().min(0).max(100).optional() })),
    })),
  }).optional(),
});

function trendsAdapter(keys: string[]): Adapter {
  const label = "SerpApi · Google Trends";
  return {
    id: "TRENDS", label, cacheVersion: "trends-90d-v1", budgetKey: "serpapi:trends",
    collect(input) {
      return acrossMarkets(input, async (market) => {
        const params = new URLSearchParams({
          engine: "google_trends", q: input.query, geo: market,
          date: "today 3-m", data_type: "TIMESERIES", api_key: serpKey(keys),
        });
        const body = trendsResponse.parse(await fetchPayload(new URL(`https://serpapi.com/search.json?${params}`)));
        if (body.error) throw new LabError("provider_error", 502);
        const points = (body.interest_over_time?.timeline_data ?? []).flatMap(({ date, values }) => {
          const series = values.find(({ query }) => query === input.query) ?? (values.length === 1 ? values[0] : undefined);
          return series?.extracted_value === undefined ? [] : [`${date}: ${series.extracted_value}`];
        }).slice(-20);
        if (!points.length) return [];
        const reference = new URLSearchParams({ q: input.query, geo: market, date: "today 3-m" });
        return [{
          source: label, rawRef: `https://trends.google.com/trends/explore?${reference}`, fetchedAt: new Date().toISOString(),
          signals: {
            subject: input.query, market: region(market), country: market, period: "90 j",
            trend: `Google Trends (0–100)\n${points.join("\n")}`,
          },
        }];
      });
    },
  };
}

type Prepared = ReturnType<typeof prepareRecord>;

export async function collectAdapter(section: SectionId, adapter: Adapter, input: ScanInput): Promise<{
  detail: Result; records: Prepared[];
}> {
  const db = researchDb();
  const key = digest(JSON.stringify([section, adapter.id, adapter.cacheVersion, input]));
  const { data, error } = await db.from(tables.cache).select("records").eq("key", key)
    .gt("expires_at", new Date().toISOString()).maybeSingle();
  if (error) throw error;
  if (data) return { detail: { source: adapter.label, state: "cached", count: data.records.length }, records: data.records };
  if (!await claimRateLimit(`adapter:${adapter.budgetKey}`, 30)) {
    return { detail: { source: adapter.label, state: "limited" }, records: [] };
  }
  try {
    const batch = await adapter.collect(input);
    const records: Prepared[] = [];
    for (const item of batch.records) {
      try {
        records.push(prepareRecord(section, item));
      } catch (error) {
        if (!(error instanceof LabError)) throw error;
      }
    }
    const invalid = batch.records.length - records.length;
    if (invalid && !records.length) throw new LabError("invalid_provider_data", 502);
    const code = invalid ? "invalid_provider_data" : batch.code;
    if (!code) {
      const cached = await db.from(tables.cache).upsert({
        key, records, expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
      });
      if (cached.error) throw cached.error;
    }
    return { detail: { source: adapter.label, state: "live", count: records.length, code }, records };
  } catch (error) {
    return {
      detail: { source: adapter.label, state: "error", code: error instanceof LabError ? error.code : "provider_error" },
      records: [],
    };
  }
}

export function connectorStatus(configured: number, unavailable: number, latest: Result[] = []): ConnectorStatus {
  const healthy = latest.some(({ state }) => state === "live" || state === "cached");
  if (!configured && !healthy) return "Manual";
  if (unavailable || latest.some(({ state, code }) => state === "error" || state === "limited" || code)) return "Partial";
  return healthy ? "Live" : "Configured";
}
