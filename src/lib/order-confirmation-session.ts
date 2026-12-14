import { createHmac, timingSafeEqual } from "node:crypto";

export const ORDER_CONFIRMATION_COOKIE = "teflook_cod_order";
export const ORDER_CONFIRMATION_MAX_AGE = 24 * 60 * 60;

function sign(payload: string) {
  const secret = process.env.ORDER_CONFIRMATION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Order confirmation signing secret is missing");
  return createHmac("sha256", secret).update(`teflook-cod-confirmation:${payload}`).digest("base64url");
}

export function createOrderConfirmationSession(orderId: string, createdAt: string) {
  const payload = Buffer.from(JSON.stringify({ orderId, createdAt })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function readOrderConfirmationSession(cookie: string | undefined) {
  if (!cookie || cookie.length > 1024) return null;
  const [payload, signature, extra] = cookie.split(".");
  if (!payload || !signature || extra !== undefined || !/^[\w-]{43}$/.test(signature)) return null;
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(sign(payload)))) return null;
  try {
    const { orderId, createdAt } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof orderId !== "string" || typeof createdAt !== "string") return null;
    const age = Date.now() - Date.parse(createdAt);
    if (!Number.isFinite(age) || age < 0 || age >= ORDER_CONFIRMATION_MAX_AGE * 1000) return null;
    return { orderId, createdAt };
  } catch {
    return null;
  }
}
