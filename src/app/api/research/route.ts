import { listPage, listPagination, quotePostgrest } from "@/lib/list-pagination";
import { NextRequest, NextResponse } from "next/server";
import { ADMIN_RESEARCH_PATH } from "@/lib/admin-config";
import { canAccessBrandLab } from "@/lib/admin-brand-lab-access";
import { sanitizeResearchHtml } from "@/lib/research-html";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { extractHtmlImgUrls } from "@/lib/research-hub-utils";
import {
  deleteResearchAssetsFromProject2,
  getSupabaseResearchClient,
  isResearchSupabaseConfigured,
  type ResearchEntryStatus,
  type ResearchTargetMarket,
} from "@/lib/supabase-research";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control":
    "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

const VALID_MARKETS = new Set<ResearchTargetMarket>(["MA", "FR", "MA & FR"]);
const VALID_STATUSES = new Set<ResearchEntryStatus>([
  "Idée",
  "En analyse",
  "Validé",
  "Rejeté",
]);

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

function sanitizeImageArray(rawUrls: unknown, html: string): string[] {
  const arr = Array.isArray(rawUrls)
    ? rawUrls
        .map((u) => (typeof u === "string" ? u.trim() : ""))
        .filter((u) => Boolean(u) && !u.toLowerCase().startsWith("data:image/"))
    : [];
  const fromHtml = extractHtmlImgUrls(html);
  return Array.from(new Set([...arr, ...fromHtml]));
}

function sanitizeLinksArray(
  raw: unknown
): Array<{ label?: string; url: string; [key: string]: unknown }> {
  if (!Array.isArray(raw)) return [];
  const clean: Array<{ label?: string; url: string; [key: string]: unknown }> = [];
  for (const item of raw) {
    if (typeof item === "string" && item.trim()) {
      clean.push({ label: item.trim(), url: item.trim() });
    } else if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      const url = typeof rec.url === "string" ? rec.url.trim() : "";
      if (!url) continue;
      clean.push({
        ...rec,
        label:
          typeof rec.label === "string" && rec.label.trim()
            ? rec.label.trim()
            : url,
        url,
      });
    }
  }
  return clean;
}

function buildInsertPayload(body: Record<string, any>) {
  const productName =
    typeof body.product_name === "string" ? body.product_name.trim() : "";
  const richHtml =
    typeof body.rich_notes_html === "string"
      ? sanitizeResearchHtml(body.rich_notes_html.trim())
      : "";
  const imageUrls = sanitizeImageArray(body.image_urls, richHtml);
  let thumb =
    typeof body.thumbnail_url === "string" ? body.thumbnail_url.trim() : "";
  if (thumb.toLowerCase().startsWith("data:image/")) thumb = "";
  if (!thumb && imageUrls[0]) thumb = imageUrls[0];

  const targetMarket: ResearchTargetMarket = VALID_MARKETS.has(
    body.target_market
  )
    ? body.target_market
    : "MA";
  const status: ResearchEntryStatus = VALID_STATUSES.has(body.status)
    ? body.status
    : "Idée";

  return {
    product_name: productName,
    pillar_category:
      typeof body.pillar_category === "string"
        ? body.pillar_category.trim()
        : "",
    target_market: targetMarket,
    age_group: typeof body.age_group === "string" ? body.age_group.trim() : "",
    status,
    opportunity_score: Math.min(
      10,
      Math.max(1, Math.round(Number(body.opportunity_score) || 5))
    ),
    thumbnail_url: thumb,
    image_urls: imageUrls,
    rich_notes_html: richHtml,
    supplier_links: sanitizeLinksArray(body.supplier_links),
    estimated_cogs_mad: Math.max(0, Number(body.estimated_cogs_mad) || 0),
    target_selling_price_mad: Math.max(
      0,
      Number(body.target_selling_price_mad) || 0
    ),
    competitor_links: sanitizeLinksArray(body.competitor_links),
    ad_library_links: sanitizeLinksArray(body.ad_library_links),
    winning_hooks:
      typeof body.winning_hooks === "string" ? body.winning_hooks.trim() : "",
    customer_pain_points:
      typeof body.customer_pain_points === "string"
        ? body.customer_pain_points.trim()
        : "",
    google_trends_data:
      body.google_trends_data && typeof body.google_trends_data === "object"
        ? body.google_trends_data
        : {},
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!canAccessBrandLab(auth, ADMIN_RESEARCH_PATH, "view")) {
    return NextResponse.json({ error: "Permission insuffisante." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  if (!isResearchSupabaseConfigured()) {
    return NextResponse.json(
      {
        entries: [],
        needsConfig: true,
        error:
          "Variables Project 2 manquantes (NEXT_PUBLIC_RESEARCH_SUPABASE_URL / RESEARCH_SUPABASE_SERVICE_ROLE_KEY).",
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const sp = new URL(req.url).searchParams;
    const id = sp.get("id")?.trim() || "";
    const market = sp.get("market")?.trim() || "";
    const pillar = sp.get("pillar")?.trim() || "";
    const status = sp.get("status")?.trim() || "";
    const q = sp.get("q")?.trim().slice(0, 160) || "";

    const db = getSupabaseResearchClient();

    if (id) {
      const { data, error } = await db
        .from("product_research_entries")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (error) {
        return NextResponse.json(
          {
            error: error.message,
            needsMigration: isMissingProject2Table(error),
            entry: null,
          },
          { status: isMissingProject2Table(error) ? 404 : 500, headers: NO_STORE_HEADERS }
        );
      }

      if (!data) {
        return NextResponse.json(
          { error: "Dossier introuvable.", entry: null },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      return NextResponse.json(
        { entry: data, needsMigration: false },
        { headers: NO_STORE_HEADERS }
      );
    }

    const pagination = listPagination(sp);
    let query = db.from("product_research_entries")
      .select("id, product_name, pillar_category, target_market, age_group, status, opportunity_score, estimated_cogs_mad, target_selling_price_mad, winning_hooks, customer_pain_points, supplier_links, competitor_links, ad_library_links, created_at, updated_at")
      .order("updated_at", { ascending: false }).order("opportunity_score", { ascending: false }).order("id")
      .range(pagination.from, pagination.to);

    if (VALID_MARKETS.has(market as ResearchTargetMarket)) {
      query = query.eq("target_market", market);
    }
    if (pillar && pillar !== "all") {
      query = query.eq("pillar_category", pillar);
    }
    if (VALID_STATUSES.has(status as ResearchEntryStatus)) {
      query = query.eq("status", status);
    }

    if (q) {
      const pattern = quotePostgrest(`%${q.replace(/[\\%_*]/g, "\\$&")}%`);
      query = query.or(["product_name", "pillar_category", "winning_hooks", "customer_pain_points", "rich_notes_html"]
        .map((column) => `${column}.ilike.${pattern}`).join(","));
    }
    const { data, error } = await query;
    if (error) {
      if (isMissingProject2Table(error)) {
        return NextResponse.json(
          { entries: [], needsMigration: true },
          { headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: error.message, entries: [] },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const { rows, headers } = listPage(data ?? [], pagination, NO_STORE_HEADERS);
    const previews = new Map<string, string>();
    const ids = rows.map((row) => row.id);
    if (ids.length) {
      const thumbs = await db.from("product_research_entries").select("id,thumbnail_url").in("id", ids)
        .or("thumbnail_url.like.http*,thumbnail_url.like./*");
      for (const item of thumbs.data ?? []) previews.set(item.id, item.thumbnail_url);
      const missing = ids.filter((id) => !previews.has(id));
      if (missing.length) {
        const images = await db.from("product_research_entries").select("id,preview:image_urls->>0").in("id", missing)
          .or("image_urls->>0.like.http*,image_urls->>0.like./*");
        for (const item of images.data ?? []) if (typeof item.preview === "string") previews.set(item.id, item.preview);
      }
    }
    return NextResponse.json({
      entries: rows.map((row) => ({ ...row, thumbnail_url: previews.get(row.id) ?? "" })),
      needsMigration: false,
    }, { headers });
  } catch (err) {
    console.error("GET /api/research error:", err);
    return NextResponse.json(
      { error: "Erreur lors du chargement Research Lab (Project 2).", entries: [] },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!canAccessBrandLab(auth, ADMIN_RESEARCH_PATH, "edit")) {
    return NextResponse.json({ error: "Permission insuffisante." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const body = await req.json().catch(() => null);
    const db = getSupabaseResearchClient();

    // Batch CSV / JSON import support
    if (Array.isArray(body?.entries)) {
      const payloads = body.entries
        .map((row: Record<string, any>) => buildInsertPayload(row))
        .filter((p: { product_name: string }) => Boolean(p.product_name));

      if (payloads.length === 0) {
        return NextResponse.json(
          { error: "Aucune fiche valide à importer." },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      const { data, error } = await db
        .from("product_research_entries")
        .insert(payloads)
        .select("*");

      if (error) {
        return NextResponse.json(
          {
            error: error.message,
            needsMigration: isMissingProject2Table(error),
          },
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }

      return NextResponse.json(
        {
          success: true,
          insertedCount: Array.isArray(data) ? data.length : payloads.length,
          entries: data || [],
        },
        { status: 201, headers: NO_STORE_HEADERS }
      );
    }

    const payload = buildInsertPayload(body || {});
    if (!payload.product_name) {
      return NextResponse.json(
        { error: "Le nom du produit est obligatoire." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { data, error } = await db
      .from("product_research_entries")
      .insert([payload])
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        {
          error: error.message,
          needsMigration: isMissingProject2Table(error),
        },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { success: true, entry: data },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/research error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la création dans Project 2." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!canAccessBrandLab(auth, ADMIN_RESEARCH_PATH, "edit")) {
    return NextResponse.json({ error: "Permission insuffisante." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const body = await req.json().catch(() => null);
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json(
        { error: "Identifiant requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const db = getSupabaseResearchClient();

    // Fetch existing row to clean up any removed storage images cleanly
    const { data: existingRow } = await db
      .from("product_research_entries")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (typeof body?.product_name === "string" && body.product_name.trim()) {
      updates.product_name = body.product_name.trim();
    }
    if (typeof body?.pillar_category === "string") {
      updates.pillar_category = body.pillar_category.trim();
    }
    if (VALID_MARKETS.has(body?.target_market)) {
      updates.target_market = body.target_market;
    }
    if (typeof body?.age_group === "string") {
      updates.age_group = body.age_group.trim();
    }
    if (VALID_STATUSES.has(body?.status)) {
      updates.status = body.status;
    }
    if (body?.opportunity_score !== undefined) {
      updates.opportunity_score = Math.min(
        10,
        Math.max(1, Math.round(Number(body.opportunity_score) || 5))
      );
    }
    if (body?.estimated_cogs_mad !== undefined) {
      updates.estimated_cogs_mad = Math.max(
        0,
        Number(body.estimated_cogs_mad) || 0
      );
    }
    if (body?.target_selling_price_mad !== undefined) {
      updates.target_selling_price_mad = Math.max(
        0,
        Number(body.target_selling_price_mad) || 0
      );
    }
    if (typeof body?.winning_hooks === "string") {
      updates.winning_hooks = body.winning_hooks.trim();
    }
    if (typeof body?.customer_pain_points === "string") {
      updates.customer_pain_points = body.customer_pain_points.trim();
    }
    if (body?.supplier_links !== undefined) {
      updates.supplier_links = sanitizeLinksArray(body.supplier_links);
    }
    if (body?.competitor_links !== undefined) {
      updates.competitor_links = sanitizeLinksArray(body.competitor_links);
    }
    if (body?.ad_library_links !== undefined) {
      updates.ad_library_links = sanitizeLinksArray(body.ad_library_links);
    }
    if (body?.google_trends_data && typeof body.google_trends_data === "object") {
      updates.google_trends_data = body.google_trends_data;
    }

    let nextHtml: string | null = null;
    if (typeof body?.rich_notes_html === "string") {
      nextHtml = sanitizeResearchHtml(body.rich_notes_html);
      updates.rich_notes_html = nextHtml;
    }

    let nextImageUrls: string[] | null = null;
    if (body?.image_urls !== undefined || nextHtml !== null) {
      const effectiveHtml =
        nextHtml !== null
          ? nextHtml
          : String(existingRow?.rich_notes_html || "");
      nextImageUrls = sanitizeImageArray(body?.image_urls ?? [], effectiveHtml);
      updates.image_urls = nextImageUrls;
    }

    if (typeof body?.thumbnail_url === "string") {
      const t = body.thumbnail_url.trim();
      updates.thumbnail_url = t.toLowerCase().startsWith("data:image/") ? "" : t;
    } else if (nextImageUrls !== null && !existingRow?.thumbnail_url) {
      updates.thumbnail_url = nextImageUrls[0] || "";
    }

    const { data, error } = await db
      .from("product_research_entries")
      .update(updates)
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    // Delete any orphaned Storage files from Project 2's research-assets bucket
    let removedPaths: string[] = [];
    if (existingRow && (nextImageUrls !== null || updates.thumbnail_url !== undefined)) {
      const prevSet = new Set<string>([
        ...(Array.isArray(existingRow.image_urls) ? existingRow.image_urls : []),
        ...(existingRow.thumbnail_url ? [String(existingRow.thumbnail_url)] : []),
        ...extractHtmlImgUrls(existingRow.rich_notes_html || ""),
      ]);
      const nextActive = new Set<string>([
        ...(Array.isArray(data?.image_urls) ? data.image_urls : []),
        ...(data?.thumbnail_url ? [String(data.thumbnail_url)] : []),
      ]);
      const orphans = Array.from(prevSet).filter((u) => !nextActive.has(u));
      if (orphans.length > 0) {
        removedPaths = await deleteResearchAssetsFromProject2(orphans, id);
      }
    }

    return NextResponse.json(
      { success: true, entry: data, removedPaths },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("PATCH /api/research error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour dans Project 2." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!canAccessBrandLab(auth, ADMIN_RESEARCH_PATH, "delete")) {
    return NextResponse.json({ error: "Permission insuffisante." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const id = new URL(req.url).searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json(
        { error: "Identifiant requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const db = getSupabaseResearchClient();
    const { data: existingRow } = await db
      .from("product_research_entries")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    const urlsToClean: string[] = [];
    if (existingRow) {
      if (Array.isArray(existingRow.image_urls)) {
        urlsToClean.push(...existingRow.image_urls);
      }
      if (existingRow.thumbnail_url) {
        urlsToClean.push(String(existingRow.thumbnail_url));
      }
      if (existingRow.rich_notes_html) {
        urlsToClean.push(...extractHtmlImgUrls(existingRow.rich_notes_html));
      }
    }

    const deletedPaths = await deleteResearchAssetsFromProject2(urlsToClean, id);

    const { error } = await db
      .from("product_research_entries")
      .delete()
      .eq("id", id);

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { success: true, id, deletedStoragePaths: deletedPaths },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("DELETE /api/research error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la suppression dans Project 2." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
