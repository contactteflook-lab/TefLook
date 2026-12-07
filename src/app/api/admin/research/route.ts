import { NextRequest, NextResponse } from "next/server";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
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

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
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

const VALID_TABS = new Set(["market_research", "product_development"]);
const VALID_STAGES = new Set(["idee", "prototype", "packaging", "pret_lancement"]);
const VALID_PRIORITIES = new Set(["high", "medium", "low"]);

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const tab = new URL(req.url).searchParams.get("tab")?.trim() || "";
    const db = getDbClient(req);
    let query = db
      .from("brand_research_items")
      .select("*")
      .order("created_at", { ascending: false });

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

    return NextResponse.json(
      { items: Array.isArray(data) ? data : [], needsMigration: false },
      { headers: NO_STORE_HEADERS }
    );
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

  try {
    const body = await req.json().catch(() => null);
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    if (!title) {
      return NextResponse.json(
        { error: "Le titre est obligatoire." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const payload = {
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
      content_notes:
        typeof body?.content_notes === "string" ? body.content_notes.trim() : "",
      source_url:
        typeof body?.source_url === "string" ? body.source_url.trim() : "",
      updated_at: new Date().toISOString(),
    };

    const db = getDbClient(req);
    const { data, error } = await db
      .from("brand_research_items")
      .insert([payload])
      .select("*")
      .single();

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
      { success: true, item: data },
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

  try {
    const body = await req.json().catch(() => null);
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json(
        { error: "Identifiant requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (typeof body?.title === "string" && body.title.trim()) {
      updates.title = body.title.trim();
    }
    if (VALID_TABS.has(body?.tab_type)) updates.tab_type = body.tab_type;
    if (typeof body?.category_tag === "string") {
      updates.category_tag = body.category_tag.trim();
    }
    if (VALID_STAGES.has(body?.pipeline_stage)) {
      updates.pipeline_stage = body.pipeline_stage;
    }
    if (VALID_PRIORITIES.has(body?.priority)) {
      updates.priority = body.priority;
    }
    if (body?.target_cogs_mad !== undefined) {
      updates.target_cogs_mad = Math.max(0, Number(body.target_cogs_mad) || 0);
    }
    if (body?.target_price_mad !== undefined) {
      updates.target_price_mad = Math.max(0, Number(body.target_price_mad) || 0);
    }
    if (typeof body?.supplier_notes === "string") {
      updates.supplier_notes = body.supplier_notes.trim();
    }
    if (typeof body?.content_notes === "string") {
      updates.content_notes = body.content_notes.trim();
    }
    if (typeof body?.source_url === "string") {
      updates.source_url = body.source_url.trim();
    }

    const db = getDbClient(req);
    const { data, error } = await db
      .from("brand_research_items")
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

    return NextResponse.json(
      { success: true, item: data },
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

  try {
    const id = new URL(req.url).searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json(
        { error: "Identifiant requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const db = getDbClient(req);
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

    return NextResponse.json({ success: true, id }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("DELETE /api/admin/research error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la suppression." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
