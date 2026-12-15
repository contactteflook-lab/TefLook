import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { ADMIN_HUNTER_PATH, ADMIN_PRODUCTS_PATH } from "@/lib/admin-config";
import { canAccessAdminPath } from "@/lib/admin-rbac";
import { getSupabaseResearchClient, isResearchSupabaseConfigured } from "@/lib/supabase-research";

export const runtime = "nodejs";

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  const canAccess = (path: string) => canAccessAdminPath(path, auth.permissions, auth.isSuperAdmin);
  if (!(auth.isSuperAdmin || auth.permissions.products.edit) || !canAccess(ADMIN_PRODUCTS_PATH) || !canAccess(ADMIN_HUNTER_PATH)) {
    return json({ error: "Permission insuffisante pour préparer un brouillon de produit." }, 403);
  }
  const id = z.string().uuid().safeParse(req.nextUrl.searchParams.get("id"));
  if (!id.success) return json({ error: "Identifiant Hunter invalide." }, 400);
  if (!isResearchSupabaseConfigured()) return json({ error: "Le workspace Hunter est indisponible." }, 503);

  const { data, error } = await getSupabaseResearchClient().from("hunter_filtrage_system")
    .select("product_name, product_image_url, product_cost_estimation, benefit_of_product")
    .eq("id", id.data).eq("elmahdi_validation", "Approved").maybeSingle();
  if (error) return json({ error: "Impossible de charger le candidat Hunter." }, 503);
  if (!data?.product_name?.trim()) return json({ error: "Ce candidat est introuvable, sans nom ou en attente de validation." }, 404);
  return json({
    title: data.product_name.trim(),
    image: /^https?:\/\//i.test(data.product_image_url || "") ? data.product_image_url : "",
    cost: Number(data.product_cost_estimation) || 0,
    description: data.benefit_of_product || "",
  });
}
