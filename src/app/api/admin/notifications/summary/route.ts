import { NextRequest, NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { readWhatsAppNotifications } from "@/lib/admin-whatsapp-notifications";
import { checkDb, whatsappDb } from "@/lib/whatsapp-server";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) {
    auth.response.headers.set("Cache-Control", headers["Cache-Control"]);
    return auth.response;
  }

  const canReadOrders = auth.isSuperAdmin || auth.permissions.orders.view;
  const canReadReviews = auth.isSuperAdmin || auth.permissions.reviews.view;
  const canReadInbox = auth.isSuperAdmin || auth.permissions.whatsapp_support.view;

  try {
    const db = whatsappDb();
    const [orders, reviews, pending, whatsapp] = await Promise.all([
      canReadOrders ? db.from("orders")
        .select("id,customer_name,total_amount,total_mad,status,created_at")
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(12) : null,
      canReadReviews ? db.from("product_reviews")
        .select("id,author_name,rating,created_at").neq("is_active", false)
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(12) : null,
      canReadOrders ? db.from("orders")
        .select("id", { count: "exact", head: true }).eq("status", "pending") : null,
      readWhatsAppNotifications(canReadOrders, canReadInbox),
    ]);
    checkDb(orders?.error ?? null);
    checkDb(reviews?.error ?? null);
    checkDb(pending?.error ?? null);

    return NextResponse.json({
      orders: (orders?.data ?? []).map(({ id, customer_name, total_amount, total_mad, status, created_at }) => ({
        id, order_ref: id, customer_name, total_amount: total_amount ?? total_mad, status, created_at,
      })),
      reviews: reviews?.data ?? [],
      whatsapp,
      pendingOrders: pending?.count ?? 0,
    }, { headers });
  } catch (error) {
    console.error("Admin notification summary failed", error);
    return NextResponse.json({ error: "Notifications indisponibles." }, { status: 502, headers });
  }
}
