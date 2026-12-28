import { NextRequest, NextResponse } from "next/server";
import {
  createRouteSupabaseClient, createServiceRoleSupabaseClient, requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { categoryId, cleanText, parseTransaction, uuid } from "../validation";

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function databaseError(error: { code?: string; message: string }) {
  if (error.code === "P0002") return reply({ error: "not_found" }, 404);
  if (["23503", "23505", "23514"].includes(error.code ?? "")) return reply({ error: "conflict" }, 409);
  console.error("Finance Center write:", error.code, error.message);
  return reply({ error: "write_failed" }, 500);
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !auth.permissions.orders.edit && !auth.permissions.funnel_analytics.edit) {
    return reply({ error: "forbidden" }, 403);
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return reply({ error: "invalid" }, 400);
  const db = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    ? createServiceRoleSupabaseClient()
    : createRouteSupabaseClient(req).supabase as unknown as ReturnType<typeof createServiceRoleSupabaseClient>;

  if (body.action === "save") {
    const entry = body.entry && typeof body.entry === "object" ? parseTransaction(body.entry) : null;
    if (!entry || (entry.order_id && body.editing !== true)) return reply({ error: "invalid" }, 400);
    const { error } = await db.rpc("save_finance_center_transaction", { entry, editing: body.editing === true });
    return error ? databaseError(error) : reply({ success: true });
  }

  if (body.action === "delete") {
    const id = cleanText(body.id);
    if (!uuid.test(id) || (body.type !== "expense" && body.type !== "revenue")) return reply({ error: "invalid" }, 400);
    const query = body.type === "expense" ? db.from("business_expenses").delete().eq("id", id)
      : db.from("finance_center_revenues").delete().eq("id", id).is("order_id", null);
    const { data, error } = await query.select("id").maybeSingle();
    if (error) return databaseError(error);
    return data ? reply({ success: true }) : reply({ error: "not_found" }, 404);
  }

  const id = cleanText(body.id);
  if (!categoryId.test(id)) return reply({ error: "invalid" }, 400);
  if (body.action === "archive-category" && id !== "uncategorized") {
    const { data, error } = await db.from("finance_center_categories").update({ archived: true })
      .eq("id", id).select("id").maybeSingle();
    if (error) return databaseError(error);
    return data ? reply({ success: true }) : reply({ error: "not_found" }, 404);
  }
  if (body.action === "save-category") {
    const name = cleanText(body.name);
    const name_ar = cleanText(body.name_ar) || null;
    if (!name || name.length > 80 || (name_ar && name_ar.length > 80)
      || (!body.editing && !uuid.test(id))) return reply({ error: "invalid" }, 400);
    const query = body.editing === true
      ? db.from("finance_center_categories").update({ name, name_ar }).eq("id", id).eq("archived", false)
      : db.from("finance_center_categories").insert({ id, name, name_ar });
    const { data, error } = await query.select("id").maybeSingle();
    if (error) return databaseError(error);
    return data ? reply({ category: { id, name, name_ar, archived: false } }) : reply({ error: "not_found" }, 404);
  }
  return reply({ error: "invalid" }, 400);
}
