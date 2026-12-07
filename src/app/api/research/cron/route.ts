import { NextRequest, NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { runMarketResearchScan, type ScraperDateRange } from "@/lib/research-scraper";
import {
  getSupabaseResearchClient,
  isResearchSupabaseConfigured,
  type ResearchTargetMarket,
} from "@/lib/supabase-research";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function mapTimeframeToDateRange(tf: string | undefined): ScraperDateRange {
  if (!tf) return "3m";
  if (tf.includes("7-d") || tf === "7d") return "7d";
  if (tf.includes("1-m") || tf === "1m") return "1m";
  if (tf.includes("12-m") || tf === "12m") return "12m";
  return "3m";
}

export async function GET(req: NextRequest) {
  // Authorize either via Vercel CRON_SECRET bearer header or authenticated admin user
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get("authorization") || "";
  const isVercelCronHeader = req.headers.get("x-vercel-cron") === "1";

  const authorizedBySecret =
    Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`) ||
    (!cronSecret && isVercelCronHeader);

  if (!authorizedBySecret) {
    const adminAuth = await requireAdminApiAuth(req);
    if (!adminAuth.authorized) {
      return adminAuth.response;
    }
  }

  if (!isResearchSupabaseConfigured()) {
    return NextResponse.json(
      { skipped: true, reason: "Project 2 non configuré." },
      { status: 200 }
    );
  }

  try {
    const sp = new URL(req.url).searchParams;
    const force = sp.get("force") === "true";

    const db = getSupabaseResearchClient();
    const { data: settings } = await db
      .from("research_scanner_settings")
      .select("*")
      .eq("id", "default")
      .maybeSingle();

    if (!force && !settings?.auto_scrape_enabled) {
      return NextResponse.json({
        skipped: true,
        reason: "Auto-Scan Nuit désactivé dans research_scanner_settings.",
      });
    }

    const keywords: string[] =
      Array.isArray(settings?.watchlist_keywords) &&
      settings.watchlist_keywords.length > 0
        ? settings.watchlist_keywords.slice(0, 5)
        : ["jouet montessori maroc", "jeu éducatif enfant"];

    const geoRaw = String(settings?.default_geo || "MA");
    const market: ResearchTargetMarket =
      geoRaw === "FR" || geoRaw === "MA" || geoRaw === "MA & FR"
        ? geoRaw
        : "MA";
    const dateRange = mapTimeframeToDateRange(settings?.default_timeframe);

    const scan = await runMarketResearchScan({
      market,
      dateRange,
      keywords,
    });

    // Fetch existing product names to deduplicate nightly inserts
    const { data: existingRows } = await db
      .from("product_research_entries")
      .select("product_name");
    const existingNames = new Set(
      (existingRows || []).map((r) =>
        String(r.product_name || "").trim().toLowerCase()
      )
    );

    const toInsert = scan.results
      .filter(
        (item) =>
          item.opportunity_score >= 6 &&
          !existingNames.has(item.product_name.trim().toLowerCase())
      )
      .map((item) => ({
        product_name: item.product_name,
        pillar_category: item.pillar_category,
        target_market: item.target_market,
        age_group: item.age_group,
        status: "Idée",
        opportunity_score: item.opportunity_score,
        thumbnail_url: "",
        image_urls: [],
        rich_notes_html: item.rich_notes_html,
        supplier_links: item.supplier_links,
        estimated_cogs_mad: item.estimated_cogs_mad,
        target_selling_price_mad: item.target_selling_price_mad,
        competitor_links: item.competitor_links,
        ad_library_links: item.ad_library_links,
        winning_hooks: item.winning_hooks,
        customer_pain_points: item.customer_pain_points,
        google_trends_data: item.google_trends_data,
      }));

    let insertedCount = 0;
    if (toInsert.length > 0) {
      const { data: inserted } = await db
        .from("product_research_entries")
        .insert(toInsert)
        .select("id");
      insertedCount = Array.isArray(inserted) ? inserted.length : 0;
    }

    return NextResponse.json({
      success: true,
      scannedKeywords: scan.keywordsScanned,
      discoveredCount: scan.results.length,
      insertedCount,
      serpapiUsed: scan.serpapiUsed,
      geminiUsed: scan.geminiUsed,
      notices: scan.notices,
    });
  } catch (err) {
    console.error("GET /api/research/cron error:", err);
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error
            ? err.message
            : "Erreur lors du cron Auto-Scan Nuit.",
      },
      { status: 500 }
    );
  }
}
