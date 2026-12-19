import { listPage, listPagination } from "@/lib/list-pagination";
import { NextRequest, NextResponse } from "next/server";
import { ADMIN_RESEARCH_PATH } from "@/lib/admin-config";
import { canAccessBrandLab } from "@/lib/admin-brand-lab-access";
import { escapeResearchHtml, safeResearchUrl, sanitizeResearchHtml } from "@/lib/research-html";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import {
  deleteResearchStorageUrls,
  extractImageUrlsFromHtml,
} from "@/lib/storage-research";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control":
    "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

function getDbClient(req: NextRequest) {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return createServiceRoleSupabaseClient();
  }
  return createRouteSupabaseClient(req).supabase as unknown as ReturnType<
    typeof createServiceRoleSupabaseClient
  >;
}

function isMissingTableError(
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

function isMissingColumnError(
  err: { code?: string; message?: string } | null
): boolean {
  if (!err) return false;
  const code = (err.code || "").toUpperCase();
  const msg = (err.message || "").toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    msg.includes("column") ||
    msg.includes("schema cache")
  );
}

function stripHtmlServer(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|blockquote|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function sanitizeImageUrlsArray(urls: unknown, html: string): string[] {
  const fromArray = Array.isArray(urls)
    ? urls
        .map((u) => (typeof u === "string" ? u.trim() : ""))
        .filter((u) => Boolean(u) && !u.toLowerCase().startsWith("data:image/"))
    : [];
  const fromHtml = extractImageUrlsFromHtml(html);
  return Array.from(new Set([...fromArray, ...fromHtml]));
}

function sanitizeReferences(
  refs: unknown
): { id: string; label: string; url: string }[] {
  if (!Array.isArray(refs)) return [];
  const clean: { id: string; label: string; url: string }[] = [];
  for (let i = 0; i < refs.length; i++) {
    const r = refs[i] as Record<string, unknown> | null;
    if (!r || typeof r !== "object") continue;
    const url = typeof r.url === "string" ? safeResearchUrl(r.url) : null;
    if (!url) continue;
    const label =
      typeof r.label === "string" && r.label.trim() ? r.label.trim() : url;
    const id =
      typeof r.id === "string" && r.id.trim() ? r.id.trim() : `ref-${i + 1}`;
    clean.push({ id, label, url });
  }
  return clean;
}

function normalizeResearchRow(row: Record<string, any>) {
  const contentNotes =
    typeof row.content_notes === "string" ? row.content_notes : "";
  const rawContentHtml =
    typeof row.content_html === "string" ? row.content_html : "";
  const hasHtmlInNotes = /<[a-z][\s\S]*>/i.test(contentNotes);
  const resolvedHtml =
    sanitizeResearchHtml(rawContentHtml || (hasHtmlInNotes ? contentNotes : ""));
  const htmlImgs = extractImageUrlsFromHtml(resolvedHtml);
  const trackedImgs = Array.isArray(row.image_urls) ? row.image_urls : [];
  const mergedImgs = Array.from(new Set([...trackedImgs, ...htmlImgs]));

  return {
    ...row,
    content_html: resolvedHtml,
    content_notes: hasHtmlInNotes
      ? stripHtmlServer(contentNotes)
      : contentNotes,
    image_urls: mergedImgs,
    cover_image_url:
      typeof row.cover_image_url === "string" && row.cover_image_url.trim()
        ? row.cover_image_url.trim()
        : mergedImgs[0] || "",
    references_json: Array.isArray(row.references_json)
      ? row.references_json
      : [],
  };
}

const VALID_TABS = new Set(["market_research", "product_development"]);
const VALID_STAGES = new Set(["idee", "prototype", "packaging", "pret_lancement"]);
const VALID_PRIORITIES = new Set(["high", "medium", "low"]);

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!canAccessBrandLab(auth, ADMIN_RESEARCH_PATH, "view")) {
    return NextResponse.json({ error: "Permission insuffisante." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const sp = new URL(req.url).searchParams;
    const id = sp.get("id")?.trim() || "";
    const tab = sp.get("tab")?.trim() || "";
    const db = getDbClient(req);

    if (id) {
      const { data, error } = await db
        .from("brand_research_items")
        .select("*")
        .eq("id", id)
        .maybeSingle();

      if (error) {
        if (isMissingTableError(error)) {
          return NextResponse.json(
            { item: null, needsMigration: true },
            { status: 404, headers: NO_STORE_HEADERS }
          );
        }
        return NextResponse.json(
          { error: error.message, item: null },
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }

      if (!data) {
        return NextResponse.json(
          { error: "Document introuvable.", item: null },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }

      const needsColumnsMigration =
        !Object.prototype.hasOwnProperty.call(data, "content_html") ||
        !Object.prototype.hasOwnProperty.call(data, "image_urls");

      return NextResponse.json(
        {
          item: normalizeResearchRow(data),
          needsMigration: false,
          needsColumnsMigration,
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    const pagination = listPagination(sp);
    let query = db.from("brand_research_items")
      .select("id,tab_type,title,category_tag,pipeline_stage,priority,target_cogs_mad,target_price_mad,source_url,created_at,updated_at")
      .order("updated_at", { ascending: false }).order("id")
      .range(pagination.from, pagination.to);

    if (VALID_TABS.has(tab)) {
      query = query.eq("tab_type", tab);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json(
          { items: [], needsMigration: true },
          { headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: error.message, items: [] },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const { rows, headers } = listPage(data ?? [], pagination, NO_STORE_HEADERS);
    const ids = rows.map((row) => row.id);
    const cover = ids.length ? await db.from("brand_research_items").select("id,cover_image_url").in("id", ids)
      .or("cover_image_url.like.http*,cover_image_url.like./*") : { data: [], error: null };
    const urls = new Map((cover.data ?? []).map((item) => [item.id, item.cover_image_url]));
    return NextResponse.json({
      items: rows.map((row) => ({ ...row, cover_image_url: urls.get(row.id) ?? "" })),
      needsMigration: false,
      needsColumnsMigration: cover.error?.code === "42703" || cover.error?.code === "PGRST204",
    }, { headers });
  } catch (err) {
    console.error("GET /api/admin/research error:", err);
    return NextResponse.json(
      { error: "Erreur lors du chargement Brand Research.", items: [] },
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
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    if (!title) {
      return NextResponse.json(
        { error: "Le titre est obligatoire." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const rawHtml =
      typeof body?.content_html === "string"
        ? sanitizeResearchHtml(body.content_html.trim())
        : "";
    const rawPlainNotes =
      typeof body?.content_notes === "string" ? body.content_notes.trim() : "";
    const resolvedPlainNotes =
      rawPlainNotes || (rawHtml ? stripHtmlServer(rawHtml) : "");
    const resolvedHtml =
      rawHtml || (rawPlainNotes ? `<p>${escapeResearchHtml(rawPlainNotes).replace(/\n/g, "<br />")}</p>` : "");

    const imageUrls = sanitizeImageUrlsArray(body?.image_urls, resolvedHtml);
    const coverUrl =
      typeof body?.cover_image_url === "string" && body.cover_image_url.trim()
        ? body.cover_image_url.trim()
        : imageUrls[0] || "";
    const referencesJson = sanitizeReferences(body?.references_json);

    const basePayload = {
      tab_type: VALID_TABS.has(body?.tab_type)
        ? body.tab_type
        : "market_research",
      title,
      category_tag:
        typeof body?.category_tag === "string" ? body.category_tag.trim() : "",
      pipeline_stage: VALID_STAGES.has(body?.pipeline_stage)
        ? body.pipeline_stage
        : "idee",
      priority: VALID_PRIORITIES.has(body?.priority) ? body.priority : "medium",
      target_cogs_mad: Math.max(0, Number(body?.target_cogs_mad) || 0),
      target_price_mad: Math.max(0, Number(body?.target_price_mad) || 0),
      supplier_notes:
        typeof body?.supplier_notes === "string"
          ? body.supplier_notes.trim()
          : "",
      content_notes: resolvedPlainNotes,
      source_url:
        typeof body?.source_url === "string" ? body.source_url.trim() : "",
      updated_at: new Date().toISOString(),
    };

    const richPayload = {
      ...basePayload,
      content_html: resolvedHtml,
      image_urls: imageUrls,
      cover_image_url: coverUrl,
      references_json: referencesJson,
    };

    const db = getDbClient(req);
    let { data, error } = await db
      .from("brand_research_items")
      .insert([richPayload])
      .select("*")
      .single();

    let needsColumnsMigration = false;
    if (error && isMissingColumnError(error)) {
      needsColumnsMigration = true;
      const fallback = await db
        .from("brand_research_items")
        .insert([
          {
            ...basePayload,
            content_notes: resolvedHtml || resolvedPlainNotes,
          },
        ])
        .select("*")
        .single();
      data = fallback.data;
      error = fallback.error;
    }

    if (error) {
      return NextResponse.json(
        {
          error: error.message,
          needsMigration: isMissingTableError(error),
        },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        success: true,
        item: normalizeResearchRow(data),
        needsColumnsMigration,
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/admin/research error:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors de la création." },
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

    const db = getDbClient(req);

    // Fetch existing item first so removed images can be cleaned up from Storage
    const { data: existingRow } = await db
      .from("brand_research_items")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    const baseUpdates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (typeof body?.title === "string" && body.title.trim()) {
      baseUpdates.title = body.title.trim();
    }
    if (VALID_TABS.has(body?.tab_type)) baseUpdates.tab_type = body.tab_type;
    if (typeof body?.category_tag === "string") {
      baseUpdates.category_tag = body.category_tag.trim();
    }
    if (VALID_STAGES.has(body?.pipeline_stage)) {
      baseUpdates.pipeline_stage = body.pipeline_stage;
    }
    if (VALID_PRIORITIES.has(body?.priority)) {
      baseUpdates.priority = body.priority;
    }
    if (body?.target_cogs_mad !== undefined) {
      baseUpdates.target_cogs_mad = Math.max(
        0,
        Number(body.target_cogs_mad) || 0
      );
    }
    if (body?.target_price_mad !== undefined) {
      baseUpdates.target_price_mad = Math.max(
        0,
        Number(body.target_price_mad) || 0
      );
    }
    if (typeof body?.supplier_notes === "string") {
      baseUpdates.supplier_notes = body.supplier_notes.trim();
    }
    if (typeof body?.source_url === "string") {
      baseUpdates.source_url = body.source_url.trim();
    }

    const richUpdates: Record<string, unknown> = { ...baseUpdates };

    let nextHtml: string | null = null;
    if (typeof body?.content_html === "string") {
      nextHtml = sanitizeResearchHtml(body.content_html);
      richUpdates.content_html = nextHtml;
      baseUpdates.content_notes = stripHtmlServer(nextHtml);
      richUpdates.content_notes = baseUpdates.content_notes;
    } else if (typeof body?.content_notes === "string") {
      baseUpdates.content_notes = body.content_notes.trim();
      richUpdates.content_notes = baseUpdates.content_notes;
    }

    let nextTrackedUrls: string[] | null = null;
    if (body?.image_urls !== undefined || nextHtml !== null) {
      const effectiveHtml =
        nextHtml !== null
          ? nextHtml
          : typeof existingRow?.content_html === "string"
          ? existingRow.content_html
          : "";
      // When content_html changed, images currently inside HTML + explicit extra URLs define active images
      nextTrackedUrls = sanitizeImageUrlsArray(
        body?.image_urls ?? [],
        effectiveHtml
      );
      richUpdates.image_urls = nextTrackedUrls;
    }

    if (typeof body?.cover_image_url === "string") {
      richUpdates.cover_image_url = body.cover_image_url.trim();
    } else if (nextTrackedUrls !== null) {
      richUpdates.cover_image_url = nextTrackedUrls[0] || "";
    }

    if (body?.references_json !== undefined) {
      richUpdates.references_json = sanitizeReferences(body.references_json);
    }

    let { data, error } = await db
      .from("brand_research_items")
      .update(richUpdates)
      .eq("id", id)
      .select("*")
      .single();

    let needsColumnsMigration = false;
    if (error && isMissingColumnError(error)) {
      needsColumnsMigration = true;
      const fallback = await db
        .from("brand_research_items")
        .update({
          ...baseUpdates,
          ...(nextHtml !== null ? { content_notes: nextHtml } : {}),
        })
        .eq("id", id)
        .select("*")
        .single();
      data = fallback.data;
      error = fallback.error;
    }

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    // Remove orphan storage images that were deleted from the document
    let deletedOrphanPaths: string[] = [];
    if (existingRow && nextTrackedUrls !== null) {
      const prevUrls = new Set<string>([
        ...(Array.isArray(existingRow.image_urls)
          ? existingRow.image_urls
          : []),
        ...extractImageUrlsFromHtml(existingRow.content_html || ""),
      ]);
      const activeSet = new Set<string>(nextTrackedUrls);
      const removedUrls = Array.from(prevUrls).filter((u) => !activeSet.has(u));
      if (removedUrls.length > 0) {
        const resCleanup = await deleteResearchStorageUrls(removedUrls, id);
        deletedOrphanPaths = resCleanup.removedPaths;
      }
    }

    return NextResponse.json(
      {
        success: true,
        item: normalizeResearchRow(data),
        needsColumnsMigration,
        deletedOrphanPaths,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("PATCH /api/admin/research error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour." },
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

    const db = getDbClient(req);

    // 1. Fetch existing record to clean up all associated research-assets Storage files
    const { data: existingRow } = await db
      .from("brand_research_items")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    const urlsToClean: string[] = [];
    if (existingRow) {
      if (Array.isArray(existingRow.image_urls)) {
        urlsToClean.push(...existingRow.image_urls);
      }
      if (typeof existingRow.cover_image_url === "string" && existingRow.cover_image_url) {
        urlsToClean.push(existingRow.cover_image_url);
      }
      if (typeof existingRow.content_html === "string" && existingRow.content_html) {
        urlsToClean.push(...extractImageUrlsFromHtml(existingRow.content_html));
      }
      if (typeof existingRow.content_notes === "string" && existingRow.content_notes) {
        urlsToClean.push(...extractImageUrlsFromHtml(existingRow.content_notes));
      }
    }

    const cleanup = await deleteResearchStorageUrls(urlsToClean, id);

    // 2. Delete database record
    const { error } = await db
      .from("brand_research_items")
      .delete()
      .eq("id", id);

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        success: true,
        id,
        deletedStoragePaths: cleanup.removedPaths,
        localRemoved: cleanup.localRemoved,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("DELETE /api/admin/research error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la suppression." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
