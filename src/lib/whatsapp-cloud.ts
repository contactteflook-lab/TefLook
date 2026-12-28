import { createHmac, timingSafeEqual } from "node:crypto";
import type { CODOrder } from "@/lib/cod-service";
import { hasArabicScript, normalizeMoroccanPhone, type OrderTemplate, type WhatsAppLocale } from "@/lib/whatsapp-types";

type ButtonAction = "CONFIRM" | "MODIFY" | "CANCEL";
export type { OrderTemplate } from "@/lib/whatsapp-types";

export function metaErrorDetails(error?: { message?: string; title?: string; error_data?: { details?: string } }) {
  return [...new Set([error?.message || error?.title, error?.error_data?.details]
    .filter((value) => typeof value === "string" && value.trim()))].join(" · ");
}

export class WhatsAppDeliveryError extends Error {
  constructor(readonly code: number | undefined, readonly httpStatus: number, details: string) {
    super(`Meta WhatsApp (${code ?? httpStatus})${details ? ` · ${details}` : " · L’envoi a échoué."}`);
  }
}

export function sameSecret(received: string, expected: string) {
  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function validWebhookSignature(raw: string, signature: string) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  return Boolean(secret && sameSecret(signature, `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`));
}

export function orderLocale(order: Pick<CODOrder, "checkoutLocale" | "customerName" | "customerAddress">): WhatsAppLocale {
  return order.checkoutLocale === "ar" || hasArabicScript(`${order.customerName} ${order.customerAddress}`) ? "ar" : "fr";
}

export function storeOrigin() {
  return new URL(process.env.WHATSAPP_PUBLIC_ORIGIN || "https://teflook.com").origin;
}

export function imageToken(orderId: string) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) throw new Error("WHATSAPP_APP_SECRET is missing");
  return createHmac("sha256", secret).update(`whatsapp-image:${orderId}`).digest("hex");
}

export function itemsRecap(order: CODOrder) {
  return order.items.map((item) => (
    `${item.quantity} × ${item.title || "Article"}${item.variantTitle ? ` (${item.variantTitle})` : ""}`
  )).join(", ");
}

export function fullRecap(order: CODOrder, locale: WhatsAppLocale) {
  const labels = locale === "ar"
    ? ["الاسم", "الهاتف", "المدينة", "العنوان", "المنتجات", "المجموع"]
    : ["Nom", "Téléphone", "Ville", "Adresse", "Articles", "Total"];
  const values = [
    order.customerName, order.customerPhone, order.customerCity, order.customerAddress,
    itemsRecap(order), `${order.totalMad.toFixed(2)} DH`,
  ];
  return [`#${order.id}`, ...labels.map((label, index) => `${label} : ${values[index] || "—"}`)].join("\n");
}

async function sendCloudMessage(phone: string, message: Record<string, unknown>) {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const version = process.env.WHATSAPP_GRAPH_VERSION || "v25.0";
  if (!token || !phoneId) throw new Error("WhatsApp Cloud API credentials are missing");
  const response = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(phoneId)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: phone, ...message }),
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.messages?.[0]?.id) {
    throw new WhatsAppDeliveryError(result?.error?.code, response.status, metaErrorDetails(result?.error));
  }
  return String(result.messages[0].id);
}

export function sendOrderTemplate(
  order: CODOrder, phone: string, locale: WhatsAppLocale, kind: OrderTemplate, dispatchId: string,
) {
  const ar = locale === "ar";
  const name = kind === "shipped" ? process.env.WHATSAPP_TEMPLATE_SHIPPED
    : kind === "reminder"
      ? (ar ? process.env.WHATSAPP_TEMPLATE_REMINDER_AR : process.env.WHATSAPP_TEMPLATE_REMINDER_FR)
      : (ar ? process.env.WHATSAPP_TEMPLATE_AR : process.env.WHATSAPP_TEMPLATE_FR);
  if (!name) throw new Error(`Missing WhatsApp ${kind} template for ${locale}`);

  // The shipped template has one body variable (order reference).
  const components: object[] = kind === "shipped" ? [
    { type: "body", parameters: [{ type: "text", text: order.id }] },
  ] : [
    { type: "header", parameters: [{ type: "image", image: {
      link: `${storeOrigin()}/api/orders/${encodeURIComponent(order.id)}/whatsapp-image?token=${imageToken(order.id)}`,
    } }] },
    { type: "body", parameters: [itemsRecap(order), `${order.totalMad.toFixed(2)} DH`, order.customerCity, order.customerAddress]
      .map((value) => ({ type: "text", text: value.replace(/\s+/g, " ").trim() || "—" })) },
    ...(["CONFIRM", "MODIFY", "CANCEL"] as const).map((action, index) => ({
      type: "button", sub_type: "quick_reply", index: String(index),
      parameters: [{ type: "payload", payload: `${action}:${order.id}` }],
    })),
  ];

  return sendCloudMessage(phone, {
    type: "template",
    template: { name, language: { code: locale }, components },
    biz_opaque_callback_data: dispatchId,
  });
}

export function sendWhatsAppText(phone: string, text: string, quotedWamid?: string | null) {
  return sendCloudMessage(phone, {
    type: "text",
    text: { body: text, preview_url: false },
    ...(quotedWamid ? { context: { message_id: quotedWamid } } : {}),
  });
}

export function sendWhatsAppReaction(phone: string, messageId: string, emoji: string, operationId: string) {
  return sendCloudMessage(phone, {
    type: "reaction",
    reaction: { message_id: messageId, emoji },
    biz_opaque_callback_data: operationId,
  });
}

export function sendReconfirmation(phone: string, order: CODOrder, locale: WhatsAppLocale, includeRecap: boolean) {
  const labels = locale === "ar" ? ["✅ تأكيد", "✏️ تعديل مرة أخرى"] : ["✅ Confirmer", "✏️ Modifier encore"];
  const heading = locale === "ar" ? "ملخص الطلب بعد التعديل" : "Récapitulatif mis à jour";
  const prompt = locale === "ar" ? "واش كتأكد الطلب بهاد المعلومات؟" : "Confirmez-vous la commande avec ces informations ?";
  return sendCloudMessage(phone, {
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: includeRecap ? `${heading}\n\n${fullRecap(order, locale)}` : prompt },
      action: { buttons: (["CONFIRM", "MODIFY"] as ButtonAction[]).map((action, index) => ({
        type: "reply", reply: { id: `${action}:${order.id}`, title: labels[index] },
      })) },
    },
  });
}

export { normalizeMoroccanPhone };
export async function downloadWhatsAppAudio(mediaId: string) {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  if (!token || !/^\d+$/.test(mediaId)) return null;
  const version = process.env.WHATSAPP_GRAPH_VERSION || "v25.0";
  const metadataUrl = new URL(`https://graph.facebook.com/${version}/${mediaId}`);
  if (process.env.WHATSAPP_PHONE_NUMBER_ID) {
    metadataUrl.searchParams.set("phone_number_id", process.env.WHATSAPP_PHONE_NUMBER_ID);
  }
  const options = {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
    redirect: "error",
    cache: "no-store",
  } satisfies RequestInit;
  const metadata = await fetch(metadataUrl, options);
  if (!metadata.ok) return null;
  const { url, mime_type: mime, file_size: fileSize } = await metadata.json();
  const maxBytes = 16 * 1024 * 1024;
  if (typeof url !== "string" || Number(fileSize) > maxBytes) return null;
  const mediaUrl = new URL(url);
  if (mediaUrl.protocol !== "https:" || !/(^|\.)(facebook\.com|fbcdn\.net|fbsbx\.com)$/.test(mediaUrl.hostname)) {
    return null;
  }

  const response = await fetch(mediaUrl, options);
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > maxBytes) return null;
  const mimeType = (typeof mime === "string" ? mime : response.headers.get("content-type"))?.split(";")[0].trim();
  const audioMime = mimeType === "audio/mp4" ? "audio/m4a" : mimeType === "audio/mpeg" ? "audio/mp3" : mimeType;
  if (!audioMime || !["audio/ogg", "audio/mp3", "audio/m4a", "audio/aac", "audio/amr", "audio/wav", "audio/opus"].includes(audioMime)) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return size ? { bytes: Buffer.concat(chunks, size), mimeType: audioMime } : null;
}
