import { NextRequest, NextResponse } from "next/server";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { computeUpsellPricing, type UpsellDiscountType } from "@/lib/upsells";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const offerId = typeof body?.offerId === "string" ? body.offerId.trim() : "";
    if (!offerId) {
      return NextResponse.json({ error: "offerId requis." }, { status: 400 });
    }

    const supabase = createServiceRoleSupabaseClient();
    const { data: offer, error: offerErr } = await supabase
      .from("upsell_offers")
      .select("*")
      .eq("id", offerId)
      .maybeSingle();

    if (offerErr || !offer) {
      return NextResponse.json({ error: "Offre introuvable." }, { status: 404 });
    }

    let unitRevenue = 0;
    if (offer.offered_product_id) {
      const { data: product } = await supabase
        .from("products")
        .select("price_mad, price")
        .eq("id", offer.offered_product_id)
        .maybeSingle();

      if (product) {
        const basePrice = Number(product.price_mad ?? product.price ?? 0) || 0;
        unitRevenue = computeUpsellPricing(
          basePrice,
          (offer.discount_type || "none") as UpsellDiscountType,
          Number(offer.discount_value) || 0
        ).finalPriceMad;
      }
    }

    const nextCount = Math.max(0, Number(offer.conversions_count) || 0) + 1;
    const prevRevenue = Number(offer.revenue_generated_mad) || 0;
    const nextRevenue = Math.round((prevRevenue + unitRevenue) * 100) / 100;

    await supabase
      .from("upsell_offers")
      .update({
        conversions_count: nextCount,
        revenue_generated_mad: nextRevenue,
        updated_at: new Date().toISOString(),
      })
      .eq("id", offerId);

    return NextResponse.json({
      success: true,
      conversions_count: nextCount,
      revenue_generated_mad: nextRevenue,
    });
  } catch (err) {
    console.error("[POST /api/upsells/track] error:", err);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}
