import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { mapRowToCODOrder, type CODOrder } from "@/lib/cod-service";
import {
  fullRecap, normalizeMoroccanPhone, orderLocale, sendOrderTemplate, sendWhatsAppText,
  WhatsAppDeliveryError, type OrderTemplate,
} from "@/lib/whatsapp-cloud";
import {
  whatsAppReplyPreview, type WhatsAppConversation, type WhatsAppInboxOrder, type WhatsAppLocale, type WhatsAppReplyReference,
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

export async function listInboxOrders(db: WhatsAppDb, phone: string) {
  const orders: WhatsAppInboxOrder[] = [];
  const pageSize = 100;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db.rpc("teflook_whatsapp_cod_orders", { thread_phone: phone })
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(offset, offset + pageSize - 1);
    checkDb(error);
    for (const row of data ?? []) {
      const locale = row.checkout_locale === "fr" || row.checkout_locale === "ar" ? row.checkout_locale
        : orderLocale({ customerName: row.customer_name, customerAddress: row.customer_address });
      orders.push({ id: row.id, createdAt: row.created_at, locale });
    }
    if (!data || data.length < pageSize) return orders;
  }
}

function orderTemplateBody(order: CODOrder, kind: OrderTemplate, locale: WhatsAppLocale) {
  if (kind === "shipped") return locale === "ar" ? `تم شحن الطلب #${order.id}` : `Commande #${order.id} expédiée`;
  const prefix = kind === "reminder" ? (locale === "ar" ? "تذكير\n" : "Rappel\n") : "";
  return `${prefix}${fullRecap(order, locale)}`;
}

export async function sendInboxOrderTemplate(
  db: WhatsAppDb, conversation: WhatsAppConversation, order: CODOrder, kind: OrderTemplate, locale: WhatsAppLocale,
) {
  const id = crypto.randomUUID();
  checkDb((await db.from("whatsapp_messages").insert({
    id, conversation_id: conversation.id, direction: "outbound", sender_type: "template",
    body: orderTemplateBody(order, kind, locale), event_key: `manual:${kind}:${locale}:${id}:${order.id}`,
    delivery_state: "sending",
  })).error);

  let metaId: string;
  try {
    metaId = await sendOrderTemplate(order, conversation.phone, locale, kind, id);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Le modèle WhatsApp n’a pas pu être envoyé.";
    checkDb((await db.from("whatsapp_messages").update({ delivery_state: "failed", delivery_error: detail })
      .eq("id", id).eq("delivery_state", "sending")).error);
    return { error: detail };
  }

  const { data: message, error } = await db.from("whatsapp_messages")
    .update({ meta_message_id: metaId, delivery_state: "accepted" })
    .eq("id", id).eq("delivery_state", "sending").select("id").maybeSingle();
  checkDb(error);
  if (!message) {
    const { data, error: lookupError } = await db.from("whatsapp_messages")
      .select("delivery_error").eq("id", id).maybeSingle();
    checkDb(lookupError);
    return { error: data?.delivery_error || "Le modèle WhatsApp n’a pas pu être envoyé." };
  }

  const now = new Date().toISOString();
  if (kind === "shipped") {
    checkDb((await db.from("orders").update({ whatsapp_shipped_sent_at: now }).eq("id", order.id)).error);
  } else {
    const status = kind === "reminder" ? "reminder_sent" : locale === "ar" ? "sent_ar" : "sent_fr";
    checkDb((await db.from("orders").update({
      whatsapp_status: status,
      ...(kind === "reminder" ? { whatsapp_reminder_sent_at: now } : {}),
    }).eq("id", order.id).eq("status", "pending").is("whatsapp_responded_at", null)
      .or("whatsapp_status.is.null,whatsapp_status.in.(pending,sent_fr,sent_ar,reminder_sent,failed,no_whatsapp,needs_call)")).error);
    if (kind === "confirmation") {
      checkDb((await db.from("orders").update({ whatsapp_first_sent_at: now }).eq("id", order.id)
        .is("whatsapp_first_sent_at", null)).error);
    }
  }
  return { error: null };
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
  const body = kind === "shipped" ? `Commande #${order.id} expédiée` : orderTemplateBody(order, kind, locale);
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
