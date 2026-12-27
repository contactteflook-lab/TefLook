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
}

const READ_NOTIFICATIONS_STORAGE_KEY = "teflook_admin_read_notifications_v1";
const MAX_STORED_READ_IDS = 500;

export function getReadNotificationIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(READ_NOTIFICATIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((id): id is string => typeof id === "string" && id.length > 0);
    }
  } catch {}
  return [];
}

function saveReadNotificationIds(ids: string[]): string[] {
  const deduped = Array.from(new Set(ids)).slice(-MAX_STORED_READ_IDS);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        READ_NOTIFICATIONS_STORAGE_KEY,
        JSON.stringify(deduped)
      );
      window.dispatchEvent(
        new CustomEvent("teflook:notifications-read-updated", { detail: deduped })
      );
      if (typeof BroadcastChannel !== "undefined") {
        const bc = new BroadcastChannel("teflook_sync");
        bc.postMessage({ type: "notifications-read-updated", readIds: deduped });
        bc.close();
      }
    } catch {}
  }
  return deduped;
}

export function markNotificationRead(id: string): string[] {
  const existing = getReadNotificationIds();
  if (existing.includes(id)) return existing;
  return saveReadNotificationIds([...existing, id]);
}

export function markAllNotificationsRead(ids: string[]): string[] {
  const existing = getReadNotificationIds();
  return saveReadNotificationIds([...existing, ...ids]);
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

export function formatRelativeTimeFr(
  isoDate: string,
  nowMs: number = Date.now()
): string {
  const timestamp = Date.parse(isoDate);
  if (!Number.isFinite(timestamp)) return "Récemment";

  const diffSeconds = Math.max(0, Math.floor((nowMs - timestamp) / 1000));
  if (diffSeconds < 60) return "À l'instant";

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `il y a ${diffMinutes} min`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `il y a ${diffHours} h`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `il y a ${diffDays} j`;

  return new Date(timestamp).toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "short",
  });
}
