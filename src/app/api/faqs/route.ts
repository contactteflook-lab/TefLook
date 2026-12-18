import { NextRequest, NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { getSupabaseAdmin } from "@/lib/review-server";
import { isTefLookAgeFaq, TEFLOOK_AGE_FAQ } from "@/lib/teflook-age-matrix";
import {
  CACHE_TAGS,
  PUBLIC_CACHE_HEADERS,
  getCachedPublicFaqsData,
  revalidateAllCatalogPaths,
  revalidateStorefrontTag,
} from "@/lib/storefront-cache";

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

    if (!includeInactive) {
      let cached = await getCachedPublicFaqsData();
      if (scope === "home" || scope === "product") {
        cached = cached.filter((f) => f.scope === scope);
      }
      if (productId) {
        if (scope === "product") {
          cached = cached.filter(
            (f) => f.product_id === productId || f.product_id === null
          );
        } else {
          cached = cached.filter((f) => f.product_id === productId);
        }
      }
      return NextResponse.json(
        { faqs: cached.map(withCurrentSeededAgeAnswer), needsMigration: false },
        { headers: PUBLIC_CACHE_HEADERS }
      );
    }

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
      if (scope === "product") {
        // Include both product-specific FAQs AND global all-products FAQs (product_id IS NULL)
        query = query.or(`product_id.eq.${productId},product_id.is.null`);
      } else {
        query = query.eq("product_id", productId);
      }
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
      { faqs: (data || []).map(withCurrentSeededAgeAnswer), needsMigration: false },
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

function withCurrentSeededAgeAnswer<T extends Record<string, unknown>>(row: T): T {
  if (
    row.scope !== "home" ||
    !isTefLookAgeFaq(String(row.question_fr || ""), String(row.question_ar || "")) ||
    !/\b(?:5\s*(?:[-–—]|à|إلى)\s*15|13\s*[-–—]\s*15)\b/i.test(`${row.answer_fr} ${row.answer_ar}`)
  ) {
    return row;
  }
  return { ...row, answer_fr: TEFLOOK_AGE_FAQ.answerFr, answer_ar: TEFLOOK_AGE_FAQ.answerAr };
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();
    const scope = body?.scope === "product" ? "product" : "home";
    const applyToAllProducts = Boolean(
      body?.apply_to_all_products ?? body?.applyToAllProducts
    );
    const rawProductIds: string[] = Array.isArray(body?.product_ids)
      ? body.product_ids
          .map((id: unknown) => (typeof id === "string" ? id.trim() : ""))
          .filter(Boolean)
      : [];
    const singleProductId =
      typeof body?.product_id === "string" ? body.product_id.trim() : "";
    const targetProductIds = Array.from(
      new Set(
        rawProductIds.length > 0
          ? rawProductIds
          : singleProductId
          ? [singleProductId]
          : []
      )
    );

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
    if (scope === "product" && !applyToAllProducts && targetProductIds.length === 0) {
      return NextResponse.json(
        {
          error:
            "Veuillez sélectionner au moins un produit ou choisir « Tous les produits ».",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const nowIso = new Date().toISOString();
    const baseFields = {
      scope,
      question_fr: questionFr,
      question_ar: questionAr,
      answer_fr: answerFr,
      answer_ar: answerAr,
      display_order: Number.isFinite(Number(body?.display_order))
        ? Number(body.display_order)
        : 0,
      is_active: body?.is_active !== false,
      show_whatsapp_cta: Boolean(body?.show_whatsapp_cta),
      updated_at: nowIso,
    };

    const rowsToInsert =
      scope === "home" || applyToAllProducts
        ? [{ ...baseFields, product_id: null }]
        : targetProductIds.map((pid) => ({ ...baseFields, product_id: pid }));

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("faqs")
      .insert(rowsToInsert)
      .select("*");

    if (error) {
      return NextResponse.json(
        { error: error.message, needsMigration: isMissingTableError(error) },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const insertedRows = Array.isArray(data) ? data : [];

    try {
      revalidateStorefrontTag(CACHE_TAGS.faqs);
      revalidateAllCatalogPaths();
    } catch {}

    return NextResponse.json(
      {
        success: true,
        faq: insertedRows[0] ?? null,
        faqs: insertedRows,
        count: insertedRows.length,
        isGlobalProducts: scope === "product" && applyToAllProducts,
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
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

    const applyToAll = Boolean(
      body?.apply_to_all_products ?? body?.applyToAllProducts
    );
    const extraProductIds: string[] = Array.isArray(body?.product_ids)
      ? Array.from(
          new Set(
            body.product_ids
              .map((pid: unknown) => (typeof pid === "string" ? pid.trim() : ""))
              .filter(Boolean)
          )
        )
      : [];

    if (updates.scope !== "home") {
      if (applyToAll) {
        updates.product_id = null;
      } else if (extraProductIds.length > 0) {
        updates.product_id = extraProductIds[0];
      } else if (body?.product_id === null) {
        updates.product_id = null;
      } else if (typeof body?.product_id === "string") {
        updates.product_id = body.product_id.trim() || null;
      }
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

    // If user also selected additional products while editing an existing product FAQ, batch-insert copies for them
    let extraInsertedCount = 0;
    if (
      updates.scope !== "home" &&
      !applyToAll &&
      extraProductIds.length > 1 &&
      data
    ) {
      const cloneRows = extraProductIds.slice(1).map((pid) => ({
        scope: "product",
        product_id: pid,
        question_fr: data.question_fr,
        question_ar: data.question_ar || "",
        answer_fr: data.answer_fr,
        answer_ar: data.answer_ar || "",
        display_order: data.display_order || 0,
        is_active: data.is_active !== false,
        show_whatsapp_cta: Boolean(data.show_whatsapp_cta),
        updated_at: new Date().toISOString(),
      }));
      const cloneRes = await supabase.from("faqs").insert(cloneRows).select("id");
      if (!cloneRes.error && Array.isArray(cloneRes.data)) {
        extraInsertedCount = cloneRes.data.length;
      }
    }

    try {
      revalidateStorefrontTag(CACHE_TAGS.faqs);
      revalidateAllCatalogPaths();
    } catch {}

    return NextResponse.json(
      {
        success: true,
        faq: data,
        count: 1 + extraInsertedCount,
      },
      { headers: NO_STORE_HEADERS }
    );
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
      revalidateStorefrontTag(CACHE_TAGS.faqs);
      revalidateAllCatalogPaths();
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
