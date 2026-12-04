import { NextRequest, NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { getSupabaseAdmin } from "@/lib/review-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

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

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("coupons")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json(
          { coupons: [], needsMigration: true },
          { headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: error.message, coupons: [] },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { coupons: data || [], needsMigration: false },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("GET /api/coupons exception:", err);
    return NextResponse.json(
      { error: "Erreur lors du chargement des codes promo.", coupons: [] },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();
    const code =
      typeof body?.code === "string"
        ? body.code.trim().toUpperCase().replace(/\s+/g, "")
        : "";
    const discountType = body?.discount_type === "fixed" ? "fixed" : "percentage";
    const discountValue = Number(body?.discount_value);
    const minOrderAmount = Math.max(0, Number(body?.min_order_amount || 0));
    const usageLimit =
      body?.usage_limit !== null &&
      body?.usage_limit !== undefined &&
      String(body.usage_limit).trim() !== ""
        ? Math.max(1, Math.round(Number(body.usage_limit)))
        : null;
    const expiresAt =
      typeof body?.expires_at === "string" && body.expires_at.trim()
        ? new Date(body.expires_at).toISOString()
        : null;

    if (!code || code.length < 2) {
      return NextResponse.json(
        { error: "Le code promo doit contenir au moins 2 caractères." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      return NextResponse.json(
        { error: "La valeur de réduction doit être supérieure à 0." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (discountType === "percentage" && discountValue > 100) {
      return NextResponse.json(
        { error: "Le pourcentage de réduction ne peut pas dépasser 100%." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("coupons")
      .insert([
        {
          code,
          discount_type: discountType,
          discount_value: discountValue,
          min_order_amount: Number.isFinite(minOrderAmount) ? minOrderAmount : 0,
          usage_limit: usageLimit,
          used_count: 0,
          expires_at: expiresAt,
          is_active: body?.is_active !== false,
          updated_at: new Date().toISOString(),
        },
      ])
      .select("*")
      .single();

    if (error) {
      const msg = error.code === "23505" ? "Ce code promo existe déjà." : error.message;
      return NextResponse.json(
        { error: msg, needsMigration: isMissingTableError(error) },
        { status: error.code === "23505" ? 409 : 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { success: true, coupon: data },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("POST /api/coupons exception:", err);
    return NextResponse.json(
      { error: "Erreur lors de la création du code promo." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json(
        { error: "Identifiant coupon requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (typeof body?.code === "string" && body.code.trim()) {
      updates.code = body.code.trim().toUpperCase().replace(/\s+/g, "");
    }
    if (body?.discount_type === "percentage" || body?.discount_type === "fixed") {
      updates.discount_type = body.discount_type;
    }
    if (body?.discount_value !== undefined && Number(body.discount_value) > 0) {
      updates.discount_value = Number(body.discount_value);
    }
    if (body?.min_order_amount !== undefined) {
      updates.min_order_amount = Math.max(0, Number(body.min_order_amount || 0));
    }
    if (body?.usage_limit !== undefined) {
      updates.usage_limit =
        body.usage_limit === null || String(body.usage_limit).trim() === ""
          ? null
          : Math.max(1, Math.round(Number(body.usage_limit)));
    }
    if (body?.expires_at !== undefined) {
      updates.expires_at =
        typeof body.expires_at === "string" && body.expires_at.trim()
          ? new Date(body.expires_at).toISOString()
          : null;
    }
    if (typeof body?.is_active === "boolean") {
      updates.is_active = body.is_active;
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("coupons")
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

    return NextResponse.json({ success: true, coupon: data }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("PATCH /api/coupons exception:", err);
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour du code promo." },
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
        { error: "Identifiant coupon requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("coupons").delete().eq("id", id);

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json({ success: true }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("DELETE /api/coupons exception:", err);
    return NextResponse.json(
      { error: "Erreur lors de la suppression du code promo." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
