import { GoogleGenAI } from "@google/genai";
import {
  buildAlibabaSearchUrl,
  buildFbAdLibraryUrl,
  buildTikTokCreativeCenterUrl,
  getDefaultCitiesForCountry,
  normalizeCountryCode,
  type HunterNicheMode,
  type HunterTimeframe,
} from "@/lib/hunter-types";

export interface HunterScanDeepLink {
  keyword: string;
  country: string;
  fbAdLibraryUrl: string;
  tiktokCreativeUrl: string;
  semrushUrl: string;
  googleTrendsUrl: string;
}

export interface DiscoveredTrendKeyword {
  keyword: string;
  source: "google_trends_now" | "gemini_grounding" | "user_seed" | "fallback";
  traffic?: string;
  reason?: string;
}

export interface HunterScrapeOutput {
  country: string;
  timeframe: HunterTimeframe;
  autonomousMode: boolean;
  discoveredTrends: DiscoveredTrendKeyword[];
  keywordsScanned: string[];
  serpapiUsed: boolean;
  serpapiKeysCount: number;
  geminiUsed: boolean;
  engineStatus: {
    serpapi: string;
    gemini: string;
  };
  groundingSources: Array<{ title: string; url: string }>;
  deepLinks: HunterScanDeepLink[];
  notices: string[];
  generated: {
    trends: Array<Record<string, any>>;
    cities: Array<Record<string, any>>;
    semrush: Array<Record<string, any>>;
    tiktokAds: Array<Record<string, any>>;
    facebookAds: Array<Record<string, any>>;
    competitors: Array<Record<string, any>>;
    sourcing: Array<Record<string, any>>;
    filtrage: Array<Record<string, any>>;
  };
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

function mapTimeframeToSerpTrends(tf: HunterTimeframe): string {
  switch (tf) {
    case "24h":
      return "now 1-d";
    case "7j":
      return "now 7-d";
    case "1m":
    default:
      return "today 1-m";
  }
}

function mapTimeframeToTbs(tf: HunterTimeframe): string {
  switch (tf) {
    case "24h":
      return "qdr:d";
    case "7j":
      return "qdr:w";
    case "1m":
    default:
      return "qdr:m";
  }
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} : délai dépassé (${Math.round(timeoutMs / 1000)}s)`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchSerpApiWithKeyRotation(
  keys: string[],
  startIndex: number,
  queryParams: Record<string, string>
): Promise<{ data: any | null; nextKeyIndex: number; timedOut?: boolean }> {
  if (keys.length === 0) return { data: null, nextKeyIndex: 0 };

  const maxAttempts = Math.min(keys.length, 2);
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const idx = (startIndex + attempt) % keys.length;
    const apiKey = keys[idx];
    const params = new URLSearchParams({
      ...queryParams,
      api_key: apiKey,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`https://serpapi.com/search.json?${params.toString()}`, {
        signal: controller.signal,
        cache: "no-store",
      });

      if (res.status === 401 || res.status === 403 || res.status === 429) {
        continue;
      }
      if (!res.ok) continue;

      const json = await res.json();
      if (json?.error && /quota|rate|invalid|limit/i.test(String(json.error))) {
        continue;
      }
      return { data: json, nextKeyIndex: (idx + 1) % keys.length };
    } catch (err) {
      const isAbort =
        err instanceof Error &&
        (err.name === "AbortError" || /abort/i.test(err.message));
      if (attempt === maxAttempts - 1 && isAbort) {
        return { data: null, nextKeyIndex: (idx + 1) % keys.length, timedOut: true };
      }
      continue;
    } finally {
      clearTimeout(timer);
    }
  }

  return { data: null, nextKeyIndex: (startIndex + 1) % keys.length };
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
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    } catch {}
  }
  return null;
}

export async function runProductHunterScan(params: {
  country: string;
  timeframe: HunterTimeframe;
  keywords?: string[];
  nicheMode?: HunterNicheMode;
}): Promise<HunterScrapeOutput> {
  const country = normalizeCountryCode(params.country);
  const timeframe: HunterTimeframe =
    params.timeframe === "24h" || params.timeframe === "1m"
      ? params.timeframe
      : "7j";
  const nicheMode: HunterNicheMode = params.nicheMode || "mixed";

  const userKeywords = Array.from(
    new Set((params.keywords || []).map((k) => k.trim()).filter(Boolean))
  ).slice(0, 5);
  const autonomousMode = userKeywords.length === 0;

  const serpKeys = getSerpApiKeys();
  const geminiKey = getGeminiResearchKey();
  const notices: string[] = [];

  const gl = country.toLowerCase() === "uk" ? "gb" : country.toLowerCase();
  const trendsGeo = country === "UK" ? "GB" : country;
  const trendsDate = mapTimeframeToSerpTrends(timeframe);
  const googleTbs = mapTimeframeToTbs(timeframe);
  const defaultCities = getDefaultCitiesForCountry(country);

  let serpapiUsed = false;
  let serpapiStatus = serpKeys.length > 0 ? "En attente" : "Non configurée";

  const discoveredTrends: DiscoveredTrendKeyword[] = userKeywords.map((kw) => ({
    keyword: kw,
    source: "user_seed",
    reason: "Mot-clé saisi manuellement",
  }));

  // Stage 1: Autonomous Google Trends Trending Now discovery (8000ms timeout)
  if (autonomousMode && serpKeys.length > 0) {
    try {
      const trendingHours = timeframe === "24h" ? "24" : "168";
      const trendingRes = await fetchSerpApiWithKeyRotation(serpKeys, 0, {
        engine: "google_trends_trending_now",
        geo: trendsGeo,
        hours: trendingHours,
        hl: "fr",
      });

      if (trendingRes.data) {
        serpapiUsed = true;
        const rawTrending = Array.isArray(trendingRes.data.trending_searches)
          ? trendingRes.data.trending_searches
          : [];
        for (const item of rawTrending.slice(0, 5)) {
          const kw = String(item?.query || "").trim();
          if (!kw) continue;
          if (!discoveredTrends.some((d) => d.keyword.toLowerCase() === kw.toLowerCase())) {
            discoveredTrends.push({
              keyword: kw,
              source: "google_trends_now",
              traffic:
                typeof item?.search_volume === "number"
                  ? `${item.search_volume.toLocaleString("fr-FR")}+ rech.`
                  : typeof item?.increase_percentage === "number"
                  ? `+${item.increase_percentage}%`
                  : undefined,
              reason: `Tendance live Google Trends (${trendsGeo})`,
            });
          }
        }
        if (rawTrending.length === 0) {
          notices.push(
            `Google Trends Trending Now (${trendsGeo}) n'a retourné aucune requête directe : Gemini Grounding prend le relais.`
          );
        }
      } else if (trendingRes.timedOut) {
        notices.push(
          `SerpApi google_trends_trending_now (${trendsGeo}) timeout (8s) : bascule vers Gemini Grounding.`
        );
      }
    } catch (err) {
      notices.push(
        `Découverte Google Trends Trending Now ignorée (${
          err instanceof Error ? err.message : "erreur réseau"
        }).`
      );
    }
  } else if (serpKeys.length === 0) {
    notices.push(
      autonomousMode
        ? "SERPAPI_KEYS non configurée : Gemini Search Grounding auto-découvre les tendances Google Trends en direct."
        : "SERPAPI_KEYS non configurée : Gemini alimente directement le pipeline 8 étapes."
    );
  }

  const serpContextByKw: Record<
    string,
    {
      organic: Array<{ title: string; url: string; snippet: string }>;
      relatedQueries: string[];
      topCities: string[];
      trendsPeak?: number;
    }
  > = {};

  const serpSeedSlice = discoveredTrends.map((d) => d.keyword).slice(0, 3);

  if (serpKeys.length > 0 && serpSeedSlice.length > 0) {
    let serpTimeouts = 0;
    try {
      const kwSettled = await Promise.allSettled(
        serpSeedSlice.map(async (kw, kwIdx) => {
          const baseKeyIdx = kwIdx % serpKeys.length;
          const [searchResSettled, trendsResSettled, geoResSettled, relatedResSettled] =
            await Promise.allSettled([
              fetchSerpApiWithKeyRotation(serpKeys, baseKeyIdx, {
                engine: "google",
                q: `${kw} ${country === "MA" ? "maroc prix" : country === "FR" ? "france prix" : country}`,
                gl,
                hl: "fr",
                tbs: googleTbs,
                num: "6",
              }),
              fetchSerpApiWithKeyRotation(serpKeys, baseKeyIdx + 1, {
                engine: "google_trends",
                q: kw,
                geo: trendsGeo,
                date: trendsDate,
                data_type: "TIMESERIES",
              }),
              fetchSerpApiWithKeyRotation(serpKeys, baseKeyIdx, {
                engine: "google_trends",
                q: kw,
                geo: trendsGeo,
                date: trendsDate,
                data_type: "GEO_MAP_DATA",
              }),
              fetchSerpApiWithKeyRotation(serpKeys, baseKeyIdx + 1, {
                engine: "google_trends",
                q: kw,
                geo: trendsGeo,
                date: trendsDate,
                data_type: "RELATED_QUERIES",
              }),
            ]);

          const organic: Array<{ title: string; url: string; snippet: string }> = [];
          if (searchResSettled.status === "fulfilled") {
            if (searchResSettled.value.timedOut) serpTimeouts += 1;
            const sd = searchResSettled.value.data;
            if (sd) {
              serpapiUsed = true;
              const results = Array.isArray(sd.organic_results)
                ? sd.organic_results
                : [];
              for (const r of results.slice(0, 5)) {
                if (r?.link) {
                  organic.push({
                    title: String(r.title || r.displayed_link || kw),
                    url: String(r.link),
                    snippet: String(r.snippet || ""),
                  });
                }
              }
            }
          }

          let trendsPeak: number | undefined;
          if (trendsResSettled.status === "fulfilled") {
            if (trendsResSettled.value.timedOut) serpTimeouts += 1;
            const td = trendsResSettled.value.data;
            const timeline = td?.interest_over_time?.timeline_data;
            if (Array.isArray(timeline) && timeline.length > 0) {
              serpapiUsed = true;
              const vals = timeline
                .map((pt: any) => Number(pt?.values?.[0]?.extracted_value ?? 0))
                .filter((n: number) => Number.isFinite(n));
              if (vals.length > 0) trendsPeak = Math.max(...vals);
            }
          }

          const topCities: string[] = [];
          if (geoResSettled.status === "fulfilled") {
            if (geoResSettled.value.timedOut) serpTimeouts += 1;
            const gd = geoResSettled.value.data;
            const regionData = gd?.interest_by_region;
            if (Array.isArray(regionData) && regionData.length > 0) {
              serpapiUsed = true;
              for (const item of regionData.slice(0, 5)) {
                const name = String(item?.location || "").trim();
                if (name) topCities.push(name);
              }
            }
          }

          const relatedQueries: string[] = [];
          if (relatedResSettled.status === "fulfilled") {
            if (relatedResSettled.value.timedOut) serpTimeouts += 1;
            const rd = relatedResSettled.value.data;
            const rising = rd?.related_queries?.rising;
            const topQ = rd?.related_queries?.top;
            if (Array.isArray(rising)) {
              serpapiUsed = true;
              for (const r of rising.slice(0, 4)) {
                if (r?.query) relatedQueries.push(String(r.query));
              }
            }
            if (Array.isArray(topQ)) {
              serpapiUsed = true;
              for (const r of topQ.slice(0, 4)) {
                if (r?.query) relatedQueries.push(String(r.query));
              }
            }
          }

          return {
            kw,
            context: {
              organic,
              relatedQueries: Array.from(new Set(relatedQueries)),
              topCities: topCities.length > 0 ? topCities : defaultCities.slice(0, 4),
              trendsPeak,
            },
          };
        })
      );

      for (const item of kwSettled) {
        if (item.status === "fulfilled") {
          serpContextByKw[item.value.kw] = item.value.context;
        }
      }

      if (serpapiUsed) {
        serpapiStatus =
          serpTimeouts > 0
            ? `OK partiel (${serpTimeouts} timeout(s) ignoré(s))`
            : "OK (Google Search + Trends parallèles)";
      } else {
        serpapiStatus =
          serpTimeouts > 0
            ? "Timeout réseau (basculé sur Gemini + Deep Links)"
            : "Aucune donnée retournée (quota ou clé invalide)";
        notices.push(`SerpApi : ${serpapiStatus}.`);
      }
    } catch (serpErr) {
      serpapiStatus = `Erreur ignorée (${
        serpErr instanceof Error ? serpErr.message : "réseau"
      })`;
      notices.push(`SerpApi indisponible (${serpapiStatus}).`);
    }
  } else if (serpKeys.length > 0 && serpapiUsed) {
    serpapiStatus = "OK (Google Trends Trending Now)";
  }

  let geminiUsed = false;
  let geminiStatus = geminiKey ? "En attente" : "Clé API manquante";
  const groundingSources: Array<{ title: string; url: string }> = [];
  let aiData: Record<string, any> | null = null;

  const nicheInstruction =
    nicheMode === "teflook"
      ? "Concentre toutes les opportunités sur l'univers TefLook : jouets éducatifs Montessori, kits sans écran, tableaux de routine enfant, ergonomie scolaire, parentalité positive."
      : nicheMode === "winning_ecom"
      ? "Concentre les opportunités sur des produits gagnants e-commerce COD généralistes à fort problème résolu et forte marge (beauté, maison intelligente, fitness, gadgets pratiques)."
      : "Combine des idées cœur de cible TefLook (jouets Montessori, routine enfant, sans écran) ET des produits e-commerce COD gagnants complémentaires à fort potentiel viral.";

  if (geminiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey: geminiKey });
      const prompt = [
        "Tu es un Head of Product Research e-commerce COD senior (pipeline Excel 8 étapes).",
        `Marché cible : pays "${country}" (villes principales suggérées : ${defaultCities.join(", ")}), période "${timeframe}".`,
        nicheInstruction,
        discoveredTrends.length > 0
          ? `Mots-clés / tendances Google Trends détectés : ${JSON.stringify(
              discoveredTrends.map((d) => d.keyword)
            )}`
          : `MODE DÉCOUVERTE AUTONOME : L'utilisateur n'a pas fourni de mots-clés. Identifie d'abord 3 à 5 recherches e-commerce / produits actuellement en forte hausse sur Google Trends dans le pays "${country}" sur "${timeframe}" adaptées à la niche demandée.`,
        Object.keys(serpContextByKw).length > 0
          ? `Signaux SerpApi collectés en amont : ${JSON.stringify(serpContextByKw)}`
          : "Utilise Google Search Grounding pour extraire des tendances réelles en hausse, questions consommateurs, boutiques concurrentes et idées de nouveaux produits.",
        "",
        "Retourne STRICTEMENT un objet JSON valide (sans texte ni markdown autour) respectant cette structure exacte :",
        `{
  "discovered_trends": [
    {
      "keyword": "mot-clé tendance découvert",
      "reason": "Pourquoi ce mot-clé explose actuellement"
    }
  ],
  "trends": [
    {
      "keyword_official": "mot-clé principal 24h/7j",
      "keyword_1m_research": "variante recherche 1 mois",
      "keyword_after_research": "mot-clé validé final",
      "questions": ["question parent/acheteur 1 ?", "question 2 ?"]
    }
  ],
  "cities": [
    {
      "city": "Casablanca",
      "keyword_official": "mot-clé officiel",
      "keyword_city": "mot-clé localisé ville",
      "keyword_cities_key": ["variante locale 1", "variante 2"],
      "final_keyword_city": "mot-clé final retenu",
      "noted_product": "Nom du produit associé",
      "filter_status": "Win"
    }
  ],
  "semrush": [
    {
      "keyword_official": "mot-clé overview",
      "search_volume": 4800,
      "global_volume": 29500,
      "keyword_difficulty": 34,
      "keyword_variations": ["variante 1", "variante 2", "variante 3"],
      "questions": ["comment...", "quel prix..."],
      "keyword_strategy": "Angle SEO/Ads recommandé (ex: Pack parent + urgence livraison COD)"
    }
  ],
  "tiktok_ads": [
    {
      "platform": "TikTok Ads" | "TikTok Product" | "TikTok Keyword",
      "keyword": "mot-clé",
      "objective": "Conversions",
      "days_running": 18,
      "ad_format": "UGC Hook + Demo 9:16",
      "likes": 4200,
      "shares": 380,
      "impressions": "180K+",
      "six_sec_view_rate": "34%",
      "rank_percent": "Top 5%",
      "ctr": "2.8%",
      "cpc_cost": "0.14$",
      "ad_text": "Hook viral TikTok adapté au marché...",
      "brand_name": "Marque / Boutique exemple",
      "product_name": "Nom du produit gagnant"
    }
  ],
  "facebook_ads": [
    {
      "platform": "Facebook Library" | "4 Win Countries",
      "keyword": "mot-clé",
      "store_name": "Nom boutique observée",
      "fb_page": "Page Facebook",
      "product_page_link": "https://...",
      "product_name": "Nom du produit",
      "ad_text": "Copywriting annonce Meta",
      "duplication_count": 7
    }
  ],
  "competitors": [
    {
      "competitor_name": "Concurrent observé",
      "website_url": "https://...",
      "product_categories": "Catégorie",
      "product_name": "Nom du produit",
      "pricing": "199 MAD (ou 29 EUR)",
      "customer_reviews": "Avis clients observés",
      "ratings": 4.7,
      "social_media_presence": "Instagram 25K / TikTok actif",
      "shipping_policies": "COD 24-48h gratuit dès 250 MAD",
      "promotional_strategies": "Bundle -20% / Pack fratrie",
      "hashtags": "#montessorimaroc #enfant",
      "primary_keywords": "mot-clé principal",
      "official_keywords": "mot-clé officiel",
      "creative_approach": "Avant/Après parent débordé -> enfant calme",
      "sales_countries": "${country}",
      "campaign_goal": "COD Lead / Vente directe",
      "similar_product_a": "Variante A",
      "similar_product_b": "Variante B",
      "similar_product_c": "Variante C",
      "similar_product_d": "Variante D",
      "reviews_for_usp": "Ce que les clients adorent / reprochent (base USP)"
    }
  ],
  "sourcing": [
    {
      "noted_product": "Nom du produit noté",
      "source_of_product": "Concurrent / TikTok",
      "old_product_name": "Nom de référence",
      "similar_product_a": "Option A Standard",
      "cost_a": 38,
      "price_selling_a": 199,
      "similar_product_b": "Option B Deluxe",
      "cost_b": 52,
      "price_selling_b": 249
    }
  ],
  "filtrage": [
    {
      "product_name": "Nom produit candidat",
      "product_cost_estimation": 42,
      "four_angles_validation": "Douleur écrans / Autonomie / Cadeau / Gain temps parents",
      "niche_validation": "Forte demande parentale 3-10 ans",
      "benefit_of_product": "Bénéfice clé mesurable",
      "market_analysis": "Analyse concurrence & demande locale",
      "occasion": "Rentrée / Anniversaires / Vacances",
      "time_before_occasion": "Disponible toute l'année",
      "marketplace_rating": "4.6/5 sur Amazon/Jumia",
      "logistics_notes": "Léger <500g, packaging compact anti-casse",
      "buying_power": "Accessible CSP moyenne (${country})",
      "competition_saturation": "Faible à moyenne",
      "product_audience_volume": "500K+ parents actifs",
      "final_result": "Fort potentiel test COD"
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
          ].filter((m): m is string => Boolean(m))
        )
      );

      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null =
        null;
      let lastErr: unknown = null;
      let usedModelLabel = "";
      let usedGrounding = false;

      // Attempt 1: Google Search Grounding (bounded 9000ms timeout)
      for (const modelName of modelCandidates) {
        try {
          response = await withTimeout(
            ai.models.generateContent({
              model: modelName,
              contents: prompt,
              config: {
                tools: [{ googleSearch: {} }],
                temperature: 0.35,
              },
            }),
            9000,
            `Gemini Grounding (${modelName})`
          );
          usedModelLabel = modelName;
          usedGrounding = true;
          break;
        } catch (err) {
          lastErr = err;
          const msg = err instanceof Error ? err.message : String(err);
          const status = (err as { status?: number })?.status;
          if (
            status === 404 ||
            status === 429 ||
            /not found|no longer available|404|429|quota|resource_exhausted|délai dépassé|timeout|fetch/i.test(
              msg
            )
          ) {
            continue;
          }
          break;
        }
      }

      // Attempt 2: Fast non-tool synthesis fallback (9000ms timeout)
      if (!response) {
        for (const modelName of modelCandidates) {
          try {
            response = await withTimeout(
              ai.models.generateContent({
                model: modelName,
                contents: prompt,
                config: { temperature: 0.35 },
              }),
              9000,
              `Gemini Synthèse (${modelName})`
            );
            usedModelLabel = modelName;
            notices.push(
              `Synthèse Product Hunter générée via ${modelName} (Google Search Grounding indisponible/quota 429 — appui sur SerpApi + connaissances marché).`
            );
            break;
          } catch (err) {
            lastErr = err;
            continue;
          }
        }
      }

      if (!response) {
        const errMsg =
          lastErr instanceof Error ? lastErr.message : "Aucun modèle Gemini disponible";
        geminiStatus = `Fallback local (${errMsg})`;
        notices.push(
          `Gemini indisponible (${errMsg}) — génération structurée depuis SerpApi + Deep Links.`
        );
      } else {
        const candidate = response.candidates?.[0] as Record<string, any> | undefined;
        const chunks = candidate?.groundingMetadata?.groundingChunks;
        if (Array.isArray(chunks)) {
          for (const ch of chunks) {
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

        aiData = extractJsonBlock(response.text || "");
        geminiUsed = Boolean(aiData);
        geminiStatus = geminiUsed
          ? `OK (${usedModelLabel}${usedGrounding ? " + Search Grounding" : " sans Grounding"})`
          : `Réponse non JSON (${usedModelLabel}) — fallback utilisé`;
      }
    } catch (err) {
      geminiStatus = `Erreur (${err instanceof Error ? err.message : "inconnue"})`;
      notices.push(
        `Gemini indisponible (${
          err instanceof Error ? err.message : "erreur inconnue"
        }) — génération de base depuis SerpApi + Deep Links.`
      );
    }
  }

  // Merge any auto-discovered trends from Gemini Search Grounding
  if (aiData && Array.isArray(aiData.discovered_trends)) {
    for (const item of aiData.discovered_trends) {
      const kw = String(item?.keyword || "").trim();
      if (!kw) continue;
      if (!discoveredTrends.some((d) => d.keyword.toLowerCase() === kw.toLowerCase())) {
        discoveredTrends.push({
          keyword: kw,
          source: "gemini_grounding",
          reason: typeof item?.reason === "string" ? item.reason.trim() : undefined,
        });
      }
    }
  }
  if (aiData && Array.isArray(aiData.trends)) {
    for (const item of aiData.trends) {
      const kw = String(item?.keyword_official || "").trim();
      if (!kw) continue;
      if (!discoveredTrends.some((d) => d.keyword.toLowerCase() === kw.toLowerCase())) {
        discoveredTrends.push({
          keyword: kw,
          source: "gemini_grounding",
          reason: "Tendance extraite pour l'étape 1",
        });
      }
    }
  }

  // Fallback discovery pool when external APIs are unconfigured or timed out
  if (discoveredTrends.length === 0) {
    const fallbackSeeds =
      nicheMode === "teflook"
        ? ["tableau routine enfant", "jouet montessori bois", "jeu calme sans écran"]
        : nicheMode === "winning_ecom"
        ? ["mini imprimante thermique", "correcteur posture dos", "organiseur bureau magnétique"]
        : ["tableau routine enfant", "jouet montessori bois", "correcteur posture enfant"];
    for (const kw of fallbackSeeds) {
      discoveredTrends.push({
        keyword: kw,
        source: "fallback",
        reason: `Suggestion ${country} (fallback local)`,
      });
    }
  }

  const finalDiscoveredTrends = discoveredTrends.slice(0, 5);
  const activeKeywords = finalDiscoveredTrends.map((d) => d.keyword);

  const deepLinks: HunterScanDeepLink[] = activeKeywords.map((kw) => ({
    keyword: kw,
    country,
    fbAdLibraryUrl: buildFbAdLibraryUrl(kw, country),
    tiktokCreativeUrl: buildTikTokCreativeCenterUrl(kw, country),
    semrushUrl: `https://www.semrush.com/analytics/keywordoverview/?q=${encodeURIComponent(
      kw
    )}&db=${encodeURIComponent(gl)}`,
    googleTrendsUrl: `https://trends.google.com/trends/explore?date=${encodeURIComponent(
      trendsDate
    )}&geo=${encodeURIComponent(trendsGeo)}&q=${encodeURIComponent(kw)}`,
  }));

  // Build normalized rows ready for Project 2 insertion
  const trendsRows: Array<Record<string, any>> = [];
  const cityRows: Array<Record<string, any>> = [];
  const semrushRows: Array<Record<string, any>> = [];
  const tiktokAds: Array<Record<string, any>> = [];
  const facebookAds: Array<Record<string, any>> = [];
  const competitorRows: Array<Record<string, any>> = [];
  const sourcingRows: Array<Record<string, any>> = [];
  const filtrageRows: Array<Record<string, any>> = [];

  if (aiData && Array.isArray(aiData.trends)) {
    for (const item of aiData.trends) {
      const kw = String(item?.keyword_official || activeKeywords[0]).trim();
      if (!kw) continue;
      trendsRows.push({
        timeframe,
        country,
        city: "",
        keyword_official: kw,
        keyword_city: String(item?.keyword_1m_research || `${kw} ${country}`).trim(),
        keyword_after_research: String(item?.keyword_after_research || kw).trim(),
        questions: Array.isArray(item?.questions)
          ? item.questions.map((q: unknown) => String(q).trim()).filter(Boolean)
          : [],
        filter_status: "Pending",
      });
    }
  }
  if (trendsRows.length === 0) {
    for (const kw of activeKeywords) {
      const s = serpContextByKw[kw];
      trendsRows.push({
        timeframe,
        country,
        city: "",
        keyword_official: kw,
        keyword_city: s?.relatedQueries[0] || `${kw} 1m`,
        keyword_after_research: s?.relatedQueries[1] || kw,
        questions: [`Quel est le meilleur ${kw} ?`, `Où acheter ${kw} (${country}) ?`],
        filter_status: "Pending",
      });
    }
  }

  if (aiData && Array.isArray(aiData.cities)) {
    for (const item of aiData.cities) {
      const kw = String(item?.keyword_official || activeKeywords[0]).trim();
      const city = String(item?.city || defaultCities[0]).trim();
      if (!kw || !city) continue;
      cityRows.push({
        timeframe,
        country,
        city,
        keyword_official: kw,
        keyword_city: String(item?.keyword_city || `${kw} ${city}`).trim(),
        keyword_variations: Array.isArray(item?.keyword_cities_key)
          ? item.keyword_cities_key.map((v: unknown) => String(v).trim()).filter(Boolean)
          : [`${kw} ${city}`],
        keyword_after_research: String(
          item?.final_keyword_city || `${kw} ${city}`
        ).trim(),
        noted_product: String(item?.noted_product || kw).trim(),
        filter_status: String(item?.filter_status || "Keep").trim(),
      });
    }
  }
  if (cityRows.length === 0) {
    for (const kw of activeKeywords.slice(0, 2)) {
      const cities = serpContextByKw[kw]?.topCities || defaultCities.slice(0, 3);
      for (const city of cities.slice(0, 3)) {
        cityRows.push({
          timeframe,
          country,
          city,
          keyword_official: kw,
          keyword_city: `${kw} ${city}`,
          keyword_variations: [`${kw} ${city}`, `acheter ${kw} ${city}`],
          keyword_after_research: `${kw} ${city} COD`,
          noted_product: kw,
          filter_status: "Keep",
        });
      }
    }
  }

  if (aiData && Array.isArray(aiData.semrush)) {
    for (const item of aiData.semrush) {
      const kw = String(item?.keyword_official || activeKeywords[0]).trim();
      if (!kw) continue;
      semrushRows.push({
        timeframe: "1m",
        country,
        city: "",
        keyword_official: kw,
        search_volume: Math.max(0, Math.round(Number(item?.search_volume) || 0)),
        global_volume: Math.max(0, Math.round(Number(item?.global_volume) || 0)),
        keyword_difficulty: Math.min(
          100,
          Math.max(0, Math.round(Number(item?.keyword_difficulty) || 25))
        ),
        keyword_variations: Array.isArray(item?.keyword_variations)
          ? item.keyword_variations.map((v: unknown) => String(v).trim()).filter(Boolean)
          : [],
        questions: Array.isArray(item?.questions)
          ? item.questions.map((q: unknown) => String(q).trim()).filter(Boolean)
          : [],
        keyword_strategy: String(item?.keyword_strategy || "").trim(),
        filter_status: "Semrush",
      });
    }
  }
  if (semrushRows.length === 0) {
    for (const kw of activeKeywords) {
      const s = serpContextByKw[kw];
      semrushRows.push({
        timeframe: "1m",
        country,
        city: "",
        keyword_official: kw,
        search_volume: s?.trendsPeak ? s.trendsPeak * 45 : 1200,
        global_volume: s?.trendsPeak ? s.trendsPeak * 280 : 14500,
        keyword_difficulty: 28,
        keyword_variations: s?.relatedQueries || [`${kw} pas cher`, `${kw} avis`],
        questions: [`Comment choisir ${kw} ?`],
        keyword_strategy: "Vérifier sur Semrush via lien direct puis lancer test créa TikTok/Meta",
        filter_status: "Semrush",
      });
    }
  }

  if (aiData && Array.isArray(aiData.tiktok_ads)) {
    for (const item of aiData.tiktok_ads) {
      const kw = String(item?.keyword || activeKeywords[0]).trim();
      const platform =
        item?.platform === "TikTok Product" || item?.platform === "TikTok Keyword"
          ? item.platform
          : "TikTok Ads";
      tiktokAds.push({
        platform,
        timeframe: timeframe === "24h" ? "24h" : "7j",
        keyword: kw,
        region: country,
        objective: String(item?.objective || "Conversions").trim(),
        days_running: Math.max(1, Math.round(Number(item?.days_running) || 7)),
        ad_format: String(item?.ad_format || "UGC 9:16").trim(),
        likes: Math.max(0, Math.round(Number(item?.likes) || 0)),
        shares: Math.max(0, Math.round(Number(item?.shares) || 0)),
        impressions: String(item?.impressions || "50K+").trim(),
        six_sec_view_rate: String(item?.six_sec_view_rate || "28%").trim(),
        rank_percent: String(item?.rank_percent || "Top 10%").trim(),
        ctr: String(item?.ctr || "2.1%").trim(),
        cpc_cost: String(item?.cpc_cost || "0.18$").trim(),
        ad_text: String(item?.ad_text || "").trim(),
        brand_name: String(item?.brand_name || "Store TikTok").trim(),
        store_name: String(item?.brand_name || "Store TikTok").trim(),
        product_name: String(item?.product_name || kw).trim(),
        product_niche: nicheMode === "teflook" ? "Éveil & Montessori" : "Winning COD",
        ad_link: buildTikTokCreativeCenterUrl(kw, country),
        duplication_count: 1,
      });
    }
  }
  if (tiktokAds.length === 0) {
    for (const kw of activeKeywords.slice(0, 3)) {
      tiktokAds.push({
        platform: "TikTok Ads",
        timeframe: timeframe === "24h" ? "24h" : "7j",
        keyword: kw,
        region: country,
        objective: "Conversions",
        days_running: 14,
        ad_format: "UGC Demo 9:16",
        likes: 1850,
        shares: 140,
        impressions: "90K+",
        six_sec_view_rate: "31%",
        rank_percent: "Top 10%",
        ctr: "2.4%",
        cpc_cost: "0.15$",
        ad_text: `Découvrez ${kw} — livraison COD rapide`,
        brand_name: "À vérifier via Creative Center",
        store_name: "À vérifier via Creative Center",
        product_name: kw,
        product_niche: nicheMode === "teflook" ? "Éveil & Montessori" : "COD",
        ad_link: buildTikTokCreativeCenterUrl(kw, country),
        duplication_count: 1,
      });
    }
  }

  if (aiData && Array.isArray(aiData.facebook_ads)) {
    for (const item of aiData.facebook_ads) {
      const kw = String(item?.keyword || activeKeywords[0]).trim();
      const platform =
        item?.platform === "4 Win Countries" ? "4 Win Countries" : "Facebook Library";
      const lpFallback =
        serpContextByKw[kw]?.organic[0]?.url || "";
      facebookAds.push({
        platform,
        timeframe: "7j",
        keyword: kw,
        region: country,
        store_name: String(item?.store_name || "Boutique Meta").trim(),
        brand_name: String(item?.store_name || "Boutique Meta").trim(),
        fb_page: String(item?.fb_page || item?.store_name || "Page FB").trim(),
        product_page_link: String(item?.product_page_link || lpFallback).trim(),
        product_name: String(item?.product_name || kw).trim(),
        ad_text: String(item?.ad_text || "").trim(),
        ad_link: buildFbAdLibraryUrl(kw, country),
        duplication_count: Math.max(
          1,
          Math.round(Number(item?.duplication_count) || 3)
        ),
      });
    }
  }
  if (facebookAds.length === 0) {
    for (const kw of activeKeywords.slice(0, 3)) {
      const firstOrg = serpContextByKw[kw]?.organic[0];
      facebookAds.push({
        platform: "Facebook Library",
        timeframe: "7j",
        keyword: kw,
        region: country,
        store_name: firstOrg?.title || "Vérifier FB Ad Library",
        fb_page: firstOrg?.title || "Page FB à importer",
        product_page_link: firstOrg?.url || "",
        product_name: kw,
        ad_link: buildFbAdLibraryUrl(kw, country),
        duplication_count: 4,
      });
    }
  }

  if (aiData && Array.isArray(aiData.competitors)) {
    for (const item of aiData.competitors) {
      const kw = activeKeywords[0];
      const orgUrl = serpContextByKw[kw]?.organic[0]?.url || "";
      competitorRows.push({
        competitor_name: String(item?.competitor_name || "Concurrent E-com").trim(),
        website_url: String(item?.website_url || orgUrl).trim(),
        product_categories: String(
          item?.product_categories || "Jouets Éducatifs & Famille"
        ).trim(),
        product_name: String(item?.product_name || kw).trim(),
        pricing: String(item?.pricing || "199 MAD").trim(),
        customer_reviews: String(item?.customer_reviews || "").trim(),
        ratings: Math.min(5, Math.max(0, Number(item?.ratings) || 4.5)),
        social_media_presence: String(item?.social_media_presence || "").trim(),
        shipping_policies: String(item?.shipping_policies || "").trim(),
        promotional_strategies: String(item?.promotional_strategies || "").trim(),
        hashtags: String(item?.hashtags || "").trim(),
        primary_keywords: String(item?.primary_keywords || kw).trim(),
        official_keywords: String(item?.official_keywords || kw).trim(),
        creative_approach: String(item?.creative_approach || "").trim(),
        sales_countries: String(item?.sales_countries || country).trim(),
        campaign_goal: String(item?.campaign_goal || "COD Conversions").trim(),
        similar_product_a: String(item?.similar_product_a || "").trim(),
        similar_product_b: String(item?.similar_product_b || "").trim(),
        similar_product_c: String(item?.similar_product_c || "").trim(),
        similar_product_d: String(item?.similar_product_d || "").trim(),
        reviews_for_usp: String(item?.reviews_for_usp || "").trim(),
      });
    }
  }

  if (aiData && Array.isArray(aiData.sourcing)) {
    for (const item of aiData.sourcing) {
      const name = String(item?.noted_product || activeKeywords[0]).trim();
      sourcingRows.push({
        noted_product: name,
        source_of_product: String(item?.source_of_product || "Scan IA / SerpApi").trim(),
        old_product_name: String(item?.old_product_name || name).trim(),
        similar_product_a: String(item?.similar_product_a || `${name} Modèle A`).trim(),
        cost_a: Number(item?.cost_a) || 40,
        price_selling_a: Number(item?.price_selling_a) || 199,
        supplier_a: buildAlibabaSearchUrl(name),
        similar_product_b: String(item?.similar_product_b || `${name} Modèle B`).trim(),
        cost_b: Number(item?.cost_b) || 55,
        price_selling_b: Number(item?.price_selling_b) || 249,
        supplier_b: buildAlibabaSearchUrl(`${name} bundle`),
      });
    }
  }

  if (aiData && Array.isArray(aiData.filtrage)) {
    for (const item of aiData.filtrage) {
      const name = String(item?.product_name || activeKeywords[0]).trim();
      filtrageRows.push({
        product_name: name,
        alibaba_link: buildAlibabaSearchUrl(name),
        product_cost_estimation: Number(item?.product_cost_estimation) || 42,
        four_angles_validation: String(item?.four_angles_validation || "").trim(),
        niche_validation: String(item?.niche_validation || "").trim(),
        elmahdi_validation: "Pending",
        benefit_of_product: String(item?.benefit_of_product || "").trim(),
        market_analysis: String(item?.market_analysis || "").trim(),
        occasion: String(item?.occasion || "").trim(),
        time_before_occasion: String(item?.time_before_occasion || "").trim(),
        marketplace_rating: String(item?.marketplace_rating || "").trim(),
        logistics_notes: String(item?.logistics_notes || "").trim(),
        buying_power: String(item?.buying_power || "").trim(),
        competition_saturation: String(item?.competition_saturation || "").trim(),
        competitors_links: competitorRows[0]?.website_url || "",
        product_audience_volume: String(item?.product_audience_volume || "").trim(),
        final_result: String(item?.final_result || "").trim(),
        test_case_notes: "Issu du scan multi-moteurs",
      });
    }
  }

  return {
    country,
    timeframe,
    autonomousMode,
    discoveredTrends: finalDiscoveredTrends,
    keywordsScanned: activeKeywords,
    serpapiUsed,
    serpapiKeysCount: serpKeys.length,
    geminiUsed,
    engineStatus: {
      serpapi: serpapiStatus,
      gemini: geminiStatus,
    },
    groundingSources,
    deepLinks,
    notices,
    generated: {
      trends: trendsRows,
      cities: cityRows,
      semrush: semrushRows,
      tiktokAds,
      facebookAds,
      competitors: competitorRows,
      sourcing: sourcingRows,
      filtrage: filtrageRows,
    },
  };
}
