import { listPage, listPagination } from "@/lib/list-pagination";
import { NextRequest, NextResponse } from "next/server";
import { ADMIN_DESIGN_HUB_PATH } from "@/lib/admin-config";
import { canAccessBrandLab } from "@/lib/admin-brand-lab-access";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { offloadSingleImageToStorage } from "@/lib/storage-images";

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

const VALID_TABS = new Set([
  "packaging_guidebooks",
  "social_media",
  "website_design",
  "product_design",
]);
const VALID_STATUSES = new Set(["en_cours", "valide", "archive"]);

function parseHexSwatches(raw: unknown): string[] {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
    ? raw.split(",")
    : [];
  const clean: string[] = [];
  for (const item of arr) {
    const val = String(item || "").trim().toUpperCase();
    if (/^#[0-9A-F]{3,8}$/i.test(val) && !clean.includes(val)) {
      clean.push(val);
    }
  }
  return clean.slice(0, 12);
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!canAccessBrandLab(auth, ADMIN_DESIGN_HUB_PATH, "view")) {
    return NextResponse.json({ error: "Permission insuffisante." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const params = req.nextUrl.searchParams;
    const tab = params.get("tab")?.trim() || "";
    const id = params.get("id")?.trim();
    const db = getDbClient(req);
    if (id) {
      const { data, error } = await db.from("brand_design_assets").select("*").eq("id", id).maybeSingle();
      if (error || !data) return NextResponse.json({ error: "Élément de design introuvable." },
        { status: error ? 500 : 404, headers: NO_STORE_HEADERS });
      return NextResponse.json({ asset: data }, { headers: NO_STORE_HEADERS });
    }

    const pagination = listPagination(params);
    let query = db.from("brand_design_assets")
      .select("id,category_tab,title,asset_type,design_url,hex_swatches,design_notes,status,created_at,updated_at")
      .order("created_at", { ascending: false }).order("id")
      .range(pagination.from, pagination.to);

    if (VALID_TABS.has(tab)) {
      query = query.eq("category_tab", tab);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json(
          { assets: [], needsMigration: true },
          { headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: error.message, assets: [] },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const { rows, headers } = listPage(data ?? [], pagination, NO_STORE_HEADERS);
    const ids = rows.map((row) => row.id);
    const previews = ids.length ? await db.from("brand_design_assets").select("id,preview_image_url").in("id", ids)
      .or("preview_image_url.like.http*,preview_image_url.like./*") : { data: [] };
    const urls = new Map((previews.data ?? []).map((item) => [item.id, item.preview_image_url]));
    return NextResponse.json({
      assets: rows.map((row) => ({ ...row, preview_image_url: urls.get(row.id) ?? "" })),
      needsMigration: false,
    }, { headers });
  } catch (err) {
    console.error("GET /api/admin/design-hub error:", err);
    return NextResponse.json(
      { error: "Erreur lors du chargement Design Hub.", assets: [] },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!canAccessBrandLab(auth, ADMIN_DESIGN_HUB_PATH, "edit")) {
    return NextResponse.json({ error: "Permission insuffisante." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  try {
    const body = await req.json().catch(() => null);
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    if (!title) {
      return NextResponse.json(
        { error: "Le nom de l'asset est obligatoire." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const rawPreview =
      typeof body?.preview_image_url === "string"
        ? body.preview_image_url.trim()
        : "";
    const uploadedPreview = rawPreview
      ? await offloadSingleImageToStorage(rawPreview, {
          fileNameHint: `design-${title.slice(0, 20)}`,
          folder: "catalog",
        })
      : { url: "" };

    const payload = {
      category_tab: VALID_TABS.has(body?.category_tab)
        ? body.category_tab
        : "packaging_guidebooks",
      title,
      asset_type:
        typeof body?.asset_type === "string" && body.asset_type.trim()
          ? body.asset_type.trim()
          : "Canva / Figma",
      design_url:
        typeof body?.design_url === "string" ? body.design_url.trim() : "",
      preview_image_url: uploadedPreview.url,
      hex_swatches: parseHexSwatches(body?.hex_swatches),
      design_notes:
        typeof body?.design_notes === "string" ? body.design_notes.trim() : "",
      status: VALID_STATUSES.has(body?.status) ? body.status : "en_cours",
      updated_at: new Date().toISOString(),
    };

    const db = getDbClient(req);
    const { data, error } = await db
      .from("brand_design_assets")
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
      { success: true, asset: data },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/admin/design-hub error:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors de la création de l'asset." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!canAccessBrandLab(auth, ADMIN_DESIGN_HUB_PATH, "edit")) {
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

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (typeof body?.title === "string" && body.title.trim()) {
      updates.title = body.title.trim();
    }
    if (VALID_TABS.has(body?.category_tab)) {
      updates.category_tab = body.category_tab;
    }
    if (typeof body?.asset_type === "string") {
      updates.asset_type = body.asset_type.trim() || "Canva / Figma";
    }
    if (typeof body?.design_url === "string") {
      updates.design_url = body.design_url.trim();
    }
    if (typeof body?.preview_image_url === "string") {
      const trimmed = body.preview_image_url.trim();
      const uploaded = trimmed
        ? await offloadSingleImageToStorage(trimmed, {
            fileNameHint: `design-${id.slice(0, 8)}`,
            folder: "catalog",
          })
        : { url: "" };
      updates.preview_image_url = uploaded.url;
    }
    if (body?.hex_swatches !== undefined) {
      updates.hex_swatches = parseHexSwatches(body.hex_swatches);
    }
    if (typeof body?.design_notes === "string") {
      updates.design_notes = body.design_notes.trim();
    }
    if (VALID_STATUSES.has(body?.status)) {
      updates.status = body.status;
    }

    const db = getDbClient(req);
    const { data, error } = await db
      .from("brand_design_assets")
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
      { success: true, asset: data },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("PATCH /api/admin/design-hub error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour de l'asset." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!canAccessBrandLab(auth, ADMIN_DESIGN_HUB_PATH, "delete")) {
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
    const { error } = await db
      .from("brand_design_assets")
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
    console.error("DELETE /api/admin/design-hub error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la suppression." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
