import { webUrl } from "../../market-ad-model";
import { marketLanguage } from "../../market-geography";
import { decode } from "../verify-ad/product-metadata";

export async function fetchText(url: URL, parent: AbortSignal, accept = "text/html") {
  try {
    const response = await fetch(url, {
      cache: "no-store", redirect: "error", headers: { Accept: accept },
      signal: AbortSignal.any([parent, AbortSignal.timeout(5_000)]),
    });
    if (!response.ok || !response.body) return;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let body = "";
    let length = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return body + decoder.decode();
        length += value.byteLength;
        if (length > 2_000_000) return;
        body += decoder.decode(value, { stream: true });
      }
    } finally {
      void reader.cancel().catch(() => {});
    }
  } catch {
    return undefined;
  }
}

export function parseJson(body?: string): unknown {
  try { return body ? JSON.parse(body) : undefined; } catch { return undefined; }
}

export function* records(value: unknown, depth = 0): Generator<Record<string, unknown>> {
  if (!value || typeof value !== "object" || depth > 35) return;
  if (!Array.isArray(value)) yield value as Record<string, unknown>;
  for (const item of Object.values(value)) yield* records(item, depth + 1);
}

export function* pageRecords(html: string) {
  for (const [, body] of html.matchAll(/<script\b[^>]*type=["']application\/(?:ld\+)?json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    yield* records(parseJson(body));
  }
}

const normalize = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
const words = (value: string) => normalize(value).match(/[\p{L}\p{N}]{2,}/gu) ?? [];
const commonWords = new Set("le les la des un une du de pour avec en et the for with and buy shop price acheter achat prix".split(" "));

export function productMatches(keyword: string, text: string) {
  const terms = words(keyword).filter((term) => !commonWords.has(term));
  const target = words(text);
  return terms.length > 0 && terms.every((term) => target.some((word) => word === term || word === `${term}s` || term === `${word}s`));
}

export function countryName(country: string) {
  return new Intl.DisplayNames([marketLanguage(country)], { type: "region" }).of(country) ?? country;
}

export async function searchWeb(query: string, country: string, signal: AbortSignal, days?: string): Promise<URL[] | undefined> {
  const params = new URLSearchParams({ q: query, gl: country.toLowerCase(), hl: marketLanguage(country) });
  if (days) params.set("tbs", `qdr:d${days}`);
  const key = process.env.HUNTER_ADS_SERPAPI_ENABLED === "true" &&
    [process.env.SERPAPI_API_KEY, process.env.SERPAPI_KEY, ...(process.env.SERPAPI_KEYS ?? "").split(/[,;\s]+/)]
      .map((item) => item?.trim()).find((item) => item && item.length >= 16 && !/placeholder|paste_your|your_(?:api_key|serpapi)/i.test(item));
  if (key) {
    const paid = new URL("https://serpapi.com/search.json");
    paid.search = new URLSearchParams({ ...Object.fromEntries(params), engine: "google", api_key: key }).toString();
    const result = parseJson(await fetchText(paid, signal, "application/json")) as { organic_results?: { link?: string }[]; search_information?: object } | undefined;
    if (result?.organic_results || result?.search_information) return (result.organic_results ?? []).flatMap(({ link }) => {
      const url = link && webUrl(link);
      return url ? [url] : [];
    }).slice(0, 12);
  }
  const google = new URL("https://www.google.com/search");
  google.search = params.toString();
  const html = await fetchText(google, signal);
  if (!html || /(?:\/sorry\/|captcha-form|consent\.google\.com\/save)/i.test(html)) return;
  const links = new Map<string, URL>();
  for (const [, raw] of html.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["']/gi)) {
    const href = webUrl(decode(raw), google);
    const target = href?.hostname === google.hostname && href.pathname === "/url"
      ? webUrl(href.searchParams.get("q") ?? href.searchParams.get("url") ?? "") : href;
    if (!target || /(^|\.)(?:google\.[a-z.]+|gstatic\.com|googleusercontent\.com)$/i.test(target.hostname)) continue;
    links.set(target.href, target);
    if (links.size === 12) break;
  }
  return [...links.values()];
}
