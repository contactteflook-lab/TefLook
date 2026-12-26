import { NextResponse, type NextRequest } from "next/server";
import type { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import type { LayoutDraft, ProductLayout } from "@/lib/product-layout";
import { publicBody, PublicRequestError } from "@/lib/public-request";

export const dynamic = "force-dynamic";

type Db = ReturnType<typeof createServiceRoleSupabaseClient>;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function adminLayout(request: NextRequest, action: (db: Db, id: string, editable: boolean) => Promise<Response>) {
  const { requireAdminApiAuth, createServiceRoleSupabaseClient } = await import("@/lib/admin-auth-server");
  const auth = await requireAdminApiAuth(request);
  if (!auth.authorized) {
    auth.response.headers.set("Cache-Control", "no-store");
    return auth.response;
  }
  const write = request.method !== "GET";
  const permissions = auth.permissions.products;
  if (!auth.isSuperAdmin && (!permissions.view || (write && !permissions.edit))) {
    return json({ error: "Accès refusé." }, 403);
  }
  const origin = request.headers.get("origin");
  if (write && ((origin && origin !== request.nextUrl.origin) || request.headers.get("sec-fetch-site") === "cross-site")) {
    return json({ error: "Origine invalide." }, 403);
  }
  const id = request.nextUrl.searchParams.get("id")?.trim();
  if (!id || id.length > 200) return json({ error: "Produit invalide." }, 400);

  try {
    return await action(createServiceRoleSupabaseClient(), id, auth.isSuperAdmin || permissions.edit);
  } catch (error) {
    if (error instanceof PublicRequestError) return json({ error: error.fr }, error.status);
    console.error("Product layout administration", error);
    return json({ error: "Builder indisponible. Vérifiez la migration Supabase." }, 503);
  }
}

async function readProduct(db: Db, id: string) {
  const { data, error } = await db.from("products")
    .select("id,handle,slug,sku,stock_quantity,in_stock,old_price_mad,compare_at_price_mad,compare_at_price,old_price,page_layout_published")
    .eq("id", id).maybeSingle();
  if (error && error.code !== "22P02") throw error;
  return data;
}

async function readDraft(db: Db, id: string) {
  const { data, error } = await db.from("product_page_drafts")
    .select("draft,revision,published_revision").eq("product_id", id)
    .maybeSingle<{ draft: LayoutDraft; revision: number; published_revision: number | null }>();
  if (error) throw error;
  return data;
}

export function GET(request: NextRequest) {
  return adminLayout(request, async (db, id, editable) => {
    const row = await readProduct(db, id);
    if (!row) return json({ error: "Produit introuvable." }, 404);
    const state = await readDraft(db, String(row.id));
    const compare = row.old_price_mad ?? row.compare_at_price_mad ?? row.compare_at_price ?? row.old_price;
    return json({
      editable,
      draft: state?.draft ?? (row.page_layout_published ? { layout: row.page_layout_published, product: {} } : null),
      revision: state?.revision ?? 0,
      publishedRevision: state?.published_revision ?? null,
      inStock: row.in_stock !== false,
      product: {
        slug: row.handle || row.slug || String(row.id), sku: row.sku ?? "",
        stock: row.stock_quantity ?? (row.in_stock === false ? 0 : 25),
        comparePrice: compare == null ? null : Number(compare),
      },
    });
  });
}

async function sanitizeLayout(layout: ProductLayout): Promise<ProductLayout> {
  if (!layout.sections.some(({ type }) => type === "rich")) return layout;
  const { sanitizeResearchHtml } = await import("@/lib/research-html");
  return {
    ...layout,
    sections: layout.sections.map((section) => section.type === "rich" ? {
      ...section,
      body: { fr: sanitizeResearchHtml(section.body.fr), ar: sanitizeResearchHtml(section.body.ar) },
    } : section),
  };
}

export function PUT(request: NextRequest) {
  return adminLayout(request, async (db, id) => {
    const body = await publicBody(request, 512 * 1024, (response) => response.json());
    const { productLayoutActionSchema, productLayoutSchema } = await import("@/lib/product-layout-validation");
    const parsed = productLayoutActionSchema.safeParse(body);
    if (!parsed.success) return json({ error: parsed.error.issues[0]?.message || "Réglages invalides." }, 400);
    const input = parsed.data;
    let draft: LayoutDraft;
    if (input.action === "duplicate") {
      const source = await readProduct(db, input.sourceId);
      if (!source) return json({ error: "Produit source introuvable." }, 404);
      if (String(source.id) === id) return json({ error: "Choisissez un autre produit." }, 400);
      const state = await readDraft(db, String(source.id));
      const layout = productLayoutSchema.safeParse(state?.draft.layout ?? source.page_layout_published);
      if (!layout.success) return json({ error: "Ce produit ne possède aucune mise en page compatible." }, 404);
      draft = { layout: { ...layout.data, seo: input.seo }, product: input.product };
    } else {
      draft = input.draft;
    }
    draft.layout = await sanitizeLayout(draft.layout);
    if (!productLayoutSchema.safeParse(draft.layout).success) {
      return json({ error: "Le contenu HTML formaté dépasse la taille autorisée." }, 400);
    }
    const publish = input.action === "publish";
    const { data, error } = await db.rpc("save_product_page_layout", {
      product_key: id, expected_revision: input.revision, next_draft: draft, publish,
    });
    if (error?.code === "40001") return json({ error: "Le brouillon a changé. Rechargez le produit avant de réessayer." }, 409);
    if (error?.code === "23505") return json({ error: "Cette adresse produit est déjà utilisée." }, 409);
    if (error?.code === "P0002" || error?.code === "22P02") return json({ error: "Produit introuvable." }, 404);
    if (error) throw error;

    if (publish) {
      const { revalidatePath } = await import("next/cache");
      const { CACHE_TAGS, revalidateStorefrontTag } = await import("@/lib/storefront-cache");
      revalidateStorefrontTag(CACHE_TAGS.products);
      revalidatePath("/product/[handle]", "page");
      revalidatePath("/product/[handle]/ar", "page");
    }

    return json({ draft: data.draft, revision: data.revision, publishedRevision: data.published_revision });
  });
}
