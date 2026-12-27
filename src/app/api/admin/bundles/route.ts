import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServiceRoleSupabaseClient, requireAdminApiAuth } from "@/lib/admin-auth-server";
import { bundlePriceInCents } from "@/lib/bundles";
import { publicBody, PublicRequestError } from "@/lib/public-request";
import { revalidateStorefrontTag } from "@/lib/storefront-cache";

const bundleInput = z.object({
  title_fr: z.string().trim().min(1).max(120),
  title_ar: z.string().trim().max(120).nullable().transform((value) => value || null),
  product_ids: z.array(z.string().regex(/^[\p{L}\p{N}_.:-]+$/u).max(128)).min(2).max(10)
    .refine((ids) => new Set(ids).size === ids.length),
  price_mode: z.enum(["fixed", "percentage"]),
  price_value: z.number().finite().min(0.01).max(1_000_000).multipleOf(0.01),
  is_active: z.boolean(),
}).refine((bundle) => bundle.price_mode !== "percentage" || bundle.price_value < 100);
const editInput = z.object({
  id: z.string().uuid(), updated_at: z.string().datetime({ offset: true }), bundle: bundleInput,
});

const bundleVersion = editInput.pick({ id: true, updated_at: true });
const archiveInput = bundleVersion.extend({ bundle_archived: z.boolean() }).strict();

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !auth.permissions.products.view) return json({ error: "Accès refusé." }, 403);
  try {
    const db = createServiceRoleSupabaseClient();
    const rows = [];
    let after: string | undefined;
    for (;;) {
      const query = db.from("product_bundles").select("*").order("id").limit(500);
      const { data, error } = await (after ? query.gt("id", after) : query);
      if (error) throw error;
      if (!data.length) break;
      rows.push(...data);
      after = data[data.length - 1].id;
    }
    return json(rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at)));
  } catch (error) {
    return bundleError(error);
  }
}

function bundleError(error: unknown) {
  if (error instanceof PublicRequestError) return json({ error: error.fr }, error.status);
  if (error && typeof error === "object" && "code" in error && ["42P01", "42703", "PGRST204", "PGRST205"].includes(String(error.code))) {
    return json({ error: "Appliquez la migration Supabase des bundles." }, 503);
  }
  console.error("Admin bundles database error", error);
  return json({ error: "Impossible d’accéder aux bundles." }, 500);
}

async function mutate(req: NextRequest, method: "POST" | "PATCH" | "DELETE") {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  const permissions = auth.permissions.products;
  if (!auth.isSuperAdmin && (!permissions.view || !(method === "DELETE" ? permissions.delete : permissions.edit))) {
    return json({ error: "Accès refusé." }, 403);
  }
  if (req.headers.get("sec-fetch-site") === "cross-site" ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return json({ error: "Requête non autorisée." }, 403);
  }
  try {
    const input = await publicBody(req, 8192, (request) => request.json());
    const db = createServiceRoleSupabaseClient();
    const changes = db.from("product_bundles");
    const archive = method === "PATCH" ? archiveInput.safeParse(input) : null;
    if (method === "DELETE" || archive?.success) {
      const version = bundleVersion.safeParse(input);
      if (!version.success) return json({ error: "Requête invalide." }, 400);
      const query = archive?.success
        ? changes.update({ bundle_archived: archive.data.bundle_archived })
        : changes.delete();
      const result = await query.eq("id", version.data.id)
        .eq("updated_at", version.data.updated_at).select("*").maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) return json({ error: "Ce bundle a changé. Rechargez la liste avant de réessayer." }, 409);
      revalidateStorefrontTag("product-bundles");
      return json(method === "DELETE" ? { id: version.data.id } : result.data);
    }

    const edit = method === "PATCH";
    const version = edit ? editInput.safeParse(input) : null;
    const parsed = bundleInput.safeParse(version?.success ? version.data.bundle : input);
    if (!parsed.success || (edit && !version?.success)) {
      return json({ error: "Vérifiez le titre, le tarif et la sélection de 2 à 10 produits distincts." }, 400);
    }
    const bundle = parsed.data;
    const products = await db.from("products").select("id,is_active,price,price_mad").in("id", bundle.product_ids);
    if (products.error) throw products.error;
    if (bundle.is_active) {
      if (products.data.length !== bundle.product_ids.length || products.data.some((product) => product.is_active !== true)) {
        return json({ error: "Sélectionnez uniquement des produits actifs avant de publier ce bundle." }, 400);
      }
      const subtotal = products.data.reduce((sum, product) => sum + Math.round(Number(product.price_mad ?? product.price) * 100), 0);
      if (bundlePriceInCents(bundle, subtotal) === null) {
        return json({ error: "Le tarif du bundle doit être positif et inférieur ou égal au total des produits." }, 400);
      }
    }
    const result = await (version?.success
      ? changes.update(bundle)
        .eq("id", version.data.id).eq("updated_at", version.data.updated_at)
      : changes.insert(bundle)).select("*").maybeSingle();
    if (result.error) throw result.error;
    if (!result.data) return json({ error: "Ce bundle a changé. Rechargez la liste avant de réessayer." }, 409);
    revalidateStorefrontTag("product-bundles");
    return json(result.data, edit ? 200 : 201);
  } catch (error) {
    return bundleError(error);
  }
}

export function POST(req: NextRequest) { return mutate(req, "POST"); }
export function PATCH(req: NextRequest) { return mutate(req, "PATCH"); }
export function DELETE(req: NextRequest) { return mutate(req, "DELETE"); }
