import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { ADMIN_ORDERS_PATH, ADMIN_UPSELLS_PATH } from "@/lib/admin-config";
import { normalizeProductImages } from "@/lib/cod-service";
import { computeUpsellPricing, type UpsellDiscountType } from "@/lib/upsells";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const orderId = typeof body?.orderId === "string" ? body.orderId.trim() : "";
    const offerId = typeof body?.offerId === "string" ? body.offerId.trim() : "";

    if (!orderId || !offerId) {
      return NextResponse.json(
        { error: "orderId et offerId sont obligatoires." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const supabase = createServiceRoleSupabaseClient();

    // 1. Fetch recently created order
    const { data: order, error: orderErr } = await supabase
      .from("orders")
      .select("*")
      .eq("id", orderId)
      .maybeSingle();

    if (orderErr || !order) {
      return NextResponse.json(
        { error: "Commande introuvable." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    // Security guard: allow 1-click post-checkout upsell only for fresh pending orders (<= 30 mins)
    const createdMs = new Date(order.created_at).getTime();
    if (
      order.status !== "pending" ||
      !Number.isFinite(createdMs) ||
      Date.now() - createdMs > 30 * 60 * 1000
    ) {
      return NextResponse.json(
        { error: "Cette offre post-commande a expiré." },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    // 2. Fetch active post-purchase offer
    const { data: offer, error: offerErr } = await supabase
      .from("upsell_offers")
      .select("*")
      .eq("id", offerId)
      .eq("is_active", true)
      .maybeSingle();

    if (offerErr || !offer) {
      return NextResponse.json(
        { error: "Offre upsell introuvable ou inactive." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    // 3. Fetch offered product server-side to prevent price spoofing
    const { data: product, error: prodErr } = await supabase
      .from("products")
      .select("*")
      .eq("id", offer.offered_product_id)
      .maybeSingle();

    if (prodErr || !product) {
      return NextResponse.json(
        { error: "Produit de l'offre introuvable." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const existingItems: any[] = Array.isArray(order.items) ? [...order.items] : [];
    const alreadyAdded = existingItems.some(
      (item) =>
        item?.upsellOfferId === offer.id || item?.productId === product.id
    );

    if (alreadyAdded) {
      return NextResponse.json(
        { error: "Ce produit fait déjà partie de votre commande." },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    const basePriceMad = Number(product.price_mad ?? product.price ?? 0) || 0;
    const pricing = computeUpsellPricing(
      basePriceMad,
      (offer.discount_type || "none") as UpsellDiscountType,
      Number(offer.discount_value) || 0
    );

    const productImages = normalizeProductImages(product);
    const addedItem = {
      productId: String(product.id),
      title: String(product.title || product.name || "Produit TefLook"),
      variantTitle: pricing.discountLabel
        ? `Offre Post-Commande (${pricing.discountLabel})`
        : "Offre Post-Commande",
      price: pricing.finalPriceMad,
      quantity: 1,
      imageUrl: productImages[0] || undefined,
      isUpsell: true,
      upsellOfferId: offer.id,
    };

    const nextItems = [...existingItems, addedItem];
    const currentTotal = Number(order.total_amount ?? order.total_mad ?? 0) || 0;
    const newTotalMad =
      Math.round((currentTotal + pricing.finalPriceMad) * 100) / 100;

    // 4. Update public.orders
    const guardUpdate = (update: Record<string, unknown>) => {
      const query = supabase.from("orders").update(update).eq("id", order.id)
        .eq("status", "pending").eq("items", JSON.stringify(order.items));
      return (order.whatsapp_status ? query.not("whatsapp_status", "in", "(awaiting_modification,awaiting_reconfirm)") : query)
        .select("id").maybeSingle();
    };
    if (["awaiting_modification", "awaiting_reconfirm"].includes(order.whatsapp_status)) {
      return NextResponse.json({ error: "Cette commande est en cours de modification." }, { status: 409, headers: NO_STORE_HEADERS });
    }
    let { data: updatedOrder, error: updateOrderErr } = await guardUpdate({
        items: nextItems,
        total_mad: newTotalMad,
        total_amount: newTotalMad,
    });

    if (
      updateOrderErr &&
      (updateOrderErr.code === "42703" || updateOrderErr.code === "PGRST204")
    ) {
      const retry = await guardUpdate({ items: nextItems, total_mad: newTotalMad });
      updatedOrder = retry.data;
      updateOrderErr = retry.error;
    }

    if (updateOrderErr) {
      return NextResponse.json(
        { error: `Impossible de mettre à jour la commande : ${updateOrderErr.message}` },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
    if (!updatedOrder) {
      return NextResponse.json({ error: "La commande a changé. Veuillez actualiser." }, { status: 409, headers: NO_STORE_HEADERS });
    }

    // 5. Increment offer conversions_count & revenue_generated_mad
    const nextConversions = Math.max(0, Number(offer.conversions_count) || 0) + 1;
    const nextRevenue =
      Math.round(
        ((Number(offer.revenue_generated_mad) || 0) + pricing.finalPriceMad) *
          100
      ) / 100;

    await supabase
      .from("upsell_offers")
      .update({
        conversions_count: nextConversions,
        revenue_generated_mad: nextRevenue,
        updated_at: new Date().toISOString(),
      })
      .eq("id", offer.id);

    try {
      revalidatePath(ADMIN_ORDERS_PATH);
      revalidatePath(ADMIN_UPSELLS_PATH);
    } catch {}

    return NextResponse.json(
      {
        success: true,
        addedItem,
        newTotalMad,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("[POST /api/orders/upsell] error:", err);
    return NextResponse.json(
      { error: "Erreur serveur lors de l'ajout de l'offre à votre commande." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
