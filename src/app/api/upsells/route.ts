import { NextRequest, NextResponse } from "next/server";
import { revalidatePath, unstable_cache } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { ADMIN_UPSELLS_PATH } from "@/lib/admin-config";
import { normalizeProductImages } from "@/lib/cod-service";
import {
  computeUpsellPricing,
  type StorefrontUpsellOffer,
  type UpsellDiscountType,
  type UpsellOffer,
  type UpsellOfferedProductSummary,
  type UpsellOfferType,
  type UpsellTriggerMode,
} from "@/lib/upsells";
import {
  CACHE_TAGS,
  PUBLIC_CACHE_HEADERS,
  STOREFRONT_REVALIDATE_SECONDS,
  revalidateAllCatalogPaths,
  revalidateStorefrontTag,
} from "@/lib/storefront-cache";

export const runtime = "nodejs";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ivyavsllykqiimnkteon.supabase.co";
const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "sb_publishable_IkjoHS4mwYG9qEXkBWy8Xg_jw3TI_AF";

function getReadClient() {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return createServiceRoleSupabaseClient();
  }
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getWriteClient(req: NextRequest) {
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

function normalizeOfferType(val: unknown): UpsellOfferType {
  if (val === "product_bundle" || val === "cart_cross_sell" || val === "post_purchase_cod") {
    return val;
  }
  return "cart_cross_sell";
}

function normalizeTriggerMode(val: unknown): UpsellTriggerMode {
  if (val === "all_products" || val === "specific_products" || val === "min_cart_amount") {
    return val;
  }
  return "all_products";
}

function normalizeDiscountType(val: unknown): UpsellDiscountType {
  if (val === "none" || val === "percentage" || val === "fixed_mad") {
    return val;
  }
  return "none";
}

function mapProductSummary(row: Record<string, any>): UpsellOfferedProductSummary {
  const images = normalizeProductImages(row);
  return {
    id: String(row.id),
    handle: String(row.handle || row.slug || row.id),
    title: String(row.title || row.name || "Produit TefLook"),
    title_ar: typeof row.title_ar === "string" ? row.title_ar : undefined,
    priceMad: Number(row.price_mad ?? row.price ?? 0) || 0,
    oldPriceMad:
      row.old_price_mad != null
        ? Number(row.old_price_mad)
        : row.compare_at_price != null
        ? Number(row.compare_at_price)
        : row.old_price != null
        ? Number(row.old_price)
        : undefined,
    imageUrl: images[0] || "",
    sku: typeof row.sku === "string" ? row.sku : undefined,
    inStock:
      row.is_active !== false &&
      row.in_stock !== false &&
      (row.stock_quantity == null || Number(row.stock_quantity) > 0),
  };
}

function mapStorefrontUpsellOffer(
  row: Record<string, any>,
  productsById: Map<string, UpsellOfferedProductSummary>
): StorefrontUpsellOffer {
  const offeredId = String(row.offered_product_id || "");
  const productSummary = productsById.get(offeredId) || null;
  return {
    id: String(row.id),
    title: String(row.title || ""),
    title_ar: typeof row.title_ar === "string" ? row.title_ar : "",
    subtitle: typeof row.subtitle === "string" ? row.subtitle : "",
    subtitle_ar: typeof row.subtitle_ar === "string" ? row.subtitle_ar : "",
    offer_type: normalizeOfferType(row.offer_type),
    trigger_mode: normalizeTriggerMode(row.trigger_mode),
    trigger_product_ids: Array.isArray(row.trigger_product_ids)
      ? row.trigger_product_ids.map((id: unknown) => String(id)).filter(Boolean)
      : [],
    min_cart_amount: Math.max(0, Number(row.min_cart_amount) || 0),
    offered_product_id: offeredId,
    discount_type: normalizeDiscountType(row.discount_type),
    discount_value: Math.max(0, Number(row.discount_value) || 0),
    badge_text: typeof row.badge_text === "string" ? row.badge_text : "",
    priority: Math.max(1, Math.round(Number(row.priority) || 1)),
    is_active: row.is_active !== false,
    offered_product: productSummary,
  };
}

function mapRowToUpsellOffer(
  row: Record<string, any>,
  productsById: Map<string, UpsellOfferedProductSummary>,
): UpsellOffer {
  const offer = mapStorefrontUpsellOffer(row, productsById);
  const conversions = Math.max(0, Number(row.conversions_count) || 0);
  const pricing = computeUpsellPricing(
    offer.offered_product?.priceMad || 0,
    offer.discount_type,
    Number(row.discount_value) || 0,
  );
  const storedRevenue = Number(row.revenue_generated_mad);
  return {
    ...offer,
    conversions_count: conversions,
    revenue_generated_mad: Number.isFinite(storedRevenue) && storedRevenue > 0
      ? storedRevenue
      : Math.round(conversions * pricing.finalPriceMad * 100) / 100,
    created_at: String(row.created_at || new Date().toISOString()),
  };
}

function revalidateUpsellPaths() {
  try {
    revalidateStorefrontTag(CACHE_TAGS.upsells);
    revalidateAllCatalogPaths();
    revalidatePath(ADMIN_UPSELLS_PATH);
  } catch {}
}

const PUBLIC_UPSELL_PRODUCT_COLUMNS =
  "id, handle, slug, title, name, title_ar, price, price_mad, old_price_mad, compare_at_price, old_price, images, image, image_url, in_stock, is_active, stock_quantity";
const LEAN_UPSELL_PRODUCT_COLUMNS = `${PUBLIC_UPSELL_PRODUCT_COLUMNS}, sku`;

const getCachedPublicUpsells = unstable_cache(
  async (): Promise<{ offers: StorefrontUpsellOffer[]; needsMigration: boolean }> => {
    const client = createClient(
      supabaseUrl,
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || supabaseAnonKey,
      { auth: { persistSession: false, autoRefreshToken: false } }
    );

    const [offersRes, productsRes] = await Promise.all([
      client
        .from("upsell_offers")
        .select("id,title,title_ar,subtitle,subtitle_ar,offer_type,trigger_mode,trigger_product_ids,min_cart_amount,offered_product_id,discount_type,discount_value,badge_text,priority,is_active")
        .eq("is_active", true)
        .order("priority", { ascending: true })
        .order("created_at", { ascending: false }),
      client.from("products").select(PUBLIC_UPSELL_PRODUCT_COLUMNS).eq("is_active", true),
    ]);

    if (offersRes.error) {
      return {
        offers: [],
        needsMigration: isMissingTableError(offersRes.error),
      };
    }

    const productsById = new Map<string, UpsellOfferedProductSummary>();
    if (!productsRes.error && Array.isArray(productsRes.data)) {
      for (const row of productsRes.data) {
        const summary = mapProductSummary(row as Record<string, any>);
        productsById.set(summary.id, summary);
      }
    }

    const mapped = (offersRes.data || [])
      .filter((row) => row.is_active !== false)
      .map((row) => mapStorefrontUpsellOffer(row, productsById))
      .filter((offer) => offer.offered_product);

    return { offers: mapped, needsMigration: false };
  },
  ["public-upsells-v2"],
  {
    revalidate: STOREFRONT_REVALIDATE_SECONDS,
    tags: [CACHE_TAGS.upsells, CACHE_TAGS.products],
  }
);

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const includeInactive = url.searchParams.get("includeInactive") === "true";
    const offerType = url.searchParams.get("offerType")?.trim() || "";

    const adminRead = url.searchParams.has("includeInactive");
    if (adminRead) {
      const auth = await requireAdminApiAuth(req);
      if (!auth.authorized) return auth.response;
    }

    if (!adminRead) {
      const cached = await getCachedPublicUpsells();
      const filteredOffers =
        offerType === "product_bundle" ||
        offerType === "cart_cross_sell" ||
        offerType === "post_purchase_cod"
          ? cached.offers.filter((o) => o.offer_type === offerType)
          : cached.offers;
      return NextResponse.json(
        { offers: filteredOffers, needsMigration: cached.needsMigration },
        { headers: PUBLIC_CACHE_HEADERS }
      );
    }

    const readClient = getReadClient();
    let query = readClient
      .from("upsell_offers")
      .select("*")
      .order("priority", { ascending: true })
      .order("created_at", { ascending: false });

    if (!includeInactive) query = query.eq("is_active", true);
    if (
      offerType === "product_bundle" ||
      offerType === "cart_cross_sell" ||
      offerType === "post_purchase_cod"
    ) {
      query = query.eq("offer_type", offerType);
    }

    const [offersRes, productsRes] = await Promise.all([
      query,
      readClient.from("products").select(LEAN_UPSELL_PRODUCT_COLUMNS),
    ]);

    if (offersRes.error) {
      if (isMissingTableError(offersRes.error)) {
        return NextResponse.json(
          { offers: [], needsMigration: true },
          { headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: offersRes.error.message, offers: [] },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const productsById = new Map<string, UpsellOfferedProductSummary>();
    if (!productsRes.error && Array.isArray(productsRes.data)) {
      for (const row of productsRes.data) {
        const summary = mapProductSummary(row as Record<string, any>);
        productsById.set(summary.id, summary);
      }
    }

    const mapped = (offersRes.data || [])
      .map((row) => mapRowToUpsellOffer(row as Record<string, any>, productsById));

    return NextResponse.json(
      { offers: mapped, needsMigration: false },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("[GET /api/upsells] error:", err);
    return NextResponse.json(
      { error: "Erreur lors du chargement des offres upsell.", offers: [] },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  const canEdit =
    auth.isSuperAdmin ||
    auth.permissions.products.edit ||
    auth.permissions.orders.edit;
  if (!canEdit) {
    return NextResponse.json(
      { error: "Permissions insuffisantes pour créer une offre upsell." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = await req.json();
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    const offeredProductId =
      typeof body?.offered_product_id === "string"
        ? body.offered_product_id.trim()
        : "";

    if (!title || !offeredProductId) {
      return NextResponse.json(
        { error: "Le titre de l'offre et le produit proposé sont obligatoires." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const triggerMode = normalizeTriggerMode(body?.trigger_mode);
    const triggerProductIds =
      triggerMode === "specific_products" && Array.isArray(body?.trigger_product_ids)
        ? Array.from(
            new Set(
              body.trigger_product_ids
                .map((id: unknown) => (typeof id === "string" ? id.trim() : ""))
                .filter(Boolean)
            )
          )
        : [];

    if (triggerMode === "specific_products" && triggerProductIds.length === 0) {
      return NextResponse.json(
        { error: "Sélectionnez au moins un produit déclencheur." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const payload = {
      title,
      title_ar: typeof body?.title_ar === "string" ? body.title_ar.trim() : "",
      subtitle: typeof body?.subtitle === "string" ? body.subtitle.trim() : "",
      subtitle_ar:
        typeof body?.subtitle_ar === "string" ? body.subtitle_ar.trim() : "",
      offer_type: normalizeOfferType(body?.offer_type),
      trigger_mode: triggerMode,
      trigger_product_ids: triggerProductIds,
      min_cart_amount:
        triggerMode === "min_cart_amount"
          ? Math.max(0, Number(body?.min_cart_amount) || 0)
          : 0,
      offered_product_id: offeredProductId,
      discount_type: normalizeDiscountType(body?.discount_type),
      discount_value: Math.max(0, Number(body?.discount_value) || 0),
      badge_text: typeof body?.badge_text === "string" ? body.badge_text.trim() : "",
      priority: Math.max(1, Math.round(Number(body?.priority) || 1)),
      is_active: body?.is_active !== false,
      updated_at: new Date().toISOString(),
    };

    const writeClient = getWriteClient(req);
    const { data, error } = await writeClient
      .from("upsell_offers")
      .insert([payload])
      .select("*")
      .single();

    if (error) {
      return NextResponse.json(
        { error: error.message, needsMigration: isMissingTableError(error) },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const { data: prodRow } = await writeClient
      .from("products")
      .select("*")
      .eq("id", offeredProductId)
      .maybeSingle();

    const productsById = new Map<string, UpsellOfferedProductSummary>();
    if (prodRow) {
      const summary = mapProductSummary(prodRow as Record<string, any>);
      productsById.set(summary.id, summary);
    }

    revalidateUpsellPaths();
    return NextResponse.json(
      {
        success: true,
        offer: mapRowToUpsellOffer(data as Record<string, any>, productsById),
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("[POST /api/upsells] error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la création de l'offre upsell." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  const canEdit =
    auth.isSuperAdmin ||
    auth.permissions.products.edit ||
    auth.permissions.orders.edit;
  if (!canEdit) {
    return NextResponse.json(
      { error: "Permissions insuffisantes pour modifier une offre upsell." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = await req.json();
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json(
        { error: "Identifiant d'offre requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (typeof body?.title === "string") {
      if (!body.title.trim()) {
        return NextResponse.json(
          { error: "Le titre ne peut pas être vide." },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      updates.title = body.title.trim();
    }
    if (typeof body?.title_ar === "string") updates.title_ar = body.title_ar.trim();
    if (typeof body?.subtitle === "string") updates.subtitle = body.subtitle.trim();
    if (typeof body?.subtitle_ar === "string")
      updates.subtitle_ar = body.subtitle_ar.trim();
    if (body?.offer_type !== undefined)
      updates.offer_type = normalizeOfferType(body.offer_type);
    if (body?.trigger_mode !== undefined) {
      const mode = normalizeTriggerMode(body.trigger_mode);
      updates.trigger_mode = mode;
      if (mode !== "specific_products") updates.trigger_product_ids = [];
      if (mode !== "min_cart_amount") updates.min_cart_amount = 0;
    }
    if (Array.isArray(body?.trigger_product_ids)) {
      updates.trigger_product_ids = Array.from(
        new Set(
          body.trigger_product_ids
            .map((pid: unknown) => (typeof pid === "string" ? pid.trim() : ""))
            .filter(Boolean)
        )
      );
    }
    if (body?.min_cart_amount !== undefined) {
      updates.min_cart_amount = Math.max(0, Number(body.min_cart_amount) || 0);
    }
    if (typeof body?.offered_product_id === "string" && body.offered_product_id.trim()) {
      updates.offered_product_id = body.offered_product_id.trim();
    }
    if (body?.discount_type !== undefined) {
      updates.discount_type = normalizeDiscountType(body.discount_type);
    }
    if (body?.discount_value !== undefined) {
      updates.discount_value = Math.max(0, Number(body.discount_value) || 0);
    }
    if (typeof body?.badge_text === "string") updates.badge_text = body.badge_text.trim();
    if (body?.priority !== undefined) {
      updates.priority = Math.max(1, Math.round(Number(body.priority) || 1));
    }
    if (typeof body?.is_active === "boolean") {
      updates.is_active = body.is_active;
    }

    const writeClient = getWriteClient(req);
    const { data, error } = await writeClient
      .from("upsell_offers")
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

    const offeredId = String(data.offered_product_id || "");
    const productsById = new Map<string, UpsellOfferedProductSummary>();
    if (offeredId) {
      const { data: prodRow } = await writeClient
        .from("products")
        .select("*")
        .eq("id", offeredId)
        .maybeSingle();
      if (prodRow) {
        const summary = mapProductSummary(prodRow as Record<string, any>);
        productsById.set(summary.id, summary);
      }
    }

    revalidateUpsellPaths();
    return NextResponse.json(
      {
        success: true,
        offer: mapRowToUpsellOffer(data as Record<string, any>, productsById),
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("[PATCH /api/upsells] error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour de l'offre." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  const canDelete =
    auth.isSuperAdmin ||
    auth.permissions.products.delete ||
    auth.permissions.orders.delete;
  if (!canDelete) {
    return NextResponse.json(
      { error: "Permissions insuffisantes pour supprimer une offre upsell." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const id = new URL(req.url).searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json(
        { error: "Identifiant d'offre requis." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const writeClient = getWriteClient(req);
    const { error } = await writeClient.from("upsell_offers").delete().eq("id", id);

    if (error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    revalidateUpsellPaths();
    return NextResponse.json({ success: true, id }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[DELETE /api/upsells] error:", err);
    return NextResponse.json(
      { error: "Erreur lors de la suppression de l'offre." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
