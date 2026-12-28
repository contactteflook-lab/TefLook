import { archiveWhatsAppAudio } from "@/app/api/admin/whatsapp/media/audio";
import { mapRowToCODOrder, type CODOrder } from "@/lib/cod-service";
import { isLegacyBundleLine } from "@/lib/legacy-order-items";
import { whatsAppConfirmationRequest } from "@/lib/order-confirmation";
import { calculateShippingFee, normalizeShippingSettings } from "@/lib/site-settings";
import { CACHE_TAGS, revalidateAllCatalogPaths, revalidateStorefrontTag } from "@/lib/storefront-cache";
import { answerSupport, extractCheckoutChanges, HANDOFF } from "@/lib/whatsapp-ai";
import { transcribeCustomerAudio } from "@/lib/customer-persona-ingestion";
import { downloadWhatsAppAudio, fullRecap, metaErrorDetails, normalizeMoroccanPhone, orderLocale, sendReconfirmation } from "@/lib/whatsapp-cloud";
import {
  checkDb, findQuotedWhatsAppMessage, findWhatsAppOrder, flagUnreachable, getConversation, logOutbound,
  replyToConversation, whatsappReplyReference, type WhatsAppDb,
} from "@/lib/whatsapp-server";
import { hasArabicScript, type WhatsAppConversation, type WhatsAppLocale } from "@/lib/whatsapp-types";

type MetaMessage = {
  id?: string;
  from?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  audio?: { id?: string; mime_type?: string; voice?: boolean };
  image?: { caption?: string };
  video?: { caption?: string };
  document?: { caption?: string };
  button?: { payload?: string; text?: string };
  interactive?: { button_reply?: { id?: string; title?: string }; list_reply?: { title?: string } };
  reaction?: { message_id?: string; emoji?: string };
  context?: { id?: string };
};

type MetaStatus = {
  id?: string;
  status?: string;
  recipient_id?: string;
  biz_opaque_callback_data?: string;
  errors?: (NonNullable<Parameters<typeof metaErrorDetails>[0]> & { code?: number })[];
};

const ACTIVE = ["pending", "confirmed"];
const UUID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const AUDIO_FALLBACK = "Message vocal WhatsApp · transcription indisponible";

async function transcribeWhatsAppAudio(mediaId?: string) {
  if (!mediaId || !process.env.GEMINI_API_KEY?.trim()) return null;
  try {
    const media = await downloadWhatsAppAudio(mediaId);
    if (!media) return null;
    const result = await transcribeCustomerAudio(media.bytes, media.mimeType);
    return result?.transcript || null;
  } catch (error) {
    console.warn("WhatsApp audio transcription failed", error instanceof Error ? error.name : "unknown");
    return null;
  }
}

const textFor = (locale: WhatsAppLocale, fr: string, ar: string) => locale === "ar" ? ar : fr;

async function handOff(db: WhatsAppDb, conversation: WhatsAppConversation) {
  const { data, error } = await db.rpc("teflook_whatsapp_handoff", { thread_id: conversation.id });
  checkDb(error);
  if (data) {
    await replyToConversation(db, conversation,
      "Merci pour votre message ! Un conseiller TefLook vous répondra ici sur WhatsApp.\n\n" +
      "شكراً على رسالتك! واحد المستشار من TefLook غادي يجاوبك هنا فالواتساب.");
  }
}

export async function handleDeliveryStatus(db: WhatsAppDb, event: MetaStatus) {
  if (!event.id || (event.status !== "failed" && event.status !== "sent")) return;
  const operationId = event.biz_opaque_callback_data;
  const phone = normalizeMoroccanPhone(event.recipient_id ?? "");
  if (!phone) return;
  const errors = event.errors?.map((error) => [error.code, metaErrorDetails(error)].filter(Boolean).join(" · ")).filter(Boolean);
  const failure = event.status === "failed" ? `Meta WhatsApp · ${errors?.join(" / ") || "Envoi refusé."}` : null;
  const finishReaction = (operation: string | null) => db.rpc("teflook_whatsapp_finish_admin_reaction", {
    operation_id: operation, provider_id: event.id, failure, recipient_phone: phone,
  });
  if (operationId?.startsWith("reaction:") && UUID.test(operationId.slice("reaction:".length))) {
    checkDb((await finishReaction(operationId)).error);
    return;
  }
  if (event.status !== "failed") return;
  const lookup = db.from("whatsapp_messages")
    .select("id,event_key,conversation_id,meta_message_id,whatsapp_conversations(phone)");
  const { data: message, error } = await (event.biz_opaque_callback_data && UUID.test(event.biz_opaque_callback_data)
    ? lookup.eq("id", event.biz_opaque_callback_data)
    : lookup.eq("meta_message_id", event.id)).maybeSingle();
  checkDb(error);
  if (!message) {
    const { error } = await finishReaction(null);
    if (error?.code !== "PGRST202") checkDb(error);
    return;
  }
  if (message.meta_message_id && message.meta_message_id !== event.id) return;
  const thread = message.whatsapp_conversations as unknown as { phone: string } | null;
  if (thread?.phone !== phone) return;

  const template = /^(confirmation|reminder|shipped:\d+):(.+)$/.exec(message.event_key ?? "");
  const shipment = template?.[1].startsWith("shipped:");
  if (template && !shipment) await flagUnreachable(db, template[2], "no_whatsapp");
  if (template && shipment) {
    checkDb((await db.from("admin_notifications").upsert({
      id: message.id, type: "whatsapp_shipping_failed", order_id: template[2], phone,
      title: "Notification d’expédition non distribuable",
      message: `La notification WhatsApp pour #${template[2]} n’a pas été distribuée.`,
    }, { onConflict: "id", ignoreDuplicates: true })).error);
  }
  checkDb((await db.from("whatsapp_messages").update({
    delivery_state: "failed", meta_message_id: event.id,
    ...(errors?.length ? { delivery_error: `Meta WhatsApp · ${errors.join(" / ")}` } : {}),
  })
    .eq("id", message.id)).error);
}

async function handleOrderButton(
  db: WhatsAppDb, conversation: WhatsAppConversation, action: string, orderId: string, contextId?: string, retry = true,
) {
  const row = await findWhatsAppOrder(db, orderId);
  if (!row || !ACTIVE.includes(row.status)) return;
  const { data: dispatches, error: dispatchError } = await db.from("whatsapp_messages")
    .select("body,event_key,meta_message_id").eq("conversation_id", conversation.id)
    .in("event_key", [`confirmation:${orderId}`, `reminder:${orderId}`]);
  checkDb(dispatchError);
  if (!dispatches?.length && normalizeMoroccanPhone(row.customer_phone) !== conversation.phone) return;
  if (row.whatsapp_status === "awaiting_reconfirm" && action !== "CANCEL" &&
      (!row.whatsapp_reconfirm_message_id || contextId !== row.whatsapp_reconfirm_message_id)) return;
  if (row.whatsapp_status === "awaiting_modification" && action !== "CANCEL") return;

  const order = mapRowToCODOrder(row);
  const { data: manual, error: manualError } = contextId ? await db.from("whatsapp_messages")
    .select("body,event_key").eq("conversation_id", conversation.id).eq("meta_message_id", contextId).maybeSingle()
    : { data: null, error: null };
  checkDb(manualError);
  const manualTemplate = /^manual:(?:confirmation|reminder):(fr|ar):[^:]+:(.+)$/.exec(manual?.event_key ?? "");
  const manualLocale = manualTemplate?.[2] === orderId ? manualTemplate[1] as WhatsAppLocale : null;
  const locale = manualLocale ?? (row.was_modified_by_customer ? conversation.locale : orderLocale(order));
  const confirmingTemplate = manualLocale ? manual : dispatches?.find((dispatch) => dispatch.meta_message_id === contextId)
    ?? dispatches?.find((dispatch) => dispatch.event_key === `confirmation:${orderId}`);
  // An upsell can change a pending order after the first template. Confirm its current recap in the chat.
  if (action === "CONFIRM" && row.status === "pending" && row.whatsapp_status !== "awaiting_reconfirm" &&
      confirmingTemplate && !confirmingTemplate.body.endsWith(fullRecap(order, locale))) {
    const token = crypto.randomUUID();
    const { data: updated, error } = await db.from("orders").update({
      whatsapp_status: "awaiting_reconfirm", whatsapp_responded_at: new Date().toISOString(),
      whatsapp_reconfirm_token: token, whatsapp_reconfirm_message_id: null,
    }).eq("id", orderId).eq("status", "pending").eq("whatsapp_status", row.whatsapp_status)
      .eq("items", JSON.stringify(row.items)).select("id").maybeSingle();
    checkDb(error);
    if (updated) {
      try {
        await sendUpdatedRecap(db, { ...conversation, locale }, order, token);
      } catch {
        await handOff(db, { ...conversation, locale });
      }
    } else if (retry) {
      await handleOrderButton(db, conversation, action, orderId, contextId, false);
    }
    return;
  }
  const whatsappStatus = action === "CONFIRM" ? "confirmed_wa"
    : action === "CANCEL" ? "cancelled_wa" : "awaiting_modification";
  if (row.whatsapp_status === whatsappStatus) return;

  const transition = db.from("orders").update({
    status: action === "CONFIRM" ? "confirmed" : action === "CANCEL" ? "cancelled" : "pending",
    whatsapp_status: whatsappStatus,
    whatsapp_responded_at: new Date().toISOString(),
    whatsapp_reconfirm_token: null,
    whatsapp_reconfirm_message_id: null,
  }).eq("id", orderId).eq("status", row.status).eq("items", JSON.stringify(row.items));
  const compare = row.whatsapp_status == null
    ? transition.is("whatsapp_status", null) : transition.eq("whatsapp_status", row.whatsapp_status);
  const { data: updated, error } = await (row.whatsapp_status === "awaiting_reconfirm" && action !== "CANCEL"
    ? compare.eq("whatsapp_reconfirm_message_id", contextId!) : compare)
    .select("id").maybeSingle();
  checkDb(error);
  if (!updated) {
    if (retry) await handleOrderButton(db, conversation, action, orderId, contextId, false);
    return;
  }

  if (action === "MODIFY") {
    checkDb((await db.from("whatsapp_conversations").update({
      pending_action: "modifying_order", pending_order_id: orderId, locale,
    }).eq("id", conversation.id)).error);
    await replyToConversation(db, conversation, `${fullRecap(order, locale)}\n\n${textFor(locale,
      "Que souhaitez-vous corriger ? Indiquez les nouvelles informations.",
      "شنو بغيتي تصلح؟ صيفط لينا المعلومات الجديدة.")}`);
    return;
  }

  checkDb((await db.from("whatsapp_conversations")
    .update({ pending_action: "none", pending_order_id: null })
    .eq("id", conversation.id).eq("pending_order_id", orderId)).error);
  if (action === "CANCEL") refreshStock();
  await replyToConversation(db, conversation, action === "CONFIRM"
    ? textFor(locale, "Merci ! Votre commande TefLook est confirmée. À bientôt !", "شكراً! تم تأكيد طلبك من تيفلوك.")
    : textFor(locale, "Votre commande TefLook a été annulée.", "تم إلغاء طلبك من تيفلوك."));
}

function refreshStock() {
  revalidateStorefrontTag(CACHE_TAGS.products);
  revalidateAllCatalogPaths();
}

function snapshot(order: CODOrder, items: unknown) {
  return {
    customer_name: order.customerName, customer_phone: order.customerPhone,
    customer_city: order.customerCity, customer_address: order.customerAddress,
    items, total_mad: order.totalMad,
  };
}

export async function sendUpdatedRecap(
  db: WhatsAppDb, conversation: WhatsAppConversation, order: CODOrder, token: string,
) {
  const recap = fullRecap(order, conversation.locale);
  if (recap.length > 960) await replyToConversation(db, conversation, recap);
  const metaId = await sendReconfirmation(conversation.phone, order, conversation.locale, recap.length <= 960);
  const { error } = await db.from("orders").update({ whatsapp_reconfirm_message_id: metaId })
    .eq("id", order.id).eq("whatsapp_reconfirm_token", token).eq("whatsapp_status", "awaiting_reconfirm");
  checkDb(error);
  await logOutbound(db, conversation.id, "bot", recap.length <= 960 ? recap : "Boutons de reconfirmation", metaId);
}

async function confirmFromInboundText(
  db: WhatsAppDb, conversation: WhatsAppConversation, body: string, quotedBody: string | undefined,
  inboundId: string, receivedAt: string,
) {
  const request = whatsAppConfirmationRequest(body, quotedBody);
  if (!request) return false;
  if (Date.now() - Date.parse(receivedAt) >= 24 * 60 * 60_000) return true;
  if (!request.reference && conversation.pending_action === "modifying_order") return false;

  const { data: confirmation, error } = await db.rpc("teflook_confirm_cod_whatsapp", {
    sender_phone: conversation.phone, order_ref: request.reference, inbound_id: inboundId, received_at: receivedAt,
    explicit_reference: request.explicitReference,
  });
  checkDb(error);
  const locale = hasArabicScript(body) ? "ar" : conversation.locale;
  if (confirmation) {
    const { order_id: orderId, phone_mismatch: phoneMismatch } = confirmation;
    await replyToConversation(db, conversation, phoneMismatch
      ? `Merci ! Votre commande TefLook #${orderId} est confirmée. Le livreur vous appellera au numéro indiqué lors de la commande. Si vous préférez un autre numéro, envoyez-le-nous ici.\n\n` +
        `شكراً! تأكد طلبك من TefLook رقم #${orderId}. الموصّل غادي يتاصل بالرقم اللي عطيتينا فالطلب. إلا بغيتي يتاصل برقم آخر، صيفطو لينا هنا.`
      : textFor(locale,
        `Merci ! Votre commande TefLook #${orderId} est confirmée. Nous vous tiendrons au courant de la livraison.`,
        `شكراً! تأكد طلبك #${orderId} من TefLook. غادي نخبروك بمستجدات التوصيل.`));
    return true;
  }
  await replyToConversation(db, conversation, request.explicitReference
    ? "Nous n’avons pas trouvé de commande à confirmer avec cette référence. Pouvez-vous vérifier la référence complète (#CMD-…) et nous la renvoyer ?\n\n" +
      "ما لقيناش طلب نأكّدوه بهاد المرجع. عافاك تأكّد من المرجع كامل (#CMD-…) وعاود صيفطو لينا."
    : "Nous n’avons pas trouvé de commande à confirmer avec ce numéro WhatsApp. Pouvez-vous nous envoyer la référence complète de votre commande (#CMD-…) ?\n\n" +
      "ما لقيناش طلب نأكّدوه بهاد الرقم ديال الواتساب. عافاك صيفط لينا المرجع الكامل ديال الطلب (#CMD-…).");
  return true;
}

async function modifyOrder(db: WhatsAppDb, conversation: WhatsAppConversation, text: string) {
  const orderId = conversation.pending_order_id;
  if (!orderId) return;
  const row = await findWhatsAppOrder(db, orderId);
  if (!row || row.status !== "pending" || row.whatsapp_status !== "awaiting_modification") {
    checkDb((await db.from("whatsapp_conversations").update({ pending_action: "none", pending_order_id: null })
      .eq("id", conversation.id).eq("pending_order_id", orderId)).error);
    return;
  }

  const order = mapRowToCODOrder(row);
  const askAgain = () => replyToConversation(db, conversation, textFor(conversation.locale,
    "Pouvez-vous préciser les nouvelles informations ou les quantités souhaitées ?",
    "واش تقدر توضح المعلومات الجديدة أو الكمية اللي بغيتي؟"));

  let changes: Awaited<ReturnType<typeof extractCheckoutChanges>>;
  try {
    changes = await extractCheckoutChanges(order, text);
  } catch (error) {
    console.error("WhatsApp order extraction failed", orderId, error instanceof Error ? error.name : "unknown");
    await handOff(db, conversation);
    return;
  }
  const { quantities, needs_advisor, ...contact } = changes;
  if (needs_advisor) return handOff(db, conversation);
  if (contact.customer_phone && !normalizeMoroccanPhone(contact.customer_phone)) return askAgain();
  if (contact.customer_phone) contact.customer_phone = `+${normalizeMoroccanPhone(contact.customer_phone)}`;
  const edits = new Map(quantities?.map(({ line, quantity }) => [line, quantity]));
  if (edits.size !== (quantities?.length ?? 0) || [...edits.keys()].some((line) => line > order.items.length)) return askAgain();
  if (edits.size > 0 && (
    row.custom_fields?.__stock_deducted !== true ||
    row.items.some((item: unknown) => isLegacyBundleLine(item))
  )) return handOff(db, conversation);

  const items = edits.size ? (row.items as CODOrder["items"]).map((item, index) => ({
    ...item, quantity: edits.get(index + 1) ?? item.quantity,
  })).filter((item) => item.quantity > 0) : row.items as CODOrder["items"];
  if (!items.length) return askAgain();
  const current = snapshot(order, row.items);
  const itemsChanged = edits.size > 0 && JSON.stringify(items) !== JSON.stringify(row.items);
  const cityChanged = contact.customer_city && contact.customer_city !== order.customerCity;
  let total = current.total_mad;
  let shipping = Number(row.shipping_fee ?? 0);
  let discount = Number(row.discount_mad ?? 0);
  if (itemsChanged || cityChanged) {
    const settings = await db.from("site_settings").select("shipping_settings").limit(1).maybeSingle();
    checkDb(settings.error);
    const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
    discount = Math.min(discount, subtotal);
    shipping = calculateShippingFee(subtotal - discount,
      normalizeShippingSettings(settings.data?.shipping_settings), contact.customer_city ?? order.customerCity).fee;
    total = Math.round((subtotal - discount + shipping) * 100) / 100;
  }

  const next = { ...current, ...contact, items, total_mad: total };
  if (JSON.stringify(current) === JSON.stringify(next)) return askAgain();
  const original = row.original_checkout_json ?? {
    ...current, notes: row.notes, shipping_fee: row.shipping_fee,
    discount_mad: row.discount_mad, coupon_code: row.coupon_code,
    custom_fields: row.custom_fields, custom_fields_summary: row.custom_fields_summary,
  };
  const diff = Object.fromEntries(Object.entries(next).flatMap(([key, value]) =>
    JSON.stringify(original[key]) === JSON.stringify(value) ? [] : [[key, { before: original[key], after: value }]]));
  const token = crypto.randomUUID();
  const checkoutEdits = {
    ...(contact.customer_name ? { full_name: contact.customer_name } : {}),
    ...(contact.customer_phone ? { phone: contact.customer_phone } : {}),
    ...(contact.customer_city ? { city: contact.customer_city } : {}),
    ...(contact.customer_address ? { address: contact.customer_address } : {}),
  };
  const summary = order.customFieldsSummary?.map((entry) => ({
    ...entry, value: checkoutEdits[entry.key as keyof typeof checkoutEdits] ?? entry.value,
  }));
  const { data: updated, error } = await db.from("orders").update({
    ...contact, ...(itemsChanged ? { items } : {}),
    ...(itemsChanged || cityChanged ? { shipping_fee: shipping, discount_mad: discount, total_amount: total, total_mad: total } : {}),
    ...(row.custom_fields ? { custom_fields: { ...row.custom_fields, ...checkoutEdits } } : {}),
    ...(summary ? { custom_fields_summary: summary } : {}),
    original_checkout_json: original, modified_fields_json: diff, was_modified_by_customer: true,
    whatsapp_status: "awaiting_reconfirm", whatsapp_reconfirm_token: token, whatsapp_reconfirm_message_id: null,
    whatsapp_responded_at: new Date().toISOString(),
  }).eq("id", order.id).eq("status", "pending").eq("whatsapp_status", "awaiting_modification")
    .eq("items", JSON.stringify(row.items)).select("*").maybeSingle();
  if (error?.code === "23514") {
    await replyToConversation(db, conversation, textFor(conversation.locale,
      "Cette quantité n’est pas disponible. Quelle autre quantité souhaitez-vous ?", "هاد الكمية ما متوفراش. شحال بغيتي؟"));
    return;
  }
  checkDb(error);
  if (!updated) return;

  checkDb((await db.from("whatsapp_conversations").update({ pending_action: "none", pending_order_id: null })
    .eq("id", conversation.id).eq("pending_order_id", orderId)).error);
  if (itemsChanged) refreshStock();
  try {
    await sendUpdatedRecap(db, conversation, mapRowToCODOrder(updated), token);
  } catch (error) {
    await handOff(db, conversation);
    throw error;
  }
}

export async function handleInbound(db: WhatsAppDb, event: MetaMessage) {
  const phone = normalizeMoroccanPhone(event.from ?? "");
  if (!phone || !event.id) return;

  const epoch = Number(event.timestamp) * 1000;
  const receivedAt = Number.isFinite(epoch) && epoch > 0 && epoch <= Date.now() + 60_000
    ? new Date(epoch).toISOString() : new Date().toISOString();

  if (event.type === "reaction") {
    const reaction = event.reaction;
    if (typeof reaction?.message_id !== "string" || !reaction.message_id.trim() ||
        typeof reaction.emoji !== "string") return;
    const conversation = await getConversation(db, phone, "fr");
    checkDb((await db.rpc("teflook_whatsapp_apply_reaction", {
      thread_id: conversation.id,
      event_wamid: event.id,
      target_wamid: reaction.message_id.trim(),
      reaction_emoji: reaction.emoji.trim(),
      received_at: receivedAt,
    })).error);
    return;
  }

  const payload = event.button?.payload || event.interactive?.button_reply?.id;
  const isAudio = event.type === "audio";
  const messageText = event.text?.body || event.button?.text || event.interactive?.button_reply?.title;
  const body = isAudio ? AUDIO_FALLBACK
    : messageText || payload || `[${event.type || "message"}]`;
  const locale = hasArabicScript(body) ? "ar" : "fr";
  const conversation = await getConversation(db, phone, locale);
  const contextId = event.context?.id;
  const quotedWamid = typeof contextId === "string" && contextId !== event.id ? contextId : null;
  const quoted = quotedWamid
    ? await findQuotedWhatsAppMessage(db, conversation.id, "meta_message_id", quotedWamid) : null;
  const { error: recordError } = await db.from("whatsapp_messages").upsert({
    conversation_id: conversation.id, direction: "inbound", sender_type: "customer",
    body, meta_message_id: event.id, created_at: receivedAt,
    persona_source: isAudio ? "audio_unavailable" : event.text?.body ? "text" : "other",
    ...(isAudio ? { audio_metadata: {
      media_id: event.audio?.id ?? null,
      mime_type: event.audio?.mime_type ?? null,
      is_voice: Boolean(event.audio?.voice),
    } } : {}),
    ...(quotedWamid ? whatsappReplyReference(quoted, quotedWamid) : {}),
  }, { onConflict: "meta_message_id", ignoreDuplicates: true });
  checkDb(recordError);

  if (isAudio && typeof event.audio?.id === "string" && /^\d{1,32}$/.test(event.audio.id)) {
    await archiveWhatsAppAudio(db, event.audio.id, event.id);
  }

  const now = new Date().toISOString();
  const { data: claim, error: claimError } = await db.from("whatsapp_messages")
    .update({ processing_until: new Date(Date.now() + 60_000).toISOString() })
    .eq("meta_message_id", event.id).is("processed_at", null)
    .or(`processing_until.is.null,processing_until.lt.${now}`).select("id, persona_source").maybeSingle();
  checkDb(claimError);
  if (!claim) return;

  try {
    if (isAudio && claim.persona_source !== "audio") {
      const transcript = await transcribeWhatsAppAudio(event.audio?.id);
      if (transcript) {
        checkDb((await db.from("whatsapp_messages").update({ body: transcript, persona_source: "audio" })
          .eq("id", claim.id)).error);
      }
    }
    const action = payload && /^(CONFIRM|MODIFY|CANCEL):(.+)$/.exec(payload);
    const handledText = !action && event.text?.body &&
      await confirmFromInboundText(db, conversation, event.text.body, quoted?.body, event.id, receivedAt);
    if (action) {
      await handleOrderButton(db, conversation, action[1], action[2], event.context?.id);
    } else if (!handledText) {
      const linkedOrder = conversation.pending_order_id ?? conversation.order_id;
      if (linkedOrder) {
        checkDb((await db.from("orders").update({ whatsapp_responded_at: receivedAt })
          .eq("id", linkedOrder).eq("status", "pending").is("whatsapp_responded_at", null)
          .lte("created_at", receivedAt)).error);
      }
      if (conversation.mode === "bot") {
        if (conversation.pending_action === "modifying_order" && event.text?.body) {
          await modifyOrder(db, { ...conversation, locale: hasArabicScript(body) ? "ar" : conversation.locale }, body);
        } else if (!event.text?.body) {
          await handOff(db, conversation);
        } else {
          const replyContext = quotedWamid ? { body, quotedMessage: quoted } : undefined;
          const answer = await answerSupport(db, conversation, replyContext).catch((error): { reply: string; language: WhatsAppLocale } => {
            console.error("WhatsApp support generation failed", error instanceof Error ? error.name : "unknown");
            return { reply: HANDOFF, language: locale };
          });
          const { data: thread, error } = await db.from("whatsapp_conversations").select("mode")
            .eq("id", conversation.id).maybeSingle();
          checkDb(error);
          if (thread?.mode === "bot") {
            if (answer.reply.includes(HANDOFF)) await handOff(db, conversation);
            else await replyToConversation(db, conversation, answer.reply.slice(0, 4096));
          }
        }
      }
    }
    checkDb((await db.from("whatsapp_messages").update({ processed_at: new Date().toISOString(), processing_until: null })
      .eq("id", claim.id)).error);
    return {
      conversation,
      previewText: messageText || event.interactive?.list_reply?.title || event.image?.caption ||
        event.video?.caption || event.document?.caption || "",
    };
  } catch (error) {
    await db.from("whatsapp_messages").update({ processing_until: null }).eq("id", claim.id);
    throw error;
  }
}
