import { stripHtmlToPlainExcerpt } from "@/lib/research-hub-utils";
import { computeSourcingMargin } from "@/lib/hunter-types";
import {
  getSupabaseResearchClient,
  isResearchSupabaseConfigured,
} from "@/lib/supabase-research";

export interface ReadOnlyResearchContextResult {
  configured: boolean;
  readOnly: true;
  errors: string[];
  summary: {
    marketResearchCount: number;
    validatedResearchCount: number;
    hunterKeywordsCount: number;
    hunterAdsCount: number;
    hunterCompetitorsCount: number;
    hunterSourcingCount: number;
    hunterFiltrageCount: number;
    elmahdiApprovedCount: number;
    elmahdiPendingCount: number;
  };
  scannerSettings: {
    auto_scrape_enabled: boolean;
    default_geo: string;
    default_timeframe: string;
    watchlist_keywords: string[];
  } | null;
  marketResearchEntries: Array<Record<string, unknown>>;
  hunterKeywords: Array<Record<string, unknown>>;
  hunterAds: Array<Record<string, unknown>>;
  hunterCompetitors: Array<Record<string, unknown>>;
  hunterSourcing: Array<Record<string, unknown>>;
  hunterFiltrage: Array<Record<string, unknown>>;
}

function tokenizeQuery(queryText: string): string[] {
  return Array.from(
    new Set(
      queryText
        .toLowerCase()
        .replace(/[^a-z0-9àâäéèêëïîôöùûüç\u0600-\u06ff\s]/gi, " ")
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
    )
  ).slice(0, 12);
}

function rankByQueryRelevance<T extends Record<string, any>>(
  rows: T[],
  tokens: string[],
  maxItems: number
): T[] {
  if (rows.length <= maxItems) return rows;
  if (tokens.length === 0) return rows.slice(0, maxItems);

  const scored = rows.map((row, idx) => {
    const haystack = JSON.stringify(row).toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (haystack.includes(tok)) score += 1;
    }
    return { row, score, idx };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.slice(0, maxItems).map((s) => s.row);
}

/**
 * Strictly READ-ONLY (SELECT-only) reader for Supabase Project 2 (`teflook-research-lab`).
 * Contains ZERO insert, update, upsert, delete, or storage mutation calls.
 */
export async function readOnlyResearchContext(
  queryText = ""
): Promise<ReadOnlyResearchContextResult> {
  if (!isResearchSupabaseConfigured()) {
    return {
      configured: false,
      readOnly: true,
      errors: [
        "Supabase Project 2 non configuré (NEXT_PUBLIC_RESEARCH_SUPABASE_URL / RESEARCH_SUPABASE_SERVICE_ROLE_KEY).",
      ],
      summary: {
        marketResearchCount: 0,
        validatedResearchCount: 0,
        hunterKeywordsCount: 0,
        hunterAdsCount: 0,
        hunterCompetitorsCount: 0,
        hunterSourcingCount: 0,
        hunterFiltrageCount: 0,
        elmahdiApprovedCount: 0,
        elmahdiPendingCount: 0,
      },
      scannerSettings: null,
      marketResearchEntries: [],
      hunterKeywords: [],
      hunterAds: [],
      hunterCompetitors: [],
      hunterSourcing: [],
      hunterFiltrage: [],
    };
  }

  const db = getSupabaseResearchClient();
  const tokens = tokenizeQuery(queryText);
  const errors: string[] = [];

  const [
    researchRes,
    scannerRes,
    keywordsRes,
    adsRes,
    competitorsRes,
    sourcingRes,
    filtrageRes,
  ] = await Promise.allSettled([
    db
      .from("product_research_entries")
      .select(
        "id, product_name, pillar_category, target_market, age_group, status, opportunity_score, estimated_cogs_mad, target_selling_price_mad, winning_hooks, customer_pain_points, supplier_links, competitor_links, ad_library_links, rich_notes_html, updated_at"
      )
      .order("opportunity_score", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(40),
    db
      .from("research_scanner_settings")
      .select(
        "id, auto_scrape_enabled, watchlist_keywords, default_geo, default_timeframe, updated_at"
      )
      .limit(3),
    db
      .from("hunter_keywords")
      .select(
        "id, timeframe, country, city, keyword_official, keyword_city, keyword_after_research, search_volume, global_volume, keyword_difficulty, keyword_variations, questions, keyword_strategy, noted_product, filter_status, created_at"
      )
      .order("created_at", { ascending: false })
      .limit(80),
    db
      .from("hunter_ads")
      .select(
        "id, platform, timeframe, keyword, region, objective, days_running, ad_format, likes, shares, impressions, six_sec_view_rate, ctr, cpc_cost, rank_percent, ad_text, brand_name, store_name, fb_page, product_niche, product_name, product_page_link, duplication_count, created_at"
      )
      .order("duplication_count", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(60),
    db
      .from("hunter_competitors")
      .select(
        "id, competitor_name, website_url, product_categories, product_name, pricing, ratings, social_media_presence, shipping_policies, promotional_strategies, hashtags, primary_keywords, official_keywords, creative_approach, sales_countries, campaign_goal, similar_product_a, similar_product_b, similar_product_c, similar_product_d, reviews_for_usp, created_at"
      )
      .order("created_at", { ascending: false })
      .limit(50),
    db
      .from("hunter_final_sourcing")
      .select(
        "id, noted_product, source_of_product, old_product_name, similar_product_a, similar_product_b, similar_product_c, similar_product_d, cost_a, cost_b, cost_c, cost_d, price_selling_a, price_selling_b, price_selling_c, price_selling_d, supplier_a, supplier_b, supplier_c, supplier_d, created_at"
      )
      .order("created_at", { ascending: false })
      .limit(50),
    db
      .from("hunter_filtrage_system")
      .select(
        "id, product_name, alibaba_link, product_cost_estimation, four_angles_validation, niche_validation, elmahdi_validation, benefit_of_product, market_analysis, occasion, time_before_occasion, marketplace_rating, logistics_notes, buying_power, competition_saturation, competitors_links, product_audience_volume, final_result, test_case_notes, created_at"
      )
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  function unpackRows<T extends Record<string, any>>(
    label: string,
    settled: PromiseSettledResult<{ data: T[] | null; error: { message?: string } | null }>
  ): T[] {
    if (settled.status === "rejected") {
      errors.push(`${label}: ${String(settled.reason)}`);
      return [];
    }
    if (settled.value.error) {
      errors.push(`${label}: ${settled.value.error.message || "erreur SELECT"}`);
      return [];
    }
    return settled.value.data || [];
  }

  const rawResearch = unpackRows("product_research_entries", researchRes);
  const rawScanner = unpackRows("research_scanner_settings", scannerRes);
  const rawKeywords = unpackRows("hunter_keywords", keywordsRes);
  const rawAds = unpackRows("hunter_ads", adsRes);
  const rawCompetitors = unpackRows("hunter_competitors", competitorsRes);
  const rawSourcing = unpackRows("hunter_final_sourcing", sourcingRes);
  const rawFiltrage = unpackRows("hunter_filtrage_system", filtrageRes);

  const formattedResearch = rankByQueryRelevance(rawResearch, tokens, 18).map(
    (r) => {
      const cogs = Number(r.estimated_cogs_mad || 0);
      const sell = Number(r.target_selling_price_mad || 0);
      const { profit, marginPct } = computeSourcingMargin(cogs, sell);
      return {
        product_name: r.product_name,
        pillar_category: r.pillar_category,
        target_market: r.target_market,
        age_group: r.age_group,
        status: r.status,
        opportunity_score: r.opportunity_score,
        estimated_cogs_mad: cogs,
        target_selling_price_mad: sell,
        gross_margin_mad: profit,
        gross_margin_pct: marginPct,
        winning_hooks: r.winning_hooks,
        customer_pain_points: r.customer_pain_points,
        suppliers_count: Array.isArray(r.supplier_links) ? r.supplier_links.length : 0,
        competitors_count: Array.isArray(r.competitor_links)
          ? r.competitor_links.length
          : 0,
        notes_excerpt: stripHtmlToPlainExcerpt(
          String(r.rich_notes_html || "")
        ).slice(0, 220),
      };
    }
  );

  const formattedKeywords = rankByQueryRelevance(rawKeywords, tokens, 25).map(
    (k) => ({
      timeframe: k.timeframe,
      country: k.country,
      city: k.city,
      keyword_official: k.keyword_official,
      keyword_city: k.keyword_city,
      keyword_after_research: k.keyword_after_research,
      search_volume: k.search_volume,
      global_volume: k.global_volume,
      keyword_difficulty: k.keyword_difficulty,
      keyword_variations: (k.keyword_variations || []).slice(0, 4),
      questions: (k.questions || []).slice(0, 3),
      keyword_strategy: k.keyword_strategy,
      noted_product: k.noted_product,
      filter_status: k.filter_status,
    })
  );

  const formattedAds = rankByQueryRelevance(rawAds, tokens, 20).map((a) => ({
    platform: a.platform,
    timeframe: a.timeframe,
    keyword: a.keyword,
    region: a.region,
    product_name: a.product_name,
    brand_or_store: a.store_name || a.brand_name || a.fb_page,
    ad_format: a.ad_format,
    days_running: a.days_running,
    likes: a.likes,
    shares: a.shares,
    impressions: a.impressions,
    ctr: a.ctr,
    cpc_cost: a.cpc_cost,
    rank_percent: a.rank_percent,
    duplication_count: a.duplication_count,
    ad_text: String(a.ad_text || "").slice(0, 160),
    product_page_link: a.product_page_link,
  }));

  const formattedCompetitors = rankByQueryRelevance(rawCompetitors, tokens, 15).map(
    (c) => ({
      competitor_name: c.competitor_name,
      website_url: c.website_url,
      product_categories: c.product_categories,
      product_name: c.product_name,
      pricing: c.pricing,
      ratings: c.ratings,
      shipping_policies: c.shipping_policies,
      promotional_strategies: c.promotional_strategies,
      primary_keywords: c.primary_keywords,
      creative_approach: c.creative_approach,
      sales_countries: c.sales_countries,
      similar_products: [
        c.similar_product_a,
        c.similar_product_b,
        c.similar_product_c,
        c.similar_product_d,
      ].filter(Boolean),
      reviews_for_usp: String(c.reviews_for_usp || "").slice(0, 180),
    })
  );

  const formattedSourcing = rankByQueryRelevance(rawSourcing, tokens, 15).map(
    (s) => {
      const mA = computeSourcingMargin(s.cost_a, s.price_selling_a);
      const mB = computeSourcingMargin(s.cost_b, s.price_selling_b);
      const mC = computeSourcingMargin(s.cost_c, s.price_selling_c);
      const mD = computeSourcingMargin(s.cost_d, s.price_selling_d);
      return {
        noted_product: s.noted_product,
        source_of_product: s.source_of_product,
        old_product_name: s.old_product_name,
        options: {
          A: s.similar_product_a
            ? {
                name: s.similar_product_a,
                cost: s.cost_a,
                selling: s.price_selling_a,
                profit: mA.profit,
                marginPct: mA.marginPct,
                supplier: s.supplier_a,
              }
            : null,
          B: s.similar_product_b
            ? {
                name: s.similar_product_b,
                cost: s.cost_b,
                selling: s.price_selling_b,
                profit: mB.profit,
                marginPct: mB.marginPct,
                supplier: s.supplier_b,
              }
            : null,
          C: s.similar_product_c
            ? {
                name: s.similar_product_c,
                cost: s.cost_c,
                selling: s.price_selling_c,
                profit: mC.profit,
                marginPct: mC.marginPct,
                supplier: s.supplier_c,
              }
            : null,
          D: s.similar_product_d
            ? {
                name: s.similar_product_d,
                cost: s.cost_d,
                selling: s.price_selling_d,
                profit: mD.profit,
                marginPct: mD.marginPct,
                supplier: s.supplier_d,
              }
            : null,
        },
      };
    }
  );

  const formattedFiltrage = rankByQueryRelevance(rawFiltrage, tokens, 20).map(
    (f) => ({
      product_name: f.product_name,
      product_cost_estimation: f.product_cost_estimation,
      elmahdi_validation: f.elmahdi_validation,
      four_angles_validation: f.four_angles_validation,
      niche_validation: f.niche_validation,
      benefit_of_product: f.benefit_of_product,
      market_analysis: String(f.market_analysis || "").slice(0, 180),
      occasion: f.occasion,
      time_before_occasion: f.time_before_occasion,
      marketplace_rating: f.marketplace_rating,
      logistics_notes: f.logistics_notes,
      buying_power: f.buying_power,
      competition_saturation: f.competition_saturation,
      product_audience_volume: f.product_audience_volume,
      final_result: f.final_result,
      test_case_notes: f.test_case_notes,
    })
  );

  const scannerRow = rawScanner[0] || null;

  return {
    configured: true,
    readOnly: true,
    errors,
    summary: {
      marketResearchCount: rawResearch.length,
      validatedResearchCount: rawResearch.filter((r) => r.status === "Validé").length,
      hunterKeywordsCount: rawKeywords.length,
      hunterAdsCount: rawAds.length,
      hunterCompetitorsCount: rawCompetitors.length,
      hunterSourcingCount: rawSourcing.length,
      hunterFiltrageCount: rawFiltrage.length,
      elmahdiApprovedCount: rawFiltrage.filter(
        (f) => f.elmahdi_validation === "Approved"
      ).length,
      elmahdiPendingCount: rawFiltrage.filter(
        (f) => f.elmahdi_validation === "Pending"
      ).length,
    },
    scannerSettings: scannerRow
      ? {
          auto_scrape_enabled: Boolean(scannerRow.auto_scrape_enabled),
          default_geo: String(scannerRow.default_geo || "MA"),
          default_timeframe: String(scannerRow.default_timeframe || "today 3-m"),
          watchlist_keywords: Array.isArray(scannerRow.watchlist_keywords)
            ? scannerRow.watchlist_keywords
            : [],
        }
      : null,
    marketResearchEntries: formattedResearch,
    hunterKeywords: formattedKeywords,
    hunterAds: formattedAds,
    hunterCompetitors: formattedCompetitors,
    hunterSourcing: formattedSourcing,
    hunterFiltrage: formattedFiltrage,
  };
}
