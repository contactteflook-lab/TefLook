import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/review-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const rawCode = typeof body?.code === "string" ? body.code : "";
    const code = rawCode.trim().toUpperCase().replace(/\s+/g, "");
    const subtotalMad = Math.max(0, Number(body?.subtotalMad || 0));

    if (!code) {
      return NextResponse.json(
        { valid: false, error: "Veuillez saisir un code promo." },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdmin();
    const { data: coupon, error } = await supabase
      .from("coupons")
      .select("*")
      .eq("code", code)
      .maybeSingle();

    if (error) {
      return NextResponse.json(
        { valid: false, error: "Impossible de vérifier le code promo." },
        { status: 500 }
      );
    }

    if (!coupon || !coupon.is_active) {
      return NextResponse.json(
        { valid: false, error: "Code promo invalide ou inactif." },
        { status: 404 }
      );
    }

    if (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) {
      return NextResponse.json(
        { valid: false, error: "Ce code promo a expiré." },
        { status: 400 }
      );
    }

    if (
      coupon.usage_limit !== null &&
      coupon.usage_limit !== undefined &&
      Number(coupon.used_count || 0) >= Number(coupon.usage_limit)
    ) {
      return NextResponse.json(
        { valid: false, error: "Ce code promo a atteint sa limite d'utilisation." },
        { status: 400 }
      );
    }

    const minOrder = Number(coupon.min_order_amount || 0);
    if (subtotalMad < minOrder) {
      return NextResponse.json(
        {
          valid: false,
          error: `Commande minimum requise : ${minOrder} MAD.`,
        },
        { status: 400 }
      );
    }

    const discountValue = Number(coupon.discount_value || 0);
    const rawDiscount =
      coupon.discount_type === "percentage"
        ? (subtotalMad * discountValue) / 100
        : discountValue;
    const discountMad = Math.min(subtotalMad, Math.round(rawDiscount * 100) / 100);
    const finalSubtotalMad = Math.max(0, Math.round((subtotalMad - discountMad) * 100) / 100);

    return NextResponse.json({
      valid: true,
      coupon: {
        id: coupon.id,
        code: coupon.code,
        discount_type: coupon.discount_type,
        discount_value: discountValue,
        min_order_amount: minOrder,
      },
      discountMad,
      finalSubtotalMad,
    });
  } catch (err) {
    console.error("POST /api/coupons/validate exception:", err);
    return NextResponse.json(
      { valid: false, error: "Erreur lors de la validation du code promo." },
      { status: 500 }
    );
  }
}
