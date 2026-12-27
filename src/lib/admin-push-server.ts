import * as webpush from "web-push";
import { createServiceRoleSupabaseClient, resolveAdminRoleAndPermissions } from "@/lib/admin-auth-server";
import { sendAdminFcmNotification } from "@/lib/admin-fcm-server";
import type { PermissionModuleKey } from "@/lib/admin-rbac";
import type { NotificationSound } from "@/lib/notification-sound-profile";

export type AdminPushEventType =
  | "orders"
  | "orders_cod"
  | "messages"
  | "whatsapp_inbound"
  | "reviews"
  | "stock";

type OrderPushEvent = "orders" | "orders_cod";

export type AdminPushPayload = ({
  eventType: OrderPushEvent;
  orderId: string;
} | {
  eventType: Exclude<AdminPushEventType, OrderPushEvent>;
}) & {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  icon?: string;
  badge?: string;
  vibrate?: number[];
  actions?: Array<{ action: string; title: string }>;
};

function cleanVapidEnvValue(raw?: string): string | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .replace(/\\n|\\r/g, "")
    .trim();
  return cleaned || null;
}

export function getVapidConfig(): {
  publicKey: string | null;
  privateKey: string | null;
  subject: string;
  configured: boolean;
} {
  const publicKey =
    cleanVapidEnvValue(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) ||
    cleanVapidEnvValue(process.env.VAPID_PUBLIC_KEY);
  const privateKey = cleanVapidEnvValue(process.env.VAPID_PRIVATE_KEY);
  const subject =
    cleanVapidEnvValue(process.env.VAPID_SUBJECT) || "mailto:akmahdi085@gmail.com";

  return {
    publicKey,
    privateKey,
    subject,
    configured: Boolean(publicKey && privateKey),
  };
}

const EVENT_COLUMN_MAP: Record<AdminPushEventType, string> = {
  orders: "notify_orders",
  orders_cod: "notify_orders",
  messages: "notify_messages",
  whatsapp_inbound: "notify_messages",
  reviews: "notify_reviews",
  stock: "notify_stock",
};

const eventPermission: Record<AdminPushEventType, PermissionModuleKey> = {
  orders: "orders",
  orders_cod: "orders",
  messages: "contact_messages",
  whatsapp_inbound: "whatsapp_support",
  reviews: "reviews",
  stock: "products",
};

export function normalizeWebPushEndpoint(value: string): string | null {
  if (value.length > 4096 || /[\\\s\u0000-\u001f\u007f]/.test(value) || !URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.protocol !== "https:" || url.port || url.username || url.password || url.hash ||
      url.pathname === "/") return null;
  const host = url.hostname;
  const allowed = ["fcm.googleapis.com", "android.googleapis.com", "updates.push.services.mozilla.com",
    "web.push.apple.com"].includes(host) ||
    /^[a-z0-9-]+\.(?:push\.apple\.com|notify\.windows\.com|wns\.windows\.com)$/.test(host);
  return allowed ? url.href : null;
}

export async function sendAdminPushNotification(
  payload: AdminPushPayload
): Promise<{ sent: number; failed: number }> {
  const sound: NotificationSound = "orderId" in payload
    ? { soundProfile: "order", orderId: payload.orderId }
    : {
      soundProfile: "default",
      ...(payload.eventType === "reviews" && payload.tag?.startsWith("review-")
        ? { notificationId: `review:${payload.tag.slice("review-".length)}` }
        : {}),
    };
  const [web, fcm] = await Promise.all([
    sendAdminWebPushNotification(payload, sound),
    sendAdminFcmNotification(payload, sound),
  ]);
  return { sent: web.sent + fcm.sent, failed: web.failed + fcm.failed };
}

async function sendAdminWebPushNotification(
  payload: AdminPushPayload,
  sound: NotificationSound
): Promise<{ sent: number; failed: number }> {
  const vapid = getVapidConfig();
  if (!vapid.configured || !vapid.publicKey || !vapid.privateKey) {
    console.warn("Admin push skipped: VAPID keys are missing", { eventType: payload.eventType });
    return { sent: 0, failed: 0 };
  }

  try {
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

    const supabaseAdmin = createServiceRoleSupabaseClient();
    const prefColumn = EVENT_COLUMN_MAP[payload.eventType];

    const { data: subs, error } = await supabaseAdmin
      .from("admin_push_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth, updated_at")
      .eq("is_enabled", true)
      .eq(prefColumn, true);

    if (error) {
      console.error("Admin push subscription query failed", {
        eventType: payload.eventType,
        code: error.code,
      });
      return { sent: 0, failed: 0 };
    }
    if (!subs.length) return { sent: 0, failed: 0 };

    const subscriptions = subs.flatMap((sub) => {
      const endpoint = normalizeWebPushEndpoint(sub.endpoint);
      return endpoint ? [{ ...sub, endpoint }] : [];
    });
    const staffIds = [...new Set(subscriptions.map((sub) => sub.user_id))];
    const activeStaffIds = new Set<string>();
    for (let offset = 0; offset < staffIds.length; offset += 10) {
      await Promise.all(staffIds.slice(offset, offset + 10).map(async (id) => {
        try {
          const { data, error } = await supabaseAdmin.auth.admin.getUserById(id);
          const user = data?.user;
          if (error || !user || user.id !== id || !user.email ||
              (user.banned_until && Date.parse(user.banned_until) > Date.now())) return;
          const identity = await resolveAdminRoleAndPermissions(id, user.email);
          if (identity?.authorized && (identity.isSuperAdmin ||
              identity.permissions[eventPermission[payload.eventType]].view)) activeStaffIds.add(id);
        } catch {
          console.warn("Admin push recipient lookup failed");
        }
      }));
    }

    const recipients = subscriptions.filter((sub) => activeStaffIds.has(sub.user_id));

    const targetUrl = payload.url || "https://teflook.com/tl-k9x4m-control-7v2p";
    const messageJson = JSON.stringify({
      title: payload.title,
      body: payload.body,
      icon: payload.icon || "https://teflook.com/logo-icon.png",
      badge: payload.badge || "https://teflook.com/logo-icon.png",
      url: targetUrl,
      data: { url: targetUrl, ...sound },
      tag: payload.tag || `teflook-${payload.eventType}`,
      vibrate: payload.vibrate || [200, 100, 200],
      actions: payload.actions || [{ action: "view", title: "Voir les détails" }],
    });

    let sent = 0;
    let failed = 0;

    await Promise.all(
      recipients.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            messageJson,
            { TTL: 24 * 60 * 60, timeout: 10_000, urgency: "high" }
          );
          sent += 1;
        } catch (err: unknown) {
          failed += 1;
          const statusCode =
            typeof err === "object" && err !== null && "statusCode" in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            const { error: cleanupError } = await supabaseAdmin
              .from("admin_push_subscriptions")
              .delete()
              .eq("id", sub.id)
              .eq("updated_at", sub.updated_at);
            if (cleanupError) {
              console.error("Admin push subscription cleanup failed", { code: cleanupError.code });
            }
          } else {
            console.warn("Admin push delivery failed", {
              eventType: payload.eventType,
              statusCode,
            });
          }
        }
      })
    );

    return { sent, failed };
  } catch (err) {
    console.error("Admin push dispatch failed", {
      eventType: payload.eventType,
      message: err instanceof Error ? err.message : "Unknown error",
    });
    return { sent: 0, failed: 0 };
  }
}

export async function sendTestPushToEndpoint(subscription: {
  endpoint: string;
  p256dh: string;
  auth: string;
}): Promise<{ ok: boolean; error?: string }> {
  const endpoint = normalizeWebPushEndpoint(subscription.endpoint);
  if (!endpoint) return { ok: false, error: "Service Web Push non autorisé." };
  const vapid = getVapidConfig();
  if (!vapid.configured || !vapid.publicKey || !vapid.privateKey) {
    return { ok: false, error: "Clés VAPID non configurées sur le serveur." };
  }

  try {
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    await webpush.sendNotification(
      {
        endpoint,
        keys: {
          p256dh: subscription.p256dh,
          auth: subscription.auth,
        },
      },
      JSON.stringify({
        title: "TefLook Admin · Test Push 🔔",
        body: "Les notifications Web Push en arrière-plan sont actives sur cet appareil !",
        url: "/tl-k9x4m-control-7v2p/settings",
        data: { soundProfile: "default" },
        tag: "teflook-push-test",
      }),
      { TTL: 60, timeout: 10_000 }
    );
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Échec de l'envoi test.",
    };
  }
}
