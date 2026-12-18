import { NextRequest, NextResponse } from "next/server";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { couponInput, invalidCoupon, priceCoupon, pricePublicCart } from "@/lib/public-checkout";
import { limitPublicRequests, publicBody, publicError, PublicRequestError, requestLocale } from "@/lib/public-request";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: NextRequest) {
  const limited = limitPublicRequests(req, "coupon-preview", 30);
  if (limited) return limited;
  const locale = requestLocale(req);
  try {
    const parsed = couponInput.safeParse(await publicBody(req, 32 * 1024, (body) => body.json()));
    if (!parsed.success) throw invalidCoupon;
    const db = createServiceRoleSupabaseClient();
    const { subtotal } = await pricePublicCart(db, parsed.data.items, locale);
    const { coupon, discount } = await priceCoupon(db, parsed.data.code, subtotal);
    return NextResponse.json({
      valid: true, coupon: { code: coupon?.code }, discountMad: discount / 100,
      finalSubtotalMad: (subtotal - discount) / 100,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof PublicRequestError) return publicError(error, locale);
    console.error("POST /api/coupons/validate failed", error);
    return publicError(new PublicRequestError(500,
      "Impossible de vérifier le code promo.", "تعذر التحقق من رمز الخصم.",
    ), locale);
  }
}
