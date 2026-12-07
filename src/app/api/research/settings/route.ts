import { NextRequest, NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import {
  getSupabaseResearchClient,
  isResearchSupabaseConfigured,
  type ResearchScannerSettings,
} from "@/lib/supabase-research";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
};

const DEFAULT_SETTINGS: ResearchScannerSettings = {
  id: "default",
  auto_scrape_enabled: false,
  watchlist_keywords: [
    "jouet montessori maroc",
    "jeu éducatif enfant",
    "tableau routine enfant",
  ],
  default_geo: "MA",
  default_timeframe: "today 3-m",
};

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  if (!isResearchSupabaseConfigured()) {
    return NextResponse.json(
      { settings: DEFAULT_SETTINGS, needsMigration: true },
      { headers: NO_STORE_HEADERS }
    );
  }

  try {
    const db = getSupabaseResearchClient();
    const { data, error } = await db
      .from("research_scanner_settings")
      .select("*")
      .eq("id", "default")
      .maybeSingle();

    if (error) {
      return NextResponse.json(
        {
          settings: DEFAULT_SETTINGS,
          needsMigration: true,
          error: error.message,
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        settings: data || DEFAULT_SETTINGS,
        needsMigration: false,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { settings: DEFAULT_SETTINGS },
      { headers: NO_STORE_HEADERS }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json().catch(() => null);
    const db = getSupabaseResearchClient();

    const { data: existing } = await db
      .from("research_scanner_settings")
      .select("*")
      .eq("id", "default")
      .maybeSingle();

    const nextSettings = {
      id: "default",
      auto_scrape_enabled:
        typeof body?.auto_scrape_enabled === "boolean"
          ? body.auto_scrape_enabled
          : Boolean(existing?.auto_scrape_enabled),
      watchlist_keywords: Array.isArray(body?.watchlist_keywords)
        ? body.watchlist_keywords
            .map((k: unknown) => String(k || "").trim())
            .filter(Boolean)
            .slice(0, 15)
        : existing?.watchlist_keywords || DEFAULT_SETTINGS.watchlist_keywords,
      default_geo:
        typeof body?.default_geo === "string" && body.default_geo.trim()
          ? body.default_geo.trim()
          : existing?.default_geo || "MA",
      default_timeframe:
        typeof body?.default_timeframe === "string" &&
        body.default_timeframe.trim()
          ? body.default_timeframe.trim()
          : existing?.default_timeframe || "today 3-m",
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await db
      .from("research_scanner_settings")
      .upsert(nextSettings, { onConflict: "id" })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { success: true, settings: data },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("PATCH /api/research/settings error:", err);
    return NextResponse.json(
      { error: "Impossible d'enregistrer les réglages du scanner." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
