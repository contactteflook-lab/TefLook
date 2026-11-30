import * as webpush from "web-push";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";

export type AdminPushEventType = "orders" | "messages" | "reviews" | "stock";

export interface AdminPushPayload {
  eventType: AdminPushEventType;
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

export function getVapidConfig(): {
  publicKey: string | null;
  privateKey: string | null;
  subject: string;
  configured: boolean;
} {
  const publicKey =
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ||
    process.env.VAPID_PUBLIC_KEY?.trim() ||
    null;
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || null;
  const subject =
    process.env.VAPID_SUBJECT?.trim() || "mailto:akmahdi085@gmail.com";

  return {
    publicKey,
    privateKey,
    subject,
    configured: Boolean(publicKey && privateKey),
  };
}

const EVENT_COLUMN_MAP: Record<AdminPushEventType, string> = {
  orders: "notify_orders",
  messages: "notify_messages",
  reviews: "notify_reviews",
  stock: "notify_stock",
};

export async function sendAdminPushNotification(
  payload: AdminPushPayload
): Promise<{ sent: number; failed: number }> {
  const vapid = getVapidConfig();
  if (!vapid.configured || !vapid.publicKey || !vapid.privateKey) {
    return { sent: 0, failed: 0 };
  }

  try {
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    const supabaseAdmin = createServiceRoleSupabaseClient();
    const prefColumn = EVENT_COLUMN_MAP[payload.eventType];

    const { data: subs, error } = await supabaseAdmin
      .from("admin_push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .eq("is_enabled", true)
      .eq(prefColumn, true);

    if (error || !subs || subs.length === 0) {
      return { sent: 0, failed: 0 };
    }

    const messageJson = JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: payload.url || "/tl-k9x4m-control-7v2p",
      tag: payload.tag || `teflook-${payload.eventType}`,
    });

    let sent = 0;
    let failed = 0;
    const staleIds: string[] = [];

    await Promise.all(
      subs.map(async (sub) => {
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
            { TTL: 60 * 60 }
          );
          sent += 1;
        } catch (err: unknown) {
          failed += 1;
          const statusCode =
            typeof err === "object" && err !== null && "statusCode" in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            staleIds.push(sub.id);
          }
        }
      })
    );

    if (staleIds.length > 0) {
      await supabaseAdmin
        .from("admin_push_subscriptions")
        .delete()
        .in("id", staleIds);
    }

    return { sent, failed };
  } catch (err) {
    console.warn("sendAdminPushNotification warning:", err);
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
