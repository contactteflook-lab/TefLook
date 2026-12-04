import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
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
  try {
    const url = new URL(req.url);
    const scope = url.searchParams.get("scope");
    const productId = url.searchParams.get("productId")?.trim() || "";
    const includeInactive = url.searchParams.get("includeInactive") === "true";

    const supabase = getSupabaseAdmin();
    let query = supabase
      .from("faqs")
      .select("*")
      .order("display_order", { ascending: true })
      .order("created_at", { ascending: true });

    if (!includeInactive) {
      query = query.eq("is_active", true);
    }
    if (scope === "home" || scope === "product") {
      query = query.eq("scope", scope);
    }
    if (productId) {
      query = query.eq("product_id", productId);
    }

    const { data, error } = await query;

    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json(
          { faqs: [], needsMigration: true },
          { headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: error.message, faqs: [] },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { faqs: data || [], needsMigration: false },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("GET /api/faqs exception:", err);
    return NextResponse.json(
      { error: "Erreur lors du chargement des FAQs.", faqs: [] },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();
    const scope = body?.scope === "product" ? "product" : "home";
    const productId =
      scope === "product" && typeof body?.product_id === "string"
        ? body.product_id.trim() || null
        : null;
    const questionFr = typeof body?.question_fr === "string" ? body.question_fr.trim() : "";
    const questionAr = typeof body?.question_ar === "string" ? body.question_ar.trim() : "";
    const answerFr = typeof body?.answer_fr === "string" ? body.answer_fr.trim() : "";
    const answerAr = typeof body?.answer_ar === "string" ? body.answer_ar.trim() : "";

    if (!questionFr || !answerFr) {
      return NextResponse.json(
        { error: "La question et la réponse (FR) sont obligatoires." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (scope === "product" && !productId) {
      return NextResponse.json(
        { error: "Veuillez sélectionner un produit pour cette FAQ." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const payload = {
      scope,
      product_id: productId,
      question_fr: questionFr,
      question_ar: questionAr,
      answer_fr: answerFr,
      answer_ar: answerAr,
      display_order: Number.isFinite(Number(body?.display_order))
        ? Number(body.display_order)
        : 0,
      is_active: body?.is_active !== false,
      show_whatsapp_cta: Boolean(body?.show_whatsapp_cta),
      updated_at: new Date().toISOString(),
    };

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("faqs")
      .insert([payload])
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { error: error.message, needsMigration: isMissingTableError(error) },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    try {
      revalidatePath("/");
      revalidatePath("/product/[handle]", "page");
    } catch {}

    return NextResponse.json({ success: true, faq: data }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("POST /api/faqs exception:", err);
    return NextResponse.json(
      { error: "Erreur lors de la création de la FAQ." },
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
        { error: "Identifiant FAQ requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (body?.scope === "home" || body?.scope === "product") {
      updates.scope = body.scope;
      if (body.scope === "home") updates.product_id = null;
    }
    if (typeof body?.product_id === "string" && (body.scope === "product" || updates.scope !== "home")) {
      updates.product_id = body.product_id.trim() || null;
    }
    if (typeof body?.question_fr === "string") updates.question_fr = body.question_fr.trim();
    if (typeof body?.question_ar === "string") updates.question_ar = body.question_ar.trim();
    if (typeof body?.answer_fr === "string") updates.answer_fr = body.answer_fr.trim();
    if (typeof body?.answer_ar === "string") updates.answer_ar = body.answer_ar.trim();
    if (typeof body?.display_order === "number") updates.display_order = body.display_order;
    if (typeof body?.is_active === "boolean") updates.is_active = body.is_active;
    if (typeof body?.show_whatsapp_cta === "boolean") {
      updates.show_whatsapp_cta = body.show_whatsapp_cta;
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("faqs")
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

    try {
      revalidatePath("/");
      revalidatePath("/product/[handle]", "page");
    } catch {}

    return NextResponse.json({ success: true, faq: data }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("PATCH /api/faqs exception:", err);
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour de la FAQ." },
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
        { error: "Identifiant FAQ requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("faqs").delete().eq("id", id);

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    try {
      revalidatePath("/");
      revalidatePath("/product/[handle]", "page");
    } catch {}

    return NextResponse.json({ success: true }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("DELETE /api/faqs exception:", err);
    return NextResponse.json(
      { error: "Erreur lors de la suppression de la FAQ." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
