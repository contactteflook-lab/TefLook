import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { publicBody, PublicRequestError } from "@/lib/public-request";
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

    const notificationIds = [
      ...(orders?.data ?? []).map(({ id }) => 'order:' + id),
      ...(reviews?.data ?? []).map(({ id }) => 'review:' + id),
    ];
    const reads = notificationIds.length ? await db.from("admin_notification_reads")
      .select("notification_id,is_read,read_at").eq("user_id", auth.userId).in("notification_id", notificationIds) : null;
    checkDb(reads?.error ?? null);

    return NextResponse.json({
      reads: reads?.data ?? [],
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

const readInput = z.object({
  ids: z.array(z.string().regex(/^(order|review):[\p{L}\p{N}_.:-]{1,128}$/u)).min(1).max(64),
}).strict();

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (req.headers.get("sec-fetch-site") === "cross-site" ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return NextResponse.json({ error: "Requête non autorisée." }, { status: 403, headers });
  }

  try {
    const parsed = readInput.safeParse(await publicBody(req, 12_000, (request) => request.json()));
    if (!parsed.success) return NextResponse.json({ error: "Requête invalide." }, { status: 400, headers });
    const ids = [...new Set(parsed.data.ids)];
    const orders = ids.filter((id) => id.startsWith("order:")).map((id) => id.slice(6));
    const reviews = ids.filter((id) => id.startsWith("review:")).map((id) => id.slice(7));
    if (!auth.isSuperAdmin && ((orders.length && !auth.permissions.orders.view) ||
      (reviews.length && !auth.permissions.reviews.view))) {
      return NextResponse.json({ error: "Accès refusé." }, { status: 403, headers });
    }

    const db = whatsappDb();
    const [orderRows, reviewRows] = await Promise.all([
      orders.length ? db.from("orders").select("id").in("id", orders) : null,
      reviews.length ? db.from("product_reviews").select("id").in("id", reviews).neq("is_active", false) : null,
    ]);
    checkDb(orderRows?.error ?? null);
    checkDb(reviewRows?.error ?? null);
    const existingIds = [
      ...(orderRows?.data ?? []).map(({ id }) => 'order:' + id),
      ...(reviewRows?.data ?? []).map(({ id }) => 'review:' + id),
    ];
    if (existingIds.length) {
      const result = await db.from("admin_notification_reads").upsert(
        existingIds.map((notification_id) => ({ user_id: auth.userId, notification_id })),
        { onConflict: "user_id,notification_id", ignoreDuplicates: true },
      );
      checkDb(result.error);
    }
    return NextResponse.json({ success: true }, { headers });
  } catch (error) {
    if (error instanceof PublicRequestError) return NextResponse.json({ error: error.fr }, { status: error.status, headers });
    console.error("Admin notification acknowledgement failed", error);
    return NextResponse.json({ error: "Notifications indisponibles." }, { status: 502, headers });
  }
}
