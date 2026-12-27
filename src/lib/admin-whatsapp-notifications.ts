import { ADMIN_ORDERS_PATH, ADMIN_WHATSAPP_INBOX_PATH } from "@/lib/admin-config";
import type { AdminNotificationItem } from "@/lib/admin-notifications";
import { checkDb, whatsappDb } from "@/lib/whatsapp-server";

export async function readWhatsAppNotifications(orders: boolean, inbox: boolean) {
  if (!orders && !inbox) return { items: [], unread: 0 };

  const db = whatsappDb();
  const list = db.from("admin_notifications")
    .select("id,title,phone,order_id,message,created_at,is_read,read_at,conversation_id")
    .order("is_read").order("created_at", { ascending: false }).limit(18);
  const count = db.from("admin_notifications").select("id", { count: "exact", head: true }).eq("is_read", false);
  const [result, unread] = await Promise.all(orders && inbox ? [list, count]
    : inbox ? [list.eq("type", "whatsapp_handoff"), count.eq("type", "whatsapp_handoff")]
    : [list.neq("type", "whatsapp_handoff"), count.neq("type", "whatsapp_handoff")]);
  checkDb(result.error);
  checkDb(unread.error);
  const items: AdminNotificationItem[] = (result.data ?? []).map((row) => ({
    id: `whatsapp:${row.id}`, type: "whatsapp",
    summary: row.title, meta: [row.phone, row.order_id && `#${row.order_id}`, row.message].filter(Boolean).join(" · "),
    preview: [row.message || row.title, row.phone].filter(Boolean).join(" · "),
    createdAt: row.created_at, isRead: row.is_read, readAt: row.read_at,
    href: row.conversation_id
      ? `${ADMIN_WHATSAPP_INBOX_PATH}?conversation=${encodeURIComponent(row.conversation_id)}`
      : row.order_id ? `${ADMIN_ORDERS_PATH}?orderId=${encodeURIComponent(row.order_id)}` : ADMIN_ORDERS_PATH,
  }));
  return { items, unread: unread.count ?? 0 };
}
