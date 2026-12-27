import { ADMIN_ORDERS_PATH, ADMIN_REVIEWS_PATH } from "@/lib/admin-config";
import type { CODOrder } from "@/lib/cod-service";
import type { ProductReview } from "@/lib/reviews-service";

export type AdminNotificationType = "order" | "review" | "whatsapp";

export interface AdminNotificationItem {
  id: string;
  type: AdminNotificationType;
  summary: string;
  meta: string;
  preview?: string;
  createdAt: string;
  href: string;
  isRead: boolean;
  readAt?: string | null;
}

export interface AdminNotificationSummary {
  orders: {
    id: string;
    order_ref: string;
    customer_name: string;
    total_amount: number;
    status: string;
    created_at: string;
  }[];
  reviews: { id: string; author_name: string; rating: number; created_at: string }[];
  whatsapp: { items: AdminNotificationItem[]; unread: number };
  pendingOrders: number;
  reads: { notification_id: string; is_read: boolean; read_at: string }[];
}

export function mapOrderToNotification(
  raw: Partial<Pick<CODOrder, "id" | "totalMad" | "customerCity" | "customerName" | "createdAt">> & Record<string, unknown>,
  readIds: Set<string>
): AdminNotificationItem {
  const orderId = String(raw.id || "");
  const totalMad = Number(raw.totalMad ?? raw.total_amount ?? raw.total_mad ?? 0);
  const city = String(raw.customerCity ?? raw.customer_city ?? "").trim();
  const customerName = String(
    raw.customerName ?? raw.customer_name ?? ""
  ).trim();
  const createdAt = String(
    raw.createdAt ?? raw.created_at ?? new Date().toISOString()
  );

  const notifId = `order:${orderId}`;
  const citySuffix = city && city !== "-" ? ` — ${city}` : "";

  return {
    id: notifId,
    type: "order",
    summary: `Nouvelle commande COD • ${totalMad} MAD${citySuffix}`,
    meta: customerName ? `${customerName} • #${orderId}` : `#${orderId}`,
    preview: [customerName || `#${orderId}`, `${totalMad} MAD`, city !== "-" && city].filter(Boolean).join(" · "),
    createdAt,
    href: ADMIN_ORDERS_PATH,
    isRead: readIds.has(notifId),
  };
}

export function mapReviewToNotification(
  raw: Partial<ProductReview> & Record<string, unknown>,
  readIds: Set<string>
): AdminNotificationItem {
  const reviewId = String(raw.id || "");
  const authorName = String(
    raw.author_name ?? raw.authorName ?? "Parent"
  ).trim();
  const rating = Math.max(1, Math.min(5, Number(raw.rating ?? 5) || 5));
  const createdAt = String(
    raw.created_at ?? raw.createdAt ?? new Date().toISOString()
  );

  const notifId = `review:${reviewId}`;

  return {
    id: notifId,
    type: "review",
    summary: "Nouvel avis client soumis",
    meta: `${authorName} • ${rating}/5 ★`,
    preview: `${authorName} · ${rating}/5`,
    createdAt,
    href: ADMIN_REVIEWS_PATH,
    isRead: readIds.has(notifId),
  };
}

export function formatNotificationTime(
  isoDate: string,
  nowMs: number,
  locale: "fr" | "ar",
): string {
  const timestamp = Date.parse(isoDate);
  if (!Number.isFinite(timestamp)) return "";
  const diffMinutes = Math.floor(Math.max(0, nowMs - timestamp) / 60_000);
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
  if (diffMinutes < 60) return relative.format(-diffMinutes, "minute");
  if (diffMinutes < 1440) return relative.format(-Math.floor(diffMinutes / 60), "hour");
  if (diffMinutes < 10080) return relative.format(-Math.floor(diffMinutes / 1440), "day");
  return new Intl.DateTimeFormat(locale, { day: "2-digit", month: "short" }).format(timestamp);
}
