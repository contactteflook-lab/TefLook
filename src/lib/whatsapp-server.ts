import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { mapRowToCODOrder, type CODOrder } from "@/lib/cod-service";
import {
  fullRecap, normalizeMoroccanPhone, orderLocale, sendOrderTemplate, sendWhatsAppText,
  WhatsAppDeliveryError, type OrderTemplate,
} from "@/lib/whatsapp-cloud";
import {
  whatsAppReplyPreview, type WhatsAppConversation, type WhatsAppLocale, type WhatsAppReplyReference,
} from "@/lib/whatsapp-types";

export const whatsappDb = createServiceRoleSupabaseClient;
export type WhatsAppDb = ReturnType<typeof whatsappDb>;

export function checkDb(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

export async function findWhatsAppOrder(db: WhatsAppDb, id: string) {
  const { data, error } = await db.from("orders").select("*").eq("id", id).maybeSingle();
  checkDb(error);
  return data;
}

export async function getConversation(db: WhatsAppDb, phone: string, locale: WhatsAppLocale) {
  const { error: insertError } = await db.from("whatsapp_conversations")
    .upsert({ phone, locale }, { onConflict: "phone", ignoreDuplicates: true });
  checkDb(insertError);
  const { data, error } = await db.from("whatsapp_conversations").select("*").eq("phone", phone).single();
  checkDb(error);
  return data as WhatsAppConversation;
}

export async function findQuotedWhatsAppMessage(
  db: WhatsAppDb, conversationId: string, field: "id" | "meta_message_id", value: string,
) {
  const { data, error } = await db.from("whatsapp_messages")
    .select("id,meta_message_id,body,sender_type").eq("conversation_id", conversationId).eq(field, value).maybeSingle();
  checkDb(error);
  return data;
}

export function whatsappReplyReference(
  message: Awaited<ReturnType<typeof findQuotedWhatsAppMessage>>, quotedWamid = message?.meta_message_id ?? null,
): WhatsAppReplyReference {
  return {
    reply_to_message_id: message?.id ?? null,
    reply_to_wamid: quotedWamid,
    reply_to_preview: message ? whatsAppReplyPreview(message.body) || null : null,
  };
}

export async function logOutbound(
  db: WhatsAppDb, conversationId: string, sender: "bot" | "admin", body: string, metaId: string,
  quote?: WhatsAppReplyReference,
) {
  const { error } = await db.from("whatsapp_messages").insert({
    conversation_id: conversationId, direction: "outbound", sender_type: sender, body,
    meta_message_id: metaId, delivery_state: "accepted", ...quote,
  });
  checkDb(error);
}

export async function replyToConversation(
  db: WhatsAppDb, conversation: WhatsAppConversation, text: string, sender: "bot" | "admin" = "bot",
  quote?: WhatsAppReplyReference,
) {
  let remaining = text;
  while (remaining) {
    const boundary = remaining.length > 4096 ? remaining.lastIndexOf(" ", 4000) : -1;
    const end = boundary > 0 ? boundary : Math.min(4000, remaining.length);
    const chunk = remaining.length <= 4096 ? remaining : remaining.slice(0, end);
    const metaId = await sendWhatsAppText(conversation.phone, chunk, quote?.reply_to_wamid);
    await logOutbound(db, conversation.id, sender, chunk, metaId, quote);
    remaining = remaining.slice(chunk.length).trimStart();
  }
}

// Only unattended orders can move to a call status. The database creates the alert
// in the same transaction as this transition.
export async function flagUnreachable(db: WhatsAppDb, orderId: string, status: "no_whatsapp" | "failed") {
  const { error } = await db.from("orders").update({
    whatsapp_status: status,
    ...(status === "no_whatsapp" ? { needs_call_notified_at: new Date().toISOString() } : {}),
  }).eq("id", orderId).eq("status", "pending")
    .in("whatsapp_status", ["pending", "sent_fr", "sent_ar", "reminder_sent", "failed", "needs_call"])
    .is("whatsapp_responded_at", null);
  checkDb(error);
}

export async function deliverOrderTemplate(
  db: WhatsAppDb, order: CODOrder, kind: OrderTemplate, locale = orderLocale(order), shipmentNumber = 0,
) {
  const phone = normalizeMoroccanPhone(order.customerPhone);
  if (!phone) {
    if (kind !== "shipped") await flagUnreachable(db, order.id, "no_whatsapp");
    return false;
  }
  const conversation = await getConversation(db, phone, locale);
  if (kind === "confirmation" || (kind === "shipped" && !conversation.order_id)) {
    const { error } = await db.from("whatsapp_conversations")
      .update({ order_id: order.id, locale }).eq("id", conversation.id);
    checkDb(error);
  }

  const eventKey = kind === "shipped" ? `shipped:${shipmentNumber}:${order.id}` : `${kind}:${order.id}`;
  const body = kind === "shipped" ? `Commande #${order.id} expédiée`
    : `${kind === "reminder" ? (locale === "ar" ? "تذكير" : "Rappel") + "\n" : ""}${fullRecap(order, locale)}`;
  const { data: claim, error: claimError } = await db.from("whatsapp_messages").insert({
    conversation_id: conversation.id, direction: "outbound", sender_type: "template",
    body, event_key: eventKey, delivery_state: "sending",
  }).select("id").single();
  if (claimError?.code === "23505") return false;
  checkDb(claimError);
  if (!claim) return false;

  if (kind === "reminder") {
    const current = await findWhatsAppOrder(db, order.id);
    if (!current || current.status !== "pending" || current.whatsapp_responded_at
      || !["sent_fr", "sent_ar"].includes(current.whatsapp_status)) {
      checkDb((await db.from("whatsapp_messages").delete().eq("id", claim.id)).error);
      return false;
    }
  }

  let metaId: string;
  try {
    metaId = await sendOrderTemplate(order, phone, locale, kind, claim.id);
  } catch (error) {
    checkDb((await db.from("whatsapp_messages").update({ delivery_state: "failed" }).eq("id", claim.id)).error);
    if (kind !== "shipped" && error instanceof WhatsAppDeliveryError && error.code === 131026) {
      await flagUnreachable(db, order.id, "no_whatsapp");
    } else if (kind === "confirmation") {
      await flagUnreachable(db, order.id, "failed");
    } else if (kind === "shipped") {
      checkDb((await db.from("admin_notifications").insert({
        type: "whatsapp_shipping_failed", order_id: order.id, phone,
        title: "Notification d’expédition non envoyée",
        message: `Impossible d’envoyer la notification WhatsApp pour #${order.id}.`,
      })).error);
    }
    throw error;
  }

  const now = new Date().toISOString();
  const { error: logError } = await db.from("whatsapp_messages")
    .update({ meta_message_id: metaId, delivery_state: "accepted" })
    .eq("id", claim.id).eq("delivery_state", "sending");
  checkDb(logError);
  if (kind === "confirmation") {
    checkDb((await db.from("orders").update({
      whatsapp_status: locale === "ar" ? "sent_ar" : "sent_fr", whatsapp_first_sent_at: now,
    }).eq("id", order.id).eq("status", "pending").eq("whatsapp_status", "pending")).error);
  } else if (kind === "reminder") {
    checkDb((await db.from("orders").update({
      whatsapp_status: "reminder_sent", whatsapp_reminder_sent_at: now,
    }).eq("id", order.id).eq("status", "pending").in("whatsapp_status", ["sent_fr", "sent_ar"])
      .is("whatsapp_responded_at", null)).error);
  }
  return true;
}

export async function sendCheckoutConfirmation(order: CODOrder) {
  if (order.status !== "pending" || order.whatsappStatus !== "pending" || !process.env.WHATSAPP_PHONE_NUMBER_ID) return;
  try {
    const db = whatsappDb();
    const current = await findWhatsAppOrder(db, order.id);
    if (current?.status === "pending" && current.whatsapp_status === "pending") {
      await deliverOrderTemplate(db, mapRowToCODOrder(current), "confirmation");
    }
  } catch (error) {
    console.error("WhatsApp confirmation failed", order.id, error);
  }
}

export async function sendShippingNotifications(orderIds: string[]) {
  if (!orderIds.length || !process.env.WHATSAPP_PHONE_NUMBER_ID) return;
  const db = whatsappDb();
  for (let index = 0; index < orderIds.length; index += 8) {
    await Promise.allSettled(orderIds.slice(index, index + 8).map(async (id) => {
      try {
        const row = await findWhatsAppOrder(db, id);
        if (row?.status === "shipped") {
          const order = mapRowToCODOrder(row);
          await deliverOrderTemplate(db, order, "shipped", orderLocale(order), row.whatsapp_shipment_number ?? 0);
        }
      } catch (error) {
        console.error("WhatsApp shipment message failed", id, error);
      }
    }));
  }
}
