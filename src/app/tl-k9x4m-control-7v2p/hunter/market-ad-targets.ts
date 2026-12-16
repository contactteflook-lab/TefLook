import type { AdKeyword, AdPlatform } from "./market-ad-model";
import { adDetailUrl } from "./market-ad-model";
import { marketCities } from "./market-geography";
import { filterRows, keyOf, lines, type Market } from "./market-model";

export const adScopeLabels = { top: "Top 30 prioritaires", page: "Page actuelle (20)", all: "Tout" } as const;
export type AdScopeChoice = keyof typeof adScopeLabels;
export type AdTargetScope = { mode: "top"; limit?: number; capturedOnly?: boolean } |
  { mode: "all" } | { mode: "page"; keywords: string[] };

const demandScores = { indéterminée: 0, faible: 0, moyenne: 1, forte: 2 };
const volumeMultipliers = { K: 1_000, M: 1_000_000, B: 1_000_000_000 };

function searchVolume(value = "") {
  const match = /^(\d[\d.,]*)([KMB])?$/i.exec(value.replace(/\s/g, ""));
  if (!match) return undefined;
  const [, digits, suffix] = match;
  const number = Number(/^\d{1,3}(?:[.,]\d{3})+$/.test(digits)
    ? digits.replace(/[.,]/g, "")
    : digits.replace(/[.,](?=\d{3}[.,])/g, "").replace(",", "."));
  return Number.isFinite(number) ? number * (volumeMultipliers[suffix?.toUpperCase() as keyof typeof volumeMultipliers] ?? 1) : undefined;
}

export function adTargets(market: Market, platform: AdPlatform, country: string, target: AdTargetScope) {
  const entries = platform === "tiktok" ? market.tiktokAds : market.facebookAds;
  const capturedOnly = target.mode === "top" && target.capturedOnly;
  const completed = (entries ?? []).filter(({ ads }) => ads.some((ad) => !capturedOnly ||
    (ad.discovery !== "search-ready" && Boolean(adDetailUrl(platform, ad.adLink)))));
  const notes = new Map(market.curated.map(({ keyword, product }) => [keyOf(keyword), lines(product)[0]]));
  const rows = filterRows(market);
  const byKeyword = new Map(rows.map((row) => [keyOf(row.keyword), row]));
  const candidates = (target.mode === "page"
    ? target.keywords.flatMap((keyword) => byKeyword.get(keyOf(keyword)) ?? []) : rows).map((row) => {
    const key = keyOf(row.keyword);
    const note = notes.get(key);
    const request: AdKeyword = { keyword: row.keyword, product: (note ?? row.products[0] ?? "").slice(0, 250) };
    return { ...row, key, request, noted: Boolean(note) };
  });
  const completedKeys = new Set(completed.map(({ keyword }) => keyOf(keyword)));
  if (target.mode !== "top") return candidates.filter(({ key }) => !completedKeys.has(key));

  const cityNames = [...marketCities(country).map(([city]) => city), ...rows.flatMap(({ cities }) => cities)]
    .map((city) => keyOf(city)).filter(Boolean);
  const cityVariants = new Set(cityNames.flatMap((city) => [city, city.normalize("NFD").replace(/\p{M}/gu, "")]));
  const locations = [...cityVariants].sort((a, b) => b.length - a.length)
    .map((city) => city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll(" ", "\\s+"));
  const suffix = locations.length ? new RegExp(`(?:\\s+|\\s*[,–—(/-]\\s*)(?:(?:à|in)\\s+)?(?:${locations.join("|")})\\)?$`, "iu") : undefined;
  const semrush = new Map(market.semrush.map((row) => [keyOf(row.keyword), row]));
  const strong = new Set(market.trends.filter(({ verdict }) => verdict === "strong").map(({ keyword }) => keyOf(keyword)));
  function searchQuery(value: string) {
    const keyword = value.normalize("NFKC").replace(/\s+/g, " ").trim();
    return (suffix ? keyword.replace(suffix, "").trim() : keyword) || keyword;
  }
  const ranked = candidates.map((row) => {
    const query = searchQuery(row.keyword);
    const core = keyOf(query);
    const data = semrush.get(row.key);
    const volume = searchVolume(data?.metrics.volume) ?? searchVolume(data?.metrics.global) ?? 0;
    const demand = Math.log10(1 + volume) + (data?.estimate ? demandScores[data.estimate.demand] : 0);
    return { ...row, core, query, demand };
  }).sort((a, b) => Number(b.noted) - Number(a.noted) || b.demand - a.demand || Number(strong.has(b.key)) - Number(strong.has(a.key)));

  const seen = new Set(capturedOnly ? completed.map(({ keyword }) => keyOf(searchQuery(keyword))) :
    ranked.filter(({ key }) => completedKeys.has(key)).map(({ core }) => core));
  const selected: { keyword: string; request: AdKeyword }[] = [];
  for (const { core, query, keyword, request } of ranked) {
    if (seen.has(core)) continue;
    seen.add(core);
    selected.push({ keyword: byKeyword.get(core)?.keyword ?? keyword, request: { ...request, keyword: query } });
    if (selected.length === (target.limit ?? 30)) break;
  }
  return selected;
}
