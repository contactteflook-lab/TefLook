import { PublicRequestError, publicBody } from "@/lib/public-request";
import { NextRequest, NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import {
  runMarketResearchScan,
  type ScraperDateRange,
} from "@/lib/research-scraper";
import type { ResearchTargetMarket } from "@/lib/supabase-research";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
};

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await publicBody(req, 16 * 1024, (body) => body.json());
    const market: ResearchTargetMarket =
      body?.market === "FR" ||
      body?.market === "MA" ||
      body?.market === "MA & FR"
        ? body.market
        : "MA & FR";

    const dateRange: ScraperDateRange =
      body?.dateRange === "7d" ||
      body?.dateRange === "1m" ||
      body?.dateRange === "3m" ||
      body?.dateRange === "12m"
        ? body.dateRange
        : "3m";

    const rawKeywords: string[] = Array.isArray(body?.keywords)
      ? body.keywords.map((k: unknown) => String(k || "").trim()).filter(Boolean)
      : typeof body?.keywords === "string"
      ? body.keywords
          .split(/[\n,;]+/)
          .map((k: string) => k.trim())
          .filter(Boolean)
      : [];

    if (rawKeywords.length === 0) {
      return NextResponse.json(
        { error: "Saisissez entre 1 et 5 mots-clés pour lancer le scan." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const scanResult = await runMarketResearchScan({
      market,
      dateRange,
      keywords: rawKeywords.slice(0, 5),
    });

    return NextResponse.json(
      {
        success: true,
        ...scanResult,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof PublicRequestError) {
      return NextResponse.json({ success: false, error: err.fr },
        { status: err.status, headers: NO_STORE_HEADERS });
    }
    console.error("POST /api/research/scrape error:", err);
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error
            ? err.message
            : "Erreur lors du scan marché SerpApi / Gemini.",
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
