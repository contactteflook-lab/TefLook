import { sign } from "node:crypto";
import {
  createServiceRoleSupabaseClient,
  isSuperAdminEmail,
  resolveAdminRoleAndPermissions,
} from "@/lib/admin-auth-server";
import {
  ADMIN_BASE_PATH,
  ADMIN_CONTACT_MESSAGES_PATH,
  ADMIN_ORDERS_PATH,
  ADMIN_PRODUCTS_PATH,
  ADMIN_REVIEWS_PATH,
  ADMIN_WHATSAPP_INBOX_PATH,
} from "@/lib/admin-config";
import type { AdminPushEventType, AdminPushPayload } from "@/lib/admin-push-server";
import { canAccessAdminPath } from "@/lib/admin-rbac";
import {
  notificationSoundProfiles,
  type NotificationSound,
} from "@/lib/notification-sound-profile";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const FCM_ERROR_TYPE = "type.googleapis.com/google.firebase.fcm.v1.FcmError";
const EVENT_PATH: Record<AdminPushEventType, string> = {
  orders: ADMIN_ORDERS_PATH,
  orders_cod: ADMIN_ORDERS_PATH,
  messages: ADMIN_CONTACT_MESSAGES_PATH,
  whatsapp_inbound: ADMIN_WHATSAPP_INBOX_PATH,
  reviews: ADMIN_REVIEWS_PATH,
  stock: ADMIN_PRODUCTS_PATH,
};

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

let cachedAccessToken: { token: string; expiresAt: number } | undefined;

function readServiceAccount(raw: string): ServiceAccount {
  const account: Partial<ServiceAccount> | null = JSON.parse(raw);
  if (!account || typeof account.project_id !== "string" || !account.project_id.trim() ||
      typeof account.client_email !== "string" || !account.client_email.trim() ||
      typeof account.private_key !== "string" || !account.private_key.trim()) {
    throw new Error("Incomplete Firebase service account");
  }
  return {
    project_id: account.project_id.trim(),
    client_email: account.client_email.trim(),
    private_key: account.private_key.replace(/\\n/g, "\n"),
  };
}

async function getAccessToken(account: ServiceAccount): Promise<string> {
  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) {
    return cachedAccessToken.token;
  }

  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const issuedAt = Math.floor(Date.now() / 1000);
  const header = encode({ alg: "RS256", typ: "JWT" });
  const claims = encode({
    iss: account.client_email,
    scope: FCM_SCOPE,
    aud: GOOGLE_TOKEN_URL,
    iat: issuedAt,
    exp: issuedAt + 3600,
  });
  const unsignedJwt = `${header}.${claims}`;
  const signature = sign("RSA-SHA256", Buffer.from(unsignedJwt), account.private_key);
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsignedJwt}.${signature.toString("base64url")}`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("Google OAuth token exchange failed");

  const { access_token, expires_in } = await response.json();
  if (typeof access_token !== "string" || !access_token ||
      typeof expires_in !== "number" || !Number.isFinite(expires_in) || expires_in <= 0) {
    throw new Error("Invalid Google OAuth token response");
  }
  cachedAccessToken = { token: access_token, expiresAt: issuedAt * 1000 + expires_in * 1000 };
  return access_token;
}

interface FcmErrorResponse {
  error?: {
    details?: Array<{ "@type": string; errorCode?: string }>;
  };
}

export async function sendAdminFcmNotification(payload: AdminPushPayload, sound: NotificationSound) {
  const rawAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  const result = { sent: 0, failed: 0 };
  if (!rawAccount || !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) return result;

  try {
    const account = readServiceAccount(rawAccount);
    const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`;
    const db = createServiceRoleSupabaseClient();
    const notification = { title: payload.title, body: payload.body };
    const profile = notificationSoundProfiles[sound.soundProfile];
    const data = { url: payload.url || `https://teflook.com${ADMIN_BASE_PATH}`, ...sound };
    const android = {
      priority: "HIGH",
      ttl: "86400s",
      notification: {
        tag: payload.tag,
        notification_priority: "PRIORITY_MAX",
        visibility: "PUBLIC",
        sound: profile.androidResource,
        default_vibrate_timings: true,
        channel_id: profile.androidChannel,
      },
    };
    const recipientAccess = new Map<string, Promise<boolean>>();
    let accessToken: string | undefined;
    let lastId: string | undefined;
    const pageSize = 25;

    async function canReceive(userId: string, storedEmail: string | null) {
      let email = storedEmail || "";
      if (isSuperAdminEmail(email)) {
        const { data: userData, error } = await db.auth.admin.getUserById(userId);
        if (error || !userData.user?.email) return false;
        email = userData.user.email;
      }
      const identity = await resolveAdminRoleAndPermissions(userId, email);
      return Boolean(identity?.authorized &&
        canAccessAdminPath(EVENT_PATH[payload.eventType], identity.permissions, identity.isSuperAdmin));
    }

    while (true) {
      const query = db.from("admin_fcm_tokens")
        .select("id, token, user_id, user_email, updated_at")
        .eq("platform", "android")
        .order("id")
        .limit(pageSize);
      const { data: registrations, error } = await (lastId ? query.gt("id", lastId) : query);
      if (error) {
        console.error("Admin FCM registration lookup failed", { code: error.code });
        break;
      }

      const eligible = await Promise.all(registrations.map((registration) => {
        let access = recipientAccess.get(registration.user_id);
        if (!access) {
          access = canReceive(registration.user_id, registration.user_email);
          recipientAccess.set(registration.user_id, access);
        }
        return access;
      }));
      const recipients = registrations.filter((_, index) => eligible[index]);
      if (recipients.length > 0) {
        const bearer = accessToken ??= await getAccessToken(account);
        await Promise.all(recipients.map(async (registration) => {
          try {
            const response = await fetch(endpoint, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${bearer}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ message: { token: registration.token, notification, data, android } }),
              signal: AbortSignal.timeout(10_000),
            });
            if (response.ok) {
              result.sent += 1;
              return;
            }

            const failure: FcmErrorResponse | null = await response.json().catch(() => null);
            const code = failure?.error?.details?.find((detail) => detail["@type"] === FCM_ERROR_TYPE)?.errorCode;
            if (code === "UNREGISTERED" || code === "INVALID_ARGUMENT") {
              const { error: cleanupError } = await db.from("admin_fcm_tokens").delete()
                .eq("id", registration.id)
                .eq("user_id", registration.user_id)
                .eq("updated_at", registration.updated_at);
              if (cleanupError) {
                console.error("Admin FCM token cleanup failed", { code: cleanupError.code });
              }
            } else {
              console.warn("Admin FCM delivery failed", { eventType: payload.eventType, status: response.status });
            }
          } catch {
            console.warn("Admin FCM delivery failed", { eventType: payload.eventType });
          }
          result.failed += 1;
        }));
      }

      if (registrations.length < pageSize) break;
      lastId = registrations[registrations.length - 1].id;
    }
  } catch {
    console.error("Admin FCM dispatch failed", { eventType: payload.eventType });
  }

  return result;
}
