import { PublicRequestError, publicBody } from "@/lib/public-request";
import { NextRequest, NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { runProductHunterScan } from "@/lib/hunter-scraper";
import {
  normalizeCountryCode,
  type HunterNicheMode,
  type HunterTimeframe,
} from "@/lib/hunter-types";
import {
  getSupabaseResearchClient,
  isResearchSupabaseConfigured,
} from "@/lib/supabase-research";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE_HEADERS = {
  "Cache-Control":
    "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
};

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  const canEdit =
    auth.isSuperAdmin ||
    auth.role === "manager" ||
    Boolean(auth.permissions.products.edit || auth.permissions.categories.edit);

  if (!canEdit) {
    return NextResponse.json(
      { error: "Mode lecture seule : scan avec écriture non autorisé." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = await publicBody(req, 16 * 1024, (body) => body.json());
    const country = normalizeCountryCode(body?.country || "MA");
    const timeframe: HunterTimeframe =
      body?.timeframe === "24h" || body?.timeframe === "1m"
        ? body.timeframe
        : "7j";
    const nicheMode: HunterNicheMode =
      body?.nicheMode === "teflook" || body?.nicheMode === "winning_ecom"
        ? body.nicheMode
        : "mixed";

    const rawKeywords: string[] = Array.isArray(body?.keywords)
      ? body.keywords.map((k: unknown) => String(k || "").trim()).filter(Boolean)
      : typeof body?.keywords === "string"
      ? body.keywords
          .split(/[\n,;]+/)
          .map((k: string) => k.trim())
          .filter(Boolean)
      : [];

    const scanResult = await runProductHunterScan({
      country,
      timeframe,
      keywords: rawKeywords.slice(0, 5),
      nicheMode,
    });

    let savedCounts = {
      keywords: 0,
      ads: 0,
      competitors: 0,
      sourcing: 0,
      filtrage: 0,
    };
    let needsMigration = false;

    const autoSave = body?.autoSave !== false;
    if (autoSave && isResearchSupabaseConfigured()) {
      try {
        const db = getSupabaseResearchClient();

        const sanitizeKeywordInsert = (r: Record<string, any>) => ({
          timeframe: r.timeframe === "24h" || r.timeframe === "1m" ? r.timeframe : "7j",
          country: String(r.country || country || "MA").trim(),
          city: String(r.city ?? "").trim(),
          keyword_official: String(r.keyword_official ?? "").trim(),
          keyword_city: String(r.keyword_city ?? "").trim(),
          keyword_after_research: String(r.keyword_after_research ?? "").trim(),
          search_volume: Math.max(0, Math.round(Number(r.search_volume) || 0)),
          global_volume: Math.max(0, Math.round(Number(r.global_volume) || 0)),
          keyword_difficulty: Math.min(
            100,
            Math.max(0, Math.round(Number(r.keyword_difficulty) || 0))
          ),
          keyword_variations: Array.isArray(r.keyword_variations) ? r.keyword_variations : [],
          questions: Array.isArray(r.questions) ? r.questions : [],
          keyword_strategy: String(r.keyword_strategy ?? "").trim(),
          noted_product: String(r.noted_product ?? "").trim(),
          filter_status: String(r.filter_status || "Pending").trim() || "Pending",
        });

        const sanitizeAdInsert = (r: Record<string, any>) => ({
          platform: r.platform || "TikTok Ads",
          timeframe: r.timeframe === "24h" ? "24h" : "7j",
          keyword: String(r.keyword ?? "").trim(),
          region: String(r.region || country || "MA").trim(),
          objective: String(r.objective ?? "").trim(),
          days_running: Math.max(0, Math.round(Number(r.days_running) || 0)),
          ad_format: String(r.ad_format ?? "").trim(),
          likes: Math.max(0, Math.round(Number(r.likes) || 0)),
          shares: Math.max(0, Math.round(Number(r.shares) || 0)),
          impressions: String(r.impressions ?? "").trim(),
          six_sec_view_rate: String(r.six_sec_view_rate ?? "").trim(),
          ctr: String(r.ctr ?? "").trim(),
          cpc_cost: String(r.cpc_cost ?? "").trim(),
          rank_percent: String(r.rank_percent ?? "").trim(),
          ad_text: String(r.ad_text ?? "").trim(),
          brand_name: String(r.brand_name ?? "").trim(),
          store_name: String(r.store_name ?? "").trim(),
          fb_page: String(r.fb_page ?? "").trim(),
          product_niche: String(r.product_niche ?? "").trim(),
          product_name: String(r.product_name ?? "").trim(),
          product_image_url: String(r.product_image_url ?? "").trim(),
          product_page_link: String(r.product_page_link ?? "").trim(),
          ad_link: String(r.ad_link ?? "").trim(),
          duplication_count: Math.max(0, Math.round(Number(r.duplication_count) || 1)),
        });

        const insertWithOptionalNiche = async (
          tableName: string,
          rows: Array<Record<string, any>>
        ) => {
          if (rows.length === 0) return { data: [], error: null };
          const first = await db.from(tableName).insert(rows).select("id");
          if (
            first.error &&
            (first.error.code === "42703" ||
              first.error.code === "PGRST204" ||
              (first.error.message || "").toLowerCase().includes("niche_category"))
          ) {
            const stripped = rows.map(({ niche_category: _ignored, ...rest }) => rest);
            return await db.from(tableName).insert(stripped).select("id");
          }
          return first;
        };

        const allKeywords = [
          ...scanResult.generated.trends,
          ...scanResult.generated.cities,
          ...scanResult.generated.semrush,
        ].map(sanitizeKeywordInsert);

        const allAds = [
          ...scanResult.generated.tiktokAds,
          ...scanResult.generated.facebookAds,
        ].map(sanitizeAdInsert);

        const settled = await Promise.allSettled([
          allKeywords.length > 0
            ? db.from("hunter_keywords").insert(allKeywords).select("id")
            : Promise.resolve({ data: [], error: null }),
          allAds.length > 0
            ? db.from("hunter_ads").insert(allAds).select("id")
            : Promise.resolve({ data: [], error: null }),
          insertWithOptionalNiche(
            "hunter_competitors",
            scanResult.generated.competitors
          ),
          insertWithOptionalNiche(
            "hunter_final_sourcing",
            scanResult.generated.sourcing
          ),
          insertWithOptionalNiche(
            "hunter_filtrage_system",
            scanResult.generated.filtrage
          ),
        ]);

        const pickRes = (
          s: PromiseSettledResult<{ data: any[] | null; error: any }>
        ) =>
          s.status === "fulfilled"
            ? s.value
            : { data: [], error: { message: String(s.reason) } };

        const [kwIns, adsIns, compIns, srcIns, filtIns] = settled.map(pickRes);
        const errs = [
          kwIns.error,
          adsIns.error,
          compIns.error,
          srcIns.error,
          filtIns.error,
        ].filter(Boolean);

        if (
          errs.some(
            (e) =>
              e?.code === "42P01" ||
              e?.code === "PGRST205" ||
              (e?.message || "").toLowerCase().includes("does not exist")
          )
        ) {
          needsMigration = true;
          scanResult.notices.push(
            "Tables Product Hunter manquantes sur Supabase Project 2 : exécutez supabase/product_hunter_setup.sql."
          );
        } else {
          if (errs.length > 0) {
            scanResult.notices.push(
              `Sauvegarde partielle Project 2 : ${errs[0]?.message || "erreur insert"}`
            );
          }
          savedCounts = {
            keywords: Array.isArray(kwIns.data) ? kwIns.data.length : 0,
            ads: Array.isArray(adsIns.data) ? adsIns.data.length : 0,
            competitors: Array.isArray(compIns.data) ? compIns.data.length : 0,
            sourcing: Array.isArray(srcIns.data) ? srcIns.data.length : 0,
            filtrage: Array.isArray(filtIns.data) ? filtIns.data.length : 0,
          };
        }
      } catch (dbErr) {
        scanResult.notices.push(
          `Sauvegarde Project 2 ignorée (${
            dbErr instanceof Error ? dbErr.message : "erreur DB"
          }).`
        );
      }
    } else if (autoSave && !isResearchSupabaseConfigured()) {
      scanResult.notices.push(
        "Supabase Project 2 non configuré : résultats non persistés en base."
      );
    }

    return NextResponse.json(
      {
        ok: true,
        success: true,
        needsMigration,
        savedCounts,
        ...scanResult,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof PublicRequestError) {
      return NextResponse.json({ success: false, error: err.fr },
        { status: err.status, headers: NO_STORE_HEADERS });
    }
    console.error("POST /api/hunter/scrape error:", err);
    return NextResponse.json(
      {
        ok: false,
        success: false,
        error:
          err instanceof Error
            ? err.message
            : "Erreur lors du scraping Product Hunter.",
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
