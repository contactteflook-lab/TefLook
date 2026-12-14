import * as webpush from "web-push";
import { createServiceRoleSupabaseClient, isSuperAdminEmail } from "@/lib/admin-auth-server";
import { sendAdminFcmNotification } from "@/lib/admin-fcm-server";
import { normalizePermissions } from "@/lib/admin-rbac";

export type AdminPushEventType =
  | "orders"
  | "orders_cod"
  | "messages"
  | "whatsapp_inbound"
  | "reviews"
  | "stock";

export interface AdminPushPayload {
  eventType: AdminPushEventType;
  title: string;
  body: string;
  url?: string;
  tag?: string;
  icon?: string;
  badge?: string;
  vibrate?: number[];
  actions?: Array<{ action: string; title: string }>;
}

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

export async function sendAdminPushNotification(
  payload: AdminPushPayload
): Promise<{ sent: number; failed: number }> {
  const [web, fcm] = await Promise.all([
    sendAdminWebPushNotification(payload),
    sendAdminFcmNotification(payload),
  ]);
  return { sent: web.sent + fcm.sent, failed: web.failed + fcm.failed };
}

async function sendAdminWebPushNotification(
  payload: AdminPushPayload
): Promise<{ sent: number; failed: number }> {
  const vapid = getVapidConfig();
  if (!vapid.configured || !vapid.publicKey || !vapid.privateKey) {
    console.warn("Admin push skipped: VAPID keys are missing", { eventType: payload.eventType });
    return { sent: 0, failed: 0 };
  }

  try {
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
      console.warn(
        "Admin push: SUPABASE_SERVICE_ROLE_KEY is missing; falling back to anon client (may be blocked by RLS unless configured).",
        { eventType: payload.eventType }
      );
    }

    const supabaseAdmin = createServiceRoleSupabaseClient();
    const prefColumn = EVENT_COLUMN_MAP[payload.eventType];

    const { data: subs, error } = await supabaseAdmin
      .from("admin_push_subscriptions")
      .select("id, user_id, user_email, endpoint, p256dh, auth, updated_at")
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

    const staffIds = [...new Set(subs.filter((sub) => !isSuperAdminEmail(sub.user_email))
      .map((sub) => sub.user_id))];
    const activeStaffIds = new Set<string>();
    for (let offset = 0; offset < staffIds.length; offset += 100) {
      const { data: staff, error: staffError } = await supabaseAdmin
        .from("admin_staff_roles")
        .select("user_id, role, permissions")
        .eq("is_active", true)
        .in("user_id", staffIds.slice(offset, offset + 100));
      if (staffError) {
        console.error("Admin push staff lookup failed", { code: staffError.code });
        continue;
      }
      for (const member of staff) {
        if (payload.eventType !== "whatsapp_inbound" || member.role === "admin" ||
            normalizePermissions(member.permissions, member.role).whatsapp_support.view) {
          activeStaffIds.add(member.user_id);
        }
      }
    }

    const recipients = subs.filter((sub) =>
      isSuperAdminEmail(sub.user_email) || activeStaffIds.has(sub.user_id)
    );

    const targetUrl = payload.url || "https://teflook.com/tl-k9x4m-control-7v2p";
    const messageJson = JSON.stringify({
      title: payload.title,
      body: payload.body,
      icon: payload.icon || "https://teflook.com/logo-icon.png",
      badge: payload.badge || "https://teflook.com/logo-icon.png",
      url: targetUrl,
      data: { url: targetUrl },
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
  const vapid = getVapidConfig();
  if (!vapid.configured || !vapid.publicKey || !vapid.privateKey) {
    return { ok: false, error: "Clés VAPID non configurées sur le serveur." };
  }

  try {
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    await webpush.sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: {
          p256dh: subscription.p256dh,
          auth: subscription.auth,
        },
      },
      JSON.stringify({
        title: "TefLook Admin · Test Push 🔔",
        body: "Les notifications Web Push en arrière-plan sont actives sur cet appareil !",
        url: "/tl-k9x4m-control-7v2p/settings",
        tag: "teflook-push-test",
      }),
      { TTL: 60 }
    );
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Échec de l'envoi test.",
    };
  }
}
