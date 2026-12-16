import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { ADMIN_ORDERS_PATH, ADMIN_WHATSAPP_INBOX_PATH } from "@/lib/admin-config";
import { checkDb, whatsappDb } from "@/lib/whatsapp-server";

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  const orders = auth.isSuperAdmin || auth.permissions.orders.view;
  const inbox = auth.isSuperAdmin || auth.permissions.whatsapp_support.view;
  if (!orders && !inbox) return NextResponse.json({ items: [], unread: 0 });
  try {
    const db = whatsappDb();
    const list = db.from("admin_notifications").select("*")
      .order("is_read").order("created_at", { ascending: false }).limit(18);
    const count = db.from("admin_notifications").select("id", { count: "exact", head: true }).eq("is_read", false);
    const [result, unread] = await Promise.all(orders && inbox ? [list, count]
      : inbox ? [list.eq("type", "whatsapp_handoff"), count.eq("type", "whatsapp_handoff")]
      : [list.neq("type", "whatsapp_handoff"), count.neq("type", "whatsapp_handoff")]);
    checkDb(result.error);
    checkDb(unread.error);
    return NextResponse.json({
      items: result.data?.map((row) => ({
        id: `whatsapp:${row.id}`, type: "whatsapp",
        summary: row.title, meta: [row.phone, row.order_id && `#${row.order_id}`, row.message].filter(Boolean).join(" · "),
        preview: [row.message || row.title, row.phone].filter(Boolean).join(" · "),
        createdAt: row.created_at, isRead: row.is_read,
        href: row.conversation_id
          ? `${ADMIN_WHATSAPP_INBOX_PATH}?conversation=${encodeURIComponent(row.conversation_id)}`
          : row.order_id ? `${ADMIN_ORDERS_PATH}?orderId=${encodeURIComponent(row.order_id)}` : ADMIN_ORDERS_PATH,
      })) ?? [],
      unread: unread.count ?? 0,
    });
  } catch (error) {
    console.error("WhatsApp notifications read failed", error);
    return NextResponse.json({ error: "Notifications indisponibles." }, { status: 502 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  const orders = auth.isSuperAdmin || auth.permissions.orders.view;
  const inbox = auth.isSuperAdmin || auth.permissions.whatsapp_support.view;
  if (!orders && !inbox) return NextResponse.json({ error: "Permission insuffisante." }, { status: 403 });
  const parsed = z.object({ id: z.string().uuid().optional() }).strict()
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });

  try {
    const update = whatsappDb().from("admin_notifications").update({ is_read: true }).eq("is_read", false);
    if (parsed.data.id) update.eq("id", parsed.data.id);
    if (!orders) update.eq("type", "whatsapp_handoff");
    if (!inbox) update.neq("type", "whatsapp_handoff");
    checkDb((await update).error);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("WhatsApp notification acknowledgement failed", error);
    return NextResponse.json({ error: "Notifications indisponibles." }, { status: 502 });
  }
}
