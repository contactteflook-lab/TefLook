import { NextRequest, NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { researchDb as marketLabDb, tables as marketLabTables } from "@/lib/market-lab/server";
import { isHttpUrl } from "@/app/tl-k9x4m-control-7v2p/market-lab/records";
import type { Row as MarketLabRow } from "@/lib/market-lab/contracts";
import { z } from "zod";
import {
  buildAlibabaSearchUrl,
  buildFbAdLibraryUrl,
  normalizeCountryCode,
  normalizeHunterNicheCategory,
  splitListInput,
  type HunterAdPlatform,
  type HunterElMahdiValidation,
  type HunterTableKey,
  type HunterTimeframe,
} from "@/lib/hunter-types";
import {
  getSupabaseResearchClient,
  isResearchSupabaseConfigured,
} from "@/lib/supabase-research";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control":
    "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

const TABLE_MAP: Record<HunterTableKey, string> = {
  keywords: "hunter_keywords",
  ads: "hunter_ads",
  competitors: "hunter_competitors",
  sourcing: "hunter_final_sourcing",
  filtrage: "hunter_filtrage_system",
};

function isMissingProject2Table(
  err: { code?: string; message?: string } | null
): boolean {
  if (!err) return false;
  const code = (err.code || "").toUpperCase();
  const msg = (err.message || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table")
  );
}

function canEditHunter(auth: {
  isSuperAdmin: boolean;
  role: string;
  permissions: { products: { edit: boolean }; categories: { edit: boolean } };
}): boolean {
  if (auth.isSuperAdmin || auth.role === "manager") return true;
  return Boolean(auth.permissions.products.edit || auth.permissions.categories.edit);
}

function asStr(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v.trim() : v === null || v === undefined ? fallback : String(v).trim();
}

function asInt(v: unknown, fallback = 0): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : fallback;
}

function asNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : fallback;
}

function asStrArray(v: unknown): string[] {
  if (Array.isArray(v)) {
    return v.map((item) => String(item || "").trim()).filter(Boolean);
  }
  if (typeof v === "string") {
    return splitListInput(v);
  }
  return [];
}

function sanitizeRowForTable(
  table: HunterTableKey,
  raw: Record<string, any>,
  isPatch = false
): Record<string, any> {
  const out: Record<string, any> = {};
  const has = (k: string) => !isPatch || Object.prototype.hasOwnProperty.call(raw, k);

  if (table === "keywords") {
    if (has("timeframe")) {
      const tf = asStr(raw.timeframe, "7j");
      out.timeframe = (tf === "24h" || tf === "1m" ? tf : "7j") as HunterTimeframe;
    }
    if (has("country")) out.country = normalizeCountryCode(asStr(raw.country, "MA"));
    if (has("city")) out.city = asStr(raw.city);
    if (has("keyword_official")) out.keyword_official = asStr(raw.keyword_official);
    if (has("keyword_city")) out.keyword_city = asStr(raw.keyword_city);
    if (has("keyword_after_research")) out.keyword_after_research = asStr(raw.keyword_after_research);
    if (has("search_volume")) out.search_volume = Math.max(0, asInt(raw.search_volume));
    if (has("global_volume")) out.global_volume = Math.max(0, asInt(raw.global_volume));
    if (has("keyword_difficulty")) {
      out.keyword_difficulty = Math.min(100, Math.max(0, asInt(raw.keyword_difficulty)));
    }
    if (has("keyword_variations")) out.keyword_variations = asStrArray(raw.keyword_variations);
    if (has("questions")) out.questions = asStrArray(raw.questions);
    if (has("keyword_strategy")) out.keyword_strategy = asStr(raw.keyword_strategy);
    if (has("noted_product")) out.noted_product = asStr(raw.noted_product);
    if (has("filter_status")) out.filter_status = asStr(raw.filter_status, "Pending") || "Pending";
    return out;
  }

  if (table === "ads") {
    const validPlatforms: HunterAdPlatform[] = [
      "TikTok Ads",
      "TikTok Product",
      "TikTok Keyword",
      "Facebook Library",
      "4 Win Countries",
    ];
    if (has("platform")) {
      const p = asStr(raw.platform, "TikTok Ads") as HunterAdPlatform;
      out.platform = validPlatforms.includes(p) ? p : "TikTok Ads";
    }
    if (has("timeframe")) {
      out.timeframe = asStr(raw.timeframe, "7j") === "24h" ? "24h" : "7j";
    }
    if (has("keyword")) out.keyword = asStr(raw.keyword);
    if (has("region")) out.region = normalizeCountryCode(asStr(raw.region, "MA"));
    if (has("objective")) out.objective = asStr(raw.objective);
    if (has("days_running")) out.days_running = Math.max(0, asInt(raw.days_running));
    if (has("ad_format")) out.ad_format = asStr(raw.ad_format);
    if (has("likes")) out.likes = Math.max(0, asInt(raw.likes));
    if (has("shares")) out.shares = Math.max(0, asInt(raw.shares));
    if (has("impressions")) out.impressions = asStr(raw.impressions);
    if (has("six_sec_view_rate")) out.six_sec_view_rate = asStr(raw.six_sec_view_rate);
    if (has("ctr")) out.ctr = asStr(raw.ctr);
    if (has("cpc_cost")) out.cpc_cost = asStr(raw.cpc_cost);
    if (has("rank_percent")) out.rank_percent = asStr(raw.rank_percent);
    if (has("ad_text")) out.ad_text = asStr(raw.ad_text);
    if (has("brand_name")) out.brand_name = asStr(raw.brand_name);
    if (has("store_name")) out.store_name = asStr(raw.store_name);
    if (has("fb_page")) out.fb_page = asStr(raw.fb_page);
    if (has("product_niche")) out.product_niche = asStr(raw.product_niche);
    if (has("product_name")) out.product_name = asStr(raw.product_name);
    if (has("product_image_url")) out.product_image_url = asStr(raw.product_image_url);
    if (has("product_page_link")) out.product_page_link = asStr(raw.product_page_link);
    if (has("ad_link")) out.ad_link = asStr(raw.ad_link);
    if (has("duplication_count")) {
      out.duplication_count = Math.max(0, asInt(raw.duplication_count, 1));
    }
    return out;
  }

  if (table === "competitors") {
    if (has("competitor_name")) out.competitor_name = asStr(raw.competitor_name);
    if (has("website_url")) out.website_url = asStr(raw.website_url);
    if (has("product_categories")) out.product_categories = asStr(raw.product_categories);
    if (has("product_name")) out.product_name = asStr(raw.product_name);
    if (has("pricing")) out.pricing = asStr(raw.pricing);
    if (has("customer_reviews")) out.customer_reviews = asStr(raw.customer_reviews);
    if (has("ratings")) out.ratings = Math.min(5, Math.max(0, asNum(raw.ratings)));
    if (has("social_media_presence")) out.social_media_presence = asStr(raw.social_media_presence);
    if (has("shipping_policies")) out.shipping_policies = asStr(raw.shipping_policies);
    if (has("promotional_strategies")) out.promotional_strategies = asStr(raw.promotional_strategies);
    if (has("hashtags")) out.hashtags = asStr(raw.hashtags);
    if (has("primary_keywords")) out.primary_keywords = asStr(raw.primary_keywords);
    if (has("official_keywords")) out.official_keywords = asStr(raw.official_keywords);
    if (has("creative_approach")) out.creative_approach = asStr(raw.creative_approach);
    if (has("sales_countries")) out.sales_countries = asStr(raw.sales_countries);
    if (has("campaign_goal")) out.campaign_goal = asStr(raw.campaign_goal);
    if (has("product_picture_url")) out.product_picture_url = asStr(raw.product_picture_url);
    if (has("similar_product_a")) out.similar_product_a = asStr(raw.similar_product_a);
    if (has("similar_product_b")) out.similar_product_b = asStr(raw.similar_product_b);
    if (has("similar_product_c")) out.similar_product_c = asStr(raw.similar_product_c);
    if (has("similar_product_d")) out.similar_product_d = asStr(raw.similar_product_d);
    if (has("reviews_for_usp")) out.reviews_for_usp = asStr(raw.reviews_for_usp);
    if (has("niche_category")) {
      out.niche_category = normalizeHunterNicheCategory(
        raw.niche_category,
        `${asStr(raw.product_categories)} ${asStr(raw.product_name)}`
      );
    }
    return out;
  }

  if (table === "sourcing") {
    if (has("noted_product")) out.noted_product = asStr(raw.noted_product);
    if (has("source_of_product")) out.source_of_product = asStr(raw.source_of_product);
    if (has("old_product_name")) out.old_product_name = asStr(raw.old_product_name);
    if (has("old_product_picture_url")) out.old_product_picture_url = asStr(raw.old_product_picture_url);
    if (has("similar_product_a")) out.similar_product_a = asStr(raw.similar_product_a);
    if (has("similar_product_b")) out.similar_product_b = asStr(raw.similar_product_b);
    if (has("similar_product_c")) out.similar_product_c = asStr(raw.similar_product_c);
    if (has("similar_product_d")) out.similar_product_d = asStr(raw.similar_product_d);
    if (has("cost_a")) out.cost_a = Math.max(0, asNum(raw.cost_a));
    if (has("cost_b")) out.cost_b = Math.max(0, asNum(raw.cost_b));
    if (has("cost_c")) out.cost_c = Math.max(0, asNum(raw.cost_c));
    if (has("cost_d")) out.cost_d = Math.max(0, asNum(raw.cost_d));
    if (has("price_selling_a")) out.price_selling_a = Math.max(0, asNum(raw.price_selling_a));
    if (has("price_selling_b")) out.price_selling_b = Math.max(0, asNum(raw.price_selling_b));
    if (has("price_selling_c")) out.price_selling_c = Math.max(0, asNum(raw.price_selling_c));
    if (has("price_selling_d")) out.price_selling_d = Math.max(0, asNum(raw.price_selling_d));
    if (has("supplier_a")) out.supplier_a = asStr(raw.supplier_a);
    if (has("supplier_b")) out.supplier_b = asStr(raw.supplier_b);
    if (has("supplier_c")) out.supplier_c = asStr(raw.supplier_c);
    if (has("supplier_d")) out.supplier_d = asStr(raw.supplier_d);
    if (has("niche_category")) {
      out.niche_category = normalizeHunterNicheCategory(
        raw.niche_category,
        `${asStr(raw.noted_product)} ${asStr(raw.source_of_product)}`
      );
    }
    return out;
  }

  // filtrage
  if (has("product_name")) out.product_name = asStr(raw.product_name);
  if (has("product_image_url")) out.product_image_url = asStr(raw.product_image_url);
  if (has("alibaba_link")) out.alibaba_link = asStr(raw.alibaba_link);
  if (has("product_cost_estimation")) {
    out.product_cost_estimation = Math.max(0, asNum(raw.product_cost_estimation));
  }
  if (has("four_angles_validation")) out.four_angles_validation = asStr(raw.four_angles_validation);
  if (has("niche_validation")) out.niche_validation = asStr(raw.niche_validation);
  if (has("elmahdi_validation")) {
    const val = asStr(raw.elmahdi_validation, "Pending") as HunterElMahdiValidation;
    out.elmahdi_validation =
      val === "Approved" || val === "Rejected" ? val : "Pending";
  }
  if (has("benefit_of_product")) out.benefit_of_product = asStr(raw.benefit_of_product);
  if (has("market_analysis")) out.market_analysis = asStr(raw.market_analysis);
  if (has("occasion")) out.occasion = asStr(raw.occasion);
  if (has("time_before_occasion")) out.time_before_occasion = asStr(raw.time_before_occasion);
  if (has("marketplace_rating")) out.marketplace_rating = asStr(raw.marketplace_rating);
  if (has("logistics_notes")) out.logistics_notes = asStr(raw.logistics_notes);
  if (has("buying_power")) out.buying_power = asStr(raw.buying_power);
  if (has("competition_saturation")) out.competition_saturation = asStr(raw.competition_saturation);
  if (has("competitors_links")) out.competitors_links = asStr(raw.competitors_links);
  if (has("product_audience_volume")) out.product_audience_volume = asStr(raw.product_audience_volume);
  if (has("final_result")) out.final_result = asStr(raw.final_result);
  if (has("test_case_notes")) out.test_case_notes = asStr(raw.test_case_notes);
  if (has("niche_category")) {
    out.niche_category = normalizeHunterNicheCategory(
      raw.niche_category,
      `${asStr(raw.product_name)} ${asStr(raw.niche_validation)}`
    );
  }
  return out;
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  if (!isResearchSupabaseConfigured()) {
    return NextResponse.json(
      {
        error:
          "Variables Project 2 manquantes (NEXT_PUBLIC_RESEARCH_SUPABASE_URL / RESEARCH_SUPABASE_SERVICE_ROLE_KEY).",
        needsConfig: true,
        datasets: {
          keywords: [],
          ads: [],
          competitors: [],
          sourcing: [],
          filtrage: [],
        },
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const db = getSupabaseResearchClient();
    const [kwRes, adsRes, compRes, srcRes, filtRes] = await Promise.all([
      db.from("hunter_keywords").select("*").order("created_at", { ascending: false }).limit(500),
      db.from("hunter_ads").select("*").order("created_at", { ascending: false }).limit(500),
      db.from("hunter_competitors").select("*").order("created_at", { ascending: false }).limit(300),
      db.from("hunter_final_sourcing").select("*").order("created_at", { ascending: false }).limit(300),
      db.from("hunter_filtrage_system").select("*").order("created_at", { ascending: false }).limit(300),
    ]);

    const firstMissing = [
      kwRes.error,
      adsRes.error,
      compRes.error,
      srcRes.error,
      filtRes.error,
    ].find((e) => isMissingProject2Table(e));

    if (firstMissing) {
      return NextResponse.json(
        {
          needsMigration: true,
          error: firstMissing.message,
          datasets: {
            keywords: [],
            ads: [],
            competitors: [],
            sourcing: [],
            filtrage: [],
          },
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    const firstError = [
      kwRes.error,
      adsRes.error,
      compRes.error,
      srcRes.error,
      filtRes.error,
    ].find(Boolean);

    if (firstError) {
      return NextResponse.json(
        { error: firstError.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        needsMigration: false,
        datasets: {
          keywords: kwRes.data || [],
          ads: adsRes.data || [],
          competitors: compRes.data || [],
          sourcing: srcRes.data || [],
          filtrage: filtRes.data || [],
        },
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("GET /api/hunter error:", err);
    return NextResponse.json(
      { error: "Erreur lors du chargement de Product Hunter (Project 2)." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  if (!canEditHunter(auth)) {
    return NextResponse.json(
      { error: "Mode lecture seule : modification non autorisée." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    if (body?.action === "import_market_lab") {
      const parsed = z.string().uuid().safeParse(body.id);
      if (!parsed.success) return NextResponse.json({ error: "Identifiant de relevé invalide." }, { status: 400 });
      const research = marketLabDb();
      const { data, error } = await research.from(marketLabTables.records).select("id,record,analysis,updated_at")
        .eq("id", parsed.data).maybeSingle<MarketLabRow>();
      if (error) throw error;
      if (!data) return NextResponse.json({ error: "Relevé introuvable." }, { status: 404 });
      const { record, analysis } = data;
      const { signals } = record;
      const plain = (value: unknown) => asStr(value).replace(/[<>]/g, "");
      const fields = Object.entries(signals).map(([key, value]) => `${key}: ${plain(value)}`);
      const saved = await research.from("hunter_filtrage_system").upsert({
        id: data.id,
        product_name: plain(signals.subject ?? signals.url ?? record.source),
        market_analysis: [plain(record.source), plain(analysis?.fr.summary), plain(analysis?.fr.persona), ...fields]
          .filter(Boolean).join("\n").slice(0, 8000),
        test_case_notes: [plain(analysis?.fr.experiment), plain(analysis?.fr.missingEvidence)].filter(Boolean).join("\n"),
        competitors_links: record.rawRef && isHttpUrl(record.rawRef) ? record.rawRef : "",
        ...(typeof signals.price === "number" && signals.price < 100_000_000 ? { product_cost_estimation: signals.price } : {}),
      }, { onConflict: "id", ignoreDuplicates: true }).select("id").maybeSingle();
      if (saved.error) throw saved.error;
      return NextResponse.json({ success: true, duplicate: !saved.data });
    }
    const db = getSupabaseResearchClient();

    // 1. Promote an approved Stage 8 row to Project 2 Business & Market Research
    if (body?.action === "promote_to_research") {
      const filtrageId = asStr(body.filtrageId);
      let sourceRow: Record<string, any> | null =
        body.row && typeof body.row === "object" ? body.row : null;

      if (filtrageId) {
        const { data } = await db
          .from("hunter_filtrage_system")
          .select("*")
          .eq("id", filtrageId)
          .maybeSingle();
        if (data) sourceRow = data;
      }

      if (!sourceRow || !asStr(sourceRow.product_name)) {
        return NextResponse.json(
          { error: "Ligne Filtrage Système introuvable ou sans nom de produit." },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      if (sourceRow.elmahdi_validation !== "Approved") {
        return NextResponse.json(
          {
            error:
              "La validation ElMahdi doit être réglée sur « Approved » avant de promouvoir vers Business & Market Research.",
          },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const productName = asStr(sourceRow.product_name);
      const estimatedCogs = Math.max(
        0,
        asNum(sourceRow.product_cost_estimation)
      );
      const targetPrice = Math.max(
        estimatedCogs > 0 ? Math.round(estimatedCogs * 4) : 199,
        149
      );

      const richNotes = [
        `<h2>Synthèse Product Hunter — Validé par ElMahdi</h2>`,
        `<p><strong>Bénéfice clé :</strong> ${asStr(sourceRow.benefit_of_product, "À compléter")}</p>`,
        `<p><strong>Analyse Marché :</strong> ${asStr(sourceRow.market_analysis, "À compléter")}</p>`,
        `<ul>`,
        `<li><strong>Validation 4 Angles :</strong> ${asStr(sourceRow.four_angles_validation, "—")}</li>`,
        `<li><strong>Validation Niche :</strong> ${asStr(sourceRow.niche_validation, "—")}</li>`,
        `<li><strong>Occasion / Timing :</strong> ${asStr(sourceRow.occasion, "—")} (${asStr(sourceRow.time_before_occasion, "—")})</li>`,
        `<li><strong>Note Marketplaces :</strong> ${asStr(sourceRow.marketplace_rating, "—")}</li>`,
        `<li><strong>Logistique & Saturation :</strong> ${asStr(sourceRow.logistics_notes, "—")} / ${asStr(sourceRow.competition_saturation, "—")}</li>`,
        `<li><strong>Audience & Test Case :</strong> ${asStr(sourceRow.product_audience_volume, "—")} — ${asStr(sourceRow.test_case_notes, "—")}</li>`,
        `</ul>`,
      ].join("\n");

      const alibabaUrl = asStr(sourceRow.alibaba_link) || buildAlibabaSearchUrl(productName);
      const compLinksRaw = asStr(sourceRow.competitors_links);
      const competitorLinks = compLinksRaw
        ? splitListInput(compLinksRaw).map((url) => ({ label: url, url }))
        : [];

      const researchPayload = {
        product_name: productName,
        pillar_category: asStr(sourceRow.niche_validation) || "Product Hunter Win",
        target_market: "MA",
        age_group: "Tous âges / Famille",
        status: "Validé",
        opportunity_score: 9,
        thumbnail_url: asStr(sourceRow.product_image_url),
        image_urls: asStr(sourceRow.product_image_url)
          ? [asStr(sourceRow.product_image_url)]
          : [],
        rich_notes_html: richNotes,
        supplier_links: [{ label: "Sourcing Alibaba / Fournisseur", url: alibabaUrl }],
        estimated_cogs_mad: estimatedCogs,
        target_selling_price_mad: targetPrice,
        competitor_links: competitorLinks,
        ad_library_links: [
          {
            label: `FB Ad Library (${productName})`,
            url: buildFbAdLibraryUrl(productName, "MA"),
            platform: "Facebook",
          },
        ],
        winning_hooks: asStr(sourceRow.four_angles_validation),
        customer_pain_points: asStr(sourceRow.benefit_of_product),
        google_trends_data: {
          promoted_from_hunter: true,
          marketplace_rating: asStr(sourceRow.marketplace_rating),
          audience_volume: asStr(sourceRow.product_audience_volume),
          final_result: asStr(sourceRow.final_result),
        },
      };

      const { data: insertedResearch, error: researchErr } = await db
        .from("product_research_entries")
        .insert([researchPayload])
        .select("*")
        .single();

      if (researchErr) {
        return NextResponse.json(
          {
            error: researchErr.message,
            needsMigration: isMissingProject2Table(researchErr),
          },
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }

      return NextResponse.json(
        {
          success: true,
          researchEntry: insertedResearch,
        },
        { status: 201, headers: NO_STORE_HEADERS }
      );
    }

    // 2. Standard single or batch insert into a Hunter table
    const tableKey = body?.table as HunterTableKey;
    const tableName = TABLE_MAP[tableKey];
    if (!tableName) {
      return NextResponse.json(
        { error: "Table Product Hunter invalide." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (Array.isArray(body?.rows)) {
      const payloads = body.rows
        .filter((r: unknown) => Boolean(r && typeof r === "object"))
        .map((r: Record<string, any>) => sanitizeRowForTable(tableKey, r, false));

      if (payloads.length === 0) {
        return NextResponse.json(
          { error: "Aucune ligne valide à insérer." },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      let { data, error } = await db.from(tableName).insert(payloads).select("*");
      if (
        error &&
        (error.code === "42703" ||
          error.code === "PGRST204" ||
          (error.message || "").toLowerCase().includes("niche_category"))
      ) {
        const stripped = payloads.map(
          ({ niche_category: _ignored, ...rest }: Record<string, any>) => rest
        );
        ({ data, error } = await db.from(tableName).insert(stripped).select("*"));
      }
      if (error) {
        return NextResponse.json(
          { error: error.message, needsMigration: isMissingProject2Table(error) },
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }

      return NextResponse.json(
        { success: true, rows: data || [], insertedCount: (data || []).length },
        { status: 201, headers: NO_STORE_HEADERS }
      );
    }

    const rowInput =
      body?.row && typeof body.row === "object" ? body.row : body || {};
    const payload = sanitizeRowForTable(tableKey, rowInput, false);

    let { data, error } = await db
      .from(tableName)
      .insert([payload])
      .select("*")
      .single();

    if (
      error &&
      (error.code === "42703" ||
        error.code === "PGRST204" ||
        (error.message || "").toLowerCase().includes("niche_category"))
    ) {
      const { niche_category: _ignored, ...rest } = payload;
      ({ data, error } = await db.from(tableName).insert([rest]).select("*").single());
    }

    if (error) {
      return NextResponse.json(
        { error: error.message, needsMigration: isMissingProject2Table(error) },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { success: true, row: data },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/hunter error:", err);
    return NextResponse.json(
      { error: "Erreur lors de l'enregistrement Product Hunter." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  if (!canEditHunter(auth)) {
    return NextResponse.json(
      { error: "Mode lecture seule : modification non autorisée." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = await req.json().catch(() => null);
    const tableKey = body?.table as HunterTableKey;
    const tableName = TABLE_MAP[tableKey];
    const id = asStr(body?.id);

    if (!tableName || !id) {
      return NextResponse.json(
        { error: "Paramètres table et id requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const patchFields =
      body?.fields && typeof body.fields === "object" ? body.fields : body;
    const sanitized = sanitizeRowForTable(tableKey, patchFields, true);

    if (Object.keys(sanitized).length === 0) {
      return NextResponse.json(
        { error: "Aucun champ valide à mettre à jour." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const db = getSupabaseResearchClient();
    let { data, error } = await db
      .from(tableName)
      .update(sanitized)
      .eq("id", id)
      .select("*")
      .single();

    if (
      error &&
      (error.code === "42703" ||
        error.code === "PGRST204" ||
        (error.message || "").toLowerCase().includes("niche_category"))
    ) {
      const { niche_category: _ignored, ...rest } = sanitized;
      if (Object.keys(rest).length > 0) {
        ({ data, error } = await db
          .from(tableName)
          .update(rest)
          .eq("id", id)
          .select("*")
          .single());
      } else {
        ({ data, error } = await db
          .from(tableName)
          .select("*")
          .eq("id", id)
          .single());
      }
    }

    if (error) {
      return NextResponse.json(
        { error: error.message, needsMigration: isMissingProject2Table(error) },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { success: true, row: data },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("PATCH /api/hunter error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour Product Hunter." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  if (!canEditHunter(auth)) {
    return NextResponse.json(
      { error: "Mode lecture seule : suppression non autorisée." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const sp = new URL(req.url).searchParams;
    const tableKey = sp.get("table") as HunterTableKey;
    const id = asStr(sp.get("id"));
    const tableName = TABLE_MAP[tableKey];

    if (!tableName || !id) {
      return NextResponse.json(
        { error: "Paramètres table et id requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const db = getSupabaseResearchClient();
    const { error } = await db.from(tableName).delete().eq("id", id);

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json({ success: true }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("DELETE /api/hunter error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la suppression Product Hunter." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
