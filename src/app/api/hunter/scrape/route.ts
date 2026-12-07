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
    const body = await req.json().catch(() => null);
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

    if (rawKeywords.length === 0) {
      return NextResponse.json(
        { error: "Ajoutez entre 1 et 5 mots-clés pour lancer le scraping." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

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

        const allKeywords = [
          ...scanResult.generated.trends,
          ...scanResult.generated.cities,
          ...scanResult.generated.semrush,
        ];
        const allAds = [
          ...scanResult.generated.tiktokAds,
          ...scanResult.generated.facebookAds,
        ];

        const settled = await Promise.allSettled([
          allKeywords.length > 0
            ? db.from("hunter_keywords").insert(allKeywords).select("id")
            : Promise.resolve({ data: [], error: null }),
          allAds.length > 0
            ? db.from("hunter_ads").insert(allAds).select("id")
            : Promise.resolve({ data: [], error: null }),
          scanResult.generated.competitors.length > 0
            ? db
                .from("hunter_competitors")
                .insert(scanResult.generated.competitors)
                .select("id")
            : Promise.resolve({ data: [], error: null }),
          scanResult.generated.sourcing.length > 0
            ? db
                .from("hunter_final_sourcing")
                .insert(scanResult.generated.sourcing)
                .select("id")
            : Promise.resolve({ data: [], error: null }),
          scanResult.generated.filtrage.length > 0
            ? db
                .from("hunter_filtrage_system")
                .insert(scanResult.generated.filtrage)
                .select("id")
            : Promise.resolve({ data: [], error: null }),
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
        success: true,
        needsMigration,
        savedCounts,
        ...scanResult,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/hunter/scrape error:", err);
    return NextResponse.json(
      {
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
