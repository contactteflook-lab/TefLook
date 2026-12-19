import { createSerpBudget, MAX_SYNTHESIS_CHARS, MAX_SYNTHESIS_TOKENS, scanKeywords } from "@/lib/research-scan-budget";
import { TEFLOOK_AGE_STAGES, TEFLOOK_MATRIX_PROMPT } from "@/lib/teflook-age-matrix";
import { TEFLOOK_TARGET_AGE } from "@/lib/teflook-age-matrix";
import { GoogleGenAI } from "@google/genai";
import type {
  ResearchEntryStatus,
  ResearchTargetMarket,
} from "@/lib/supabase-research";
import { TEFLOOK_PILLAR_OPTIONS } from "@/lib/research-hub-utils";

export type ScraperDateRange = "7d" | "1m" | "3m" | "12m";

export interface ScannedProductOpportunity {
  id: string;
  keyword: string;
  product_name: string;
  pillar_category: string;
  target_market: ResearchTargetMarket;
  age_group: string;
  status: ResearchEntryStatus;
  opportunity_score: number;
  estimated_cogs_mad: number;
  target_selling_price_mad: number;
  winning_hooks: string;
  customer_pain_points: string;
  competitor_links: Array<{ label: string; url: string; price_mad?: number }>;
  supplier_links: Array<{ label: string; url: string }>;
  ad_library_links: Array<{ label: string; url: string; platform?: string }>;
  google_trends_data: {
    interest_score?: number;
    trend_direction?: "rising" | "steady" | "seasonal";
    timeframe?: string;
    geo?: string;
    summary?: string;
  };
  rich_notes_html: string;
}

export interface MarketScanOutput {
  results: ScannedProductOpportunity[];
  keywordsScanned: string[];
  serpapiUsed: boolean;
  serpapiKeysCount: number;
  geminiUsed: boolean;
  groundingSources: Array<{ title: string; url: string }>;
  notices: string[];
}

function getSerpApiKeys(): string[] {
  const raw = process.env.SERPAPI_KEYS || "";
  return raw
    .split(/[\n,;]+/)
    .map((k) => k.trim())
    .filter(
      (k) =>
        k.length >= 16 &&
        !k.toUpperCase().includes("PASTE_YOUR_SERPAPI") &&
        !k.toLowerCase().includes("your_serpapi")
    );
}

function getGeminiResearchKey(): string {
  return (
    process.env.RESEARCH_GEMINI_API_KEY?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    ""
  );
}

function mapDateRangeToSerpTrends(range: ScraperDateRange): string {
  switch (range) {
    case "7d":
      return "now 7-d";
    case "1m":
      return "today 1-m";
    case "12m":
      return "today 12-m";
    case "3m":
    default:
      return "today 3-m";
  }
}

function mapDateRangeToGoogleTbs(range: ScraperDateRange): string {
  switch (range) {
    case "7d":
      return "qdr:w";
    case "1m":
      return "qdr:m";
    case "12m":
      return "qdr:y";
    case "3m":
    default:
      return "qdr:m3";
  }
}

async function fetchSerpApiWithKeyRotation(
  keys: string[],
  startIndex: number,
  queryParams: Record<string, string>,
  fetchJson: ReturnType<typeof createSerpBudget>,
): Promise<{ data: any | null; nextKeyIndex: number }> {
  if (keys.length === 0) return { data: null, nextKeyIndex: 0 };

  for (let attempt = 0; attempt < Math.min(keys.length, 2); attempt++) {
    const idx = (startIndex + attempt) % keys.length;
    const apiKey = keys[idx];
    const params = new URLSearchParams({
      ...queryParams,
      api_key: apiKey,
    });

    try {
      const json = await fetchJson(`https://serpapi.com/search.json?${params}`, 9_000);
      if (!json) continue;
      if (json?.error && /quota|rate|invalid|limit/i.test(String(json.error))) {
        continue;
      }
      return { data: json, nextKeyIndex: (idx + 1) % keys.length };
    } catch {
      continue;
    }
  }

  return { data: null, nextKeyIndex: (startIndex + 1) % keys.length };
}

function buildAdLibraryUrl(keyword: string, country: "MA" | "FR"): string {
  return `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${country}&q=${encodeURIComponent(
    keyword
  )}`;
}

function buildTikTokCreativeUrl(keyword: string): string {
  return `https://ads.tiktok.com/business/creativecenter/inspiration/topads/pc/en?keyword=${encodeURIComponent(
    keyword
  )}`;
}

function extractJsonBlock(text: string): any {
  const cleaned = text.trim();
  try {
    return JSON.parse(cleaned);
  } catch {}
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {}
  }
  const firstBracket = cleaned.indexOf("[");
  const lastBracket = cleaned.lastIndexOf("]");
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    try {
      return JSON.parse(cleaned.slice(firstBracket, lastBracket + 1));
    } catch {}
  }
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    } catch {}
  }
  return null;
}

export async function runMarketResearchScan(params: {
  market: ResearchTargetMarket;
  dateRange: ScraperDateRange;
  keywords: string[];
}): Promise<MarketScanOutput> {
  const cleanKeywords = scanKeywords(params.keywords);
  if (cleanKeywords.length === 0) {
    throw new Error("Ajoutez au moins un mot-clé à analyser (max 5 par scan).");
  }

  const serpKeys = getSerpApiKeys();
  const fetchSerpJson = createSerpBudget(20);
  const geminiKey = getGeminiResearchKey();
  const notices: string[] = [];

  if (!geminiKey && serpKeys.length === 0) {
    throw new Error(
      "Aucune clé IA ou Scraping active : configurez GEMINI_API_KEY (ou RESEARCH_GEMINI_API_KEY) et/ou SERPAPI_KEYS dans votre environnement."
    );
  }

  const gl = params.market === "FR" ? "fr" : "ma";
  const trendsGeo = params.market === "FR" ? "FR" : "MA";
  const trendsDate = mapDateRangeToSerpTrends(params.dateRange);
  const googleTbs = mapDateRangeToGoogleTbs(params.dateRange);

  let serpKeyIdx = 0;
  let serpapiUsed = false;

  const serpSnippetsByKeyword: Record<
    string,
    {
      organicLinks: Array<{ label: string; url: string; snippet: string }>;
      trendsPeak?: number;
      trendsAvg?: number;
    }
  > = {};

  if (serpKeys.length > 0) {
    for (const kw of cleanKeywords) {
      const searchRes = await fetchSerpApiWithKeyRotation(serpKeys, serpKeyIdx, {
        engine: "google",
        q:
          params.market === "MA"
            ? `${kw} maroc prix jouet enfant`
            : params.market === "FR"
            ? `${kw} france prix jeu éducatif`
            : `${kw} jeu éducatif enfant maroc france prix`,
        gl,
        hl: "fr",
        tbs: googleTbs,
        num: "6",
      }, fetchSerpJson);
      serpKeyIdx = searchRes.nextKeyIndex;

      const organic: Array<{ label: string; url: string; snippet: string }> = [];
      if (searchRes.data) {
        serpapiUsed = true;
        const results = Array.isArray(searchRes.data.organic_results)
          ? searchRes.data.organic_results
          : [];
        for (const r of results.slice(0, 5)) {
          if (r?.link) {
            organic.push({
              label: String(r.title || r.displayed_link || kw).slice(0, 200),
              url: String(r.link).slice(0, 2_000),
              snippet: String(r.snippet || "").slice(0, 500),
            });
          }
        }
      }

      const trendsRes = await fetchSerpApiWithKeyRotation(serpKeys, serpKeyIdx, {
        engine: "google_trends",
        q: kw,
        geo: trendsGeo,
        date: trendsDate,
        data_type: "TIMESERIES",
      }, fetchSerpJson);
      serpKeyIdx = trendsRes.nextKeyIndex;

      let trendsPeak: number | undefined;
      let trendsAvg: number | undefined;
      const timeline = trendsRes.data?.interest_over_time?.timeline_data;
      if (Array.isArray(timeline) && timeline.length > 0) {
        serpapiUsed = true;
        const vals = timeline.slice(0, 600)
          .map((pt: any) => Number(pt?.values?.[0]?.extracted_value ?? 0))
          .filter((n: number) => Number.isFinite(n));
        if (vals.length > 0) {
          trendsPeak = Math.max(...vals);
          trendsAvg = Math.round(
            vals.reduce((a: number, b: number) => a + b, 0) / vals.length
          );
        }
      }

      serpSnippetsByKeyword[kw] = { organicLinks: organic, trendsPeak, trendsAvg };
    }
  } else {
    notices.push(
      "SERPAPI_KEYS non configurée (placeholder) : le scan utilise Gemini Google Search Grounding en direct."
    );
  }

  let geminiUsed = false;
  const groundingSources: Array<{ title: string; url: string }> = [];
  let synthesizedItems: ScannedProductOpportunity[] = [];

  if (geminiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey: geminiKey });
      const prompt = [
        "Tu es un directeur R&D et expert e-commerce COD pour TefLook.",
        TEFLOOK_MATRIX_PROMPT,
        `Effectue une recherche marché LIVE pour ces mots-clés (max 5) sur la cible géographique "${params.market}" et la période "${params.dateRange}" :`,
        JSON.stringify(cleanKeywords),
        "",
        Object.keys(serpSnippetsByKeyword).length > 0
          ? `Données SerpApi collectées en amont :\n${JSON.stringify(serpSnippetsByKeyword)}`
          : "Utilise Google Search Grounding pour trouver les vraies tendances actuelles, boutiques concurrentes au Maroc/France, fourchettes de prix en MAD/EUR, besoins parents et angles pub qui convertissent.",
        "",
        `Piliers TefLook autorisés: ${TEFLOOK_PILLAR_OPTIONS.join(" | ")}`,
        "",
        "Réponds UNIQUEMENT avec un objet JSON valide de la forme suivante (aucun texte autour) :",
        `{
          "opportunities": [
            {
              "keyword": "mot-clé exact",
              "product_name": "Nom clair et vendeur du concept produit",
              "pillar_category": "Un des 6 piliers TefLook",
              "target_market": "MA" | "FR" | "MA & FR",
              "age_group": ${TEFLOOK_AGE_STAGES.map(({ fr }) => JSON.stringify(fr)).join(" | ")},
              "opportunity_score": 8,
              "estimated_cogs_mad": 45,
              "target_selling_price_mad": 199,
              "winning_hooks": "2 ou 3 hooks marketing percutants en français/darija adaptés aux parents",
              "customer_pain_points": "Problèmes parentaux résolus par ce produit (écrans, devoirs, autonomie...)",
              "competitor_links": [{ "label": "Boutique/Concurrent observé", "url": "https://...", "price_mad": 220 }],
              "supplier_links": [{ "label": "Sourcing / Recherche Alibaba/1688", "url": "https://www.alibaba.com/trade/search?SearchText=..." }],
              "trend_direction": "rising" | "steady" | "seasonal",
              "trend_summary": "Résumé tendance sur la période",
              "analysis_paragraphs_html": "<p>Synthèse structurée (positionnement prix Maroc/France, différenciation TefLook, contenu kit recommandé).</p>"
            }
          ]
        }`,
      ].join("\n");

      const customModel = process.env.RESEARCH_GEMINI_MODEL?.trim();
      const modelCandidates = Array.from(
        new Set(
          [
            customModel,
            "gemini-3.5-flash",
            "gemini-3.5-flash-lite",
            "gemini-3.6-flash",
            "gemini-3.7-flash",
            "gemini-3.1-flash-lite",
          ].filter((m): m is string => Boolean(m))
        )
      );

      const geminiDeadline = AbortSignal.timeout(25_000);
      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null =
        null;
      let lastGeminiErr: unknown = null;

      // Attempt 1: With Google Search Grounding enabled
      for (const modelName of modelCandidates.slice(0, 3)) {
        if (geminiDeadline.aborted) break;
        try {
          response = await ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: {
              tools: [{ googleSearch: {} }],
              temperature: 0.35,
              maxOutputTokens: MAX_SYNTHESIS_TOKENS,
              abortSignal: AbortSignal.any([geminiDeadline, AbortSignal.timeout(8_000)]),
            },
          });
          break;
        } catch (err) {
          lastGeminiErr = err;
          const msg = err instanceof Error ? err.message : String(err);
          const status = (err as { status?: number })?.status;
          // Retry next candidate on 404 (deprecated/unavailable) or 429 (model/grounding quota)
          if (
            status === 404 ||
            status === 429 ||
            /not found|no longer available|404|429|quota|resource_exhausted/i.test(
              msg
            )
          ) {
            continue;
          }
          throw err;
        }
      }

      // Attempt 2: If Search Grounding tool hit quota (429), synthesize using live SerpApi data without tool
      if (!response) {
        for (const modelName of modelCandidates.slice(0, 3)) {
          if (geminiDeadline.aborted) break;
          try {
            response = await ai.models.generateContent({
              model: modelName,
              contents: prompt,
              config: {
                temperature: 0.35,
                maxOutputTokens: MAX_SYNTHESIS_TOKENS,
                abortSignal: AbortSignal.any([geminiDeadline, AbortSignal.timeout(8_000)]),
              },
            });
            notices.push(
              `Synthèse Gemini effectuée via ${modelName} (quota Google Search Grounding indisponible sur cette clé, appui sur SerpApi en direct).`
            );
            break;
          } catch (err) {
            lastGeminiErr = err;
            continue;
          }
        }
      }

      if (!response) {
        throw lastGeminiErr instanceof Error
          ? lastGeminiErr
          : new Error("Aucun modèle Gemini disponible pour répondre.");
      }

      const candidate = response.candidates?.[0] as Record<string, any> | undefined;
      const chunks = candidate?.groundingMetadata?.groundingChunks;
      if (Array.isArray(chunks)) {
        for (const ch of chunks.slice(0, 30)) {
          const uri = ch?.web?.uri;
          const title = ch?.web?.title;
          if (typeof uri === "string" && uri.startsWith("http")) {
            groundingSources.push({
              title: typeof title === "string" && title ? title : uri,
              url: uri,
            });
          }
        }
      }

      const rawText = response.text || "";
      const parsed = rawText.length <= MAX_SYNTHESIS_CHARS ? extractJsonBlock(rawText) : null;
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.opportunities)
        ? parsed.opportunities
        : [];

      if (list.length > 0) {
        geminiUsed = true;
        synthesizedItems = list.slice(0, 15).map((raw: Record<string, any>, idx: number) => {
          const kw = String(raw.keyword || cleanKeywords[idx % cleanKeywords.length] || "");
          const serpCtx = serpSnippetsByKeyword[kw];
          const compLinks = Array.isArray(raw.competitor_links)
            ? raw.competitor_links
                .filter((l: any) => l?.url)
                .map((l: any) => ({
                  label: String(l.label || l.url),
                  url: String(l.url),
                  ...(l.price_mad ? { price_mad: Number(l.price_mad) } : {}),
                }))
            : [];

          if (serpCtx?.organicLinks) {
            for (const sl of serpCtx.organicLinks) {
              if (!compLinks.some((c: any) => c.url === sl.url)) {
                compLinks.push({ label: sl.label, url: sl.url });
              }
            }
          }

          const supplierLinks = Array.isArray(raw.supplier_links)
            ? raw.supplier_links
                .filter((l: any) => l?.url)
                .map((l: any) => ({
                  label: String(l.label || "Fournisseur"),
                  url: String(l.url),
                }))
            : [
                {
                  label: `Recherche Alibaba : ${kw}`,
                  url: `https://www.alibaba.com/trade/search?SearchText=${encodeURIComponent(
                    kw
                  )}`,
                },
              ];

          const adLinks = [
            {
              label: `Meta Ad Library (${gl.toUpperCase()})`,
              url: buildAdLibraryUrl(kw, gl === "fr" ? "FR" : "MA"),
              platform: "Meta",
            },
            {
              label: "TikTok Creative Center",
              url: buildTikTokCreativeUrl(kw),
              platform: "TikTok",
            },
          ];

          const resolvedMarket: ResearchTargetMarket =
            raw.target_market === "FR" ||
            raw.target_market === "MA" ||
            raw.target_market === "MA & FR"
              ? raw.target_market
              : params.market;

          return {
            id: `scan-${Date.now()}-${idx}`,
            keyword: kw,
            product_name: String(raw.product_name || kw),
            pillar_category: String(
              raw.pillar_category || TEFLOOK_PILLAR_OPTIONS[0]
            ),
            target_market: resolvedMarket,
            age_group: String(raw.age_group || TEFLOOK_TARGET_AGE.fr),
            status: "Idée",
            opportunity_score: Math.min(
              10,
              Math.max(1, Math.round(Number(raw.opportunity_score) || 7))
            ),
            estimated_cogs_mad: Math.max(
              0,
              Math.round(Number(raw.estimated_cogs_mad) || 50)
            ),
            target_selling_price_mad: Math.max(
              0,
              Math.round(Number(raw.target_selling_price_mad) || 199)
            ),
            winning_hooks: String(raw.winning_hooks || ""),
            customer_pain_points: String(raw.customer_pain_points || ""),
            competitor_links: compLinks.slice(0, 8),
            supplier_links: supplierLinks.slice(0, 5),
            ad_library_links: adLinks,
            google_trends_data: {
              interest_score: serpCtx?.trendsAvg ?? 72,
              trend_direction:
                raw.trend_direction === "rising" ||
                raw.trend_direction === "seasonal"
                  ? raw.trend_direction
                  : "steady",
              timeframe: trendsDate,
              geo: trendsGeo,
              summary: String(
                raw.trend_summary ||
                  (serpCtx?.trendsPeak
                    ? `Pic Google Trends ${trendsGeo} (${trendsDate}) : ${serpCtx.trendsPeak}/100`
                    : `Demande active détectée sur ${resolvedMarket}`)
              ),
            },
            rich_notes_html: String(
              raw.analysis_paragraphs_html ||
                `<p>Analyse automatique générée pour <strong>${kw}</strong> (${resolvedMarket}).</p>`
            ),
          };
        });
      }
    } catch (gemErr) {
      notices.push(
        `Gemini Google Search Grounding : ${
          gemErr instanceof Error ? gemErr.message : "erreur temporaire"
        }`
      );
    }
  } else {
    notices.push(
      "GEMINI_API_KEY / RESEARCH_GEMINI_API_KEY non configurée : synthèse IA désactivée."
    );
  }

  // Fallback synthesis purely from live SerpApi hits if Gemini failed/unconfigured while SerpApi returned real hits
  if (synthesizedItems.length === 0 && serpapiUsed) {
    synthesizedItems = cleanKeywords.map((kw, idx) => {
      const ctx = serpSnippetsByKeyword[kw] || { organicLinks: [] };
      const adCountry = params.market === "FR" ? "FR" : "MA";
      return {
        id: `scan-serp-${Date.now()}-${idx}`,
        keyword: kw,
        product_name: kw.charAt(0).toUpperCase() + kw.slice(1),
        pillar_category: TEFLOOK_PILLAR_OPTIONS[0],
        target_market: params.market,
        age_group: TEFLOOK_TARGET_AGE.fr,
        status: "Idée",
        opportunity_score:
          ctx.trendsAvg && ctx.trendsAvg >= 50 ? 8 : 6,
        estimated_cogs_mad: 45,
        target_selling_price_mad: 199,
        winning_hooks: "",
        customer_pain_points: "",
        competitor_links: ctx.organicLinks.map((o) => ({
          label: o.label,
          url: o.url,
        })),
        supplier_links: [
          {
            label: `Alibaba : ${kw}`,
            url: `https://www.alibaba.com/trade/search?SearchText=${encodeURIComponent(kw)}`,
          },
        ],
        ad_library_links: [
          {
            label: `Meta Ad Library (${adCountry})`,
            url: buildAdLibraryUrl(kw, adCountry),
            platform: "Meta",
          },
          {
            label: "TikTok Creative Center",
            url: buildTikTokCreativeUrl(kw),
            platform: "TikTok",
          },
        ],
        google_trends_data: {
          interest_score: ctx.trendsAvg,
          trend_direction: "steady",
          timeframe: trendsDate,
          geo: trendsGeo,
          summary: ctx.trendsPeak
            ? `Google Trends ${trendsGeo} (${trendsDate}) : pic ${ctx.trendsPeak}/100, moyenne ${ctx.trendsAvg}/100`
            : "Données SERP collectées en direct",
        },
        rich_notes_html: `<h3>Résultats SERP en direct pour « ${kw} »</h3><ul>${ctx.organicLinks
          .map(
            (l) =>
              `<li><a href="${l.url}" target="_blank" rel="noopener noreferrer">${l.label}</a> — ${l.snippet}</li>`
          )
          .join("")}</ul>`,
      };
    });
  }

  return {
    results: synthesizedItems,
    keywordsScanned: cleanKeywords,
    serpapiUsed,
    serpapiKeysCount: serpKeys.length,
    geminiUsed,
    groundingSources,
    notices,
  };
}
