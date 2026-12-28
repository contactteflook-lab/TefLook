import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { mapRowToCODOrder } from "@/lib/cod-service";
import { analyzeWhatsAppConversation } from "@/lib/whatsapp-inbox-analysis";
import { sendWhatsAppReaction, WhatsAppDeliveryError } from "@/lib/whatsapp-cloud";
import { AUDIO_PREVIEW, isWhatsAppAudioMessage, type WhatsAppAudioFields } from "../../../tl-k9x4m-control-7v2p/whatsapp-inbox/audio-message";
import { inboxChipKeys, type InboxChipColors } from "../../../tl-k9x4m-control-7v2p/whatsapp-inbox/filter-chips";
import {
  checkDb, findQuotedWhatsAppMessage, findWhatsAppOrder, listInboxOrders, replyToConversation,
  sendInboxOrderTemplate, whatsappDb, whatsappReplyReference,
} from "@/lib/whatsapp-server";
import {
  isLegacyWhatsAppReaction, normalizeMoroccanPhone, ORDER_TEMPLATES, WHATSAPP_FUNNEL_STAGES, WHATSAPP_QUICK_REACTIONS, WHATSAPP_SITUATIONS,
  whatsAppReactionPreview, whatsAppReplyPreview, type WhatsAppConversation, type WhatsAppCustomList, type WhatsAppMessage, type WhatsAppMessageReaction,
} from "@/lib/whatsapp-types";

export const maxDuration = 60;

const idSchema = z.string().uuid();
const hexColorSchema = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/);
const inboxChipSchema = z.enum(inboxChipKeys);
const pageSize = 100;
const filtersSchema = z.object({
  situation: z.enum(WHATSAPP_SITUATIONS).optional(),
  funnel_stage: z.enum(WHATSAPP_FUNNEL_STAGES).optional(),
  matched_persona_type: z.string().trim().min(1).max(100).optional(),
  chip: inboxChipSchema.optional(),
  listId: idSchema.optional(),
});
const mutationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("read"), id: idSchema, revision: z.number().int().nonnegative() }),
  z.object({ action: z.literal("mode"), id: idSchema, mode: z.enum(["human", "bot"]) }),
  z.object({
    action: z.literal("reply"), id: idSchema, text: z.string().trim().min(1).max(4096),
    replyToMessageId: idSchema.optional(),
  }),
  z.object({
    action: z.literal("send_template"), id: idSchema, orderId: z.string().trim().min(1).max(200),
    kind: z.enum(ORDER_TEMPLATES), locale: z.enum(["fr", "ar"]),
  }),
  z.object({ action: z.literal("reanalyze"), id: idSchema }),
  z.object({ action: z.literal("react"), id: idSchema, messageId: idSchema,
    emoji: z.union([z.enum(WHATSAPP_QUICK_REACTIONS), z.literal("")]) }),
  z.object({ action: z.literal("contact_name"), id: idSchema, name: z.string().trim()
    .min(1).max(120).refine((name) => !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)).nullable() }),
  z.object({
    action: z.literal("create_list"),
    name: z.string().trim().min(1).max(60),
    color: hexColorSchema,
  }),
  z.object({
    action: z.literal("update_list"),
    listId: idSchema,
    name: z.string().trim().min(1).max(60),
    color: hexColorSchema,
  }),
  z.object({ action: z.literal("delete_list"), listId: idSchema }),
  z.object({ action: z.literal("update_chip_color"), chip: inboxChipSchema, color: hexColorSchema }),
  z.object({
    action: z.literal("toggle_conversation_list"),
    id: idSchema,
    listId: idSchema,
    assigned: z.boolean(),
  }),
]);

function isMissingColumnOrTable(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = (err.code || "").toUpperCase();
  const msg = (err.message || "").toLowerCase();
  return (
    code === "42703" ||
    code === "42P01" ||
    code === "PGRST202" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find")
  );
}

type PreviewMessage = Pick<WhatsAppMessage, "body" | "created_at" | "reaction_emoji"> & Pick<WhatsAppAudioFields, "persona_source">;

function formatThreadPreview(thread: WhatsAppConversation, latestMsg?: PreviewMessage) {
  const reactionPreview =
    typeof thread.last_reaction_preview === "string" && thread.last_reaction_preview.trim()
      ? thread.last_reaction_preview.trim()
      : null;
  const reactionAt = thread.last_reaction_at ? Date.parse(String(thread.last_reaction_at)) : 0;
  const msgAt = latestMsg?.created_at ? Date.parse(String(latestMsg.created_at)) : 0;

  if (reactionPreview && reactionAt >= msgAt) {
    return { preview: reactionPreview };
  }
  if (!latestMsg?.body) return { preview: reactionPreview };
  if (isWhatsAppAudioMessage(latestMsg)) return { preview: AUDIO_PREVIEW, previewIsAudio: true };
  if (isLegacyWhatsAppReaction(latestMsg.body)) {
    return { preview: whatsAppReactionPreview(latestMsg.reaction_emoji) };
  }
  return { preview: whatsAppReplyPreview(latestMsg.body) };
}

const forbidden = () => NextResponse.json({ error: "Permission insuffisante." }, { status: 403 });
const failed = () => NextResponse.json({ error: "Le service WhatsApp est indisponible." }, { status: 502 });

type ReactionRow = { message_id: string; reactions: WhatsAppMessageReaction[]; reaction_error?: string | null };

async function readReactions(db: ReturnType<typeof whatsappDb>, id: string, messageIds: string[]): Promise<ReactionRow[]> {
  if (messageIds.length === 0) return [];
  const args = { thread_id: id, message_ids: messageIds };
  const current = await db.rpc("teflook_whatsapp_message_reactions_v2", args);
  const { data, error } = isMissingColumnOrTable(current.error)
    ? await db.rpc("teflook_whatsapp_message_reactions", args) : current;
  if (isMissingColumnOrTable(error)) return [];
  checkDb(error);
  return data ?? [];
}

async function readMemberships(db: ReturnType<typeof whatsappDb>, ids: string[], hasLists: boolean) {
  const memberships: Record<string, string[]> = Object.fromEntries(ids.map((id) => [id, []]));
  if (!ids.length || !hasLists) return memberships;

  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db.from("whatsapp_conversation_lists")
      .select("conversation_id,list_id")
      .in("conversation_id", ids)
      .order("conversation_id").order("list_id")
      .range(offset, offset + pageSize - 1);
    checkDb(error);
    for (const { conversation_id, list_id } of data ?? []) memberships[conversation_id].push(list_id);
    if (!data || data.length < pageSize) return memberships;
  }
}

async function readCustomLists(db: ReturnType<typeof whatsappDb>) {
  const lists: WhatsAppCustomList[] = [];
  const batchSize = 250;
  for (let offset = 0; ; offset += batchSize) {
    const columns = "id,name,color,created_at";
    const counted = await db.from("whatsapp_custom_lists").select(`${columns},whatsapp_conversation_lists(count)`)
      .order("created_at").order("id").range(offset, offset + batchSize - 1);
    if (!counted.error) {
      lists.push(...(counted.data ?? []).map(({ whatsapp_conversation_lists, ...list }) => ({
        ...list, count: whatsapp_conversation_lists?.[0]?.count ?? 0,
      })));
      if ((counted.data?.length ?? 0) < batchSize) return { lists, local: false };
      continue;
    }
    if (!isMissingColumnOrTable(counted.error) && counted.error.code !== "PGRST200") checkDb(counted.error);
    const plain = await db.from("whatsapp_custom_lists").select(columns)
      .order("created_at").order("id").range(offset, offset + batchSize - 1);
    if (offset === 0 && isMissingColumnOrTable(plain.error)) return { lists, local: true };
    checkDb(plain.error);
    lists.push(...plain.data ?? []);
    if ((plain.data?.length ?? 0) < batchSize) return { lists, local: false };
  }
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !auth.permissions.whatsapp_support.view) return forbidden();

  const params = req.nextUrl.searchParams;
  const id = params.get("id");
  const before = params.get("before");
  const beforeId = params.get("beforeId");
  if ((id && !idSchema.safeParse(id).success) ||
      (before && !z.string().datetime({ offset: true }).safeParse(before).success) ||
      (beforeId !== null && (!before || !idSchema.safeParse(beforeId).success))) {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  try {
    const db = whatsappDb();
    const reactionIds = params.get("reactionMessageIds");
    if (reactionIds !== null) {
      const parsed = z.array(idSchema).min(1).max(50).safeParse(reactionIds.split(","));
      if (!id || !parsed.success) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
      return NextResponse.json({ reactions: await readReactions(db, id, parsed.data) });
    }
    if (!id) {
      const assignmentId = params.get("assignmentId");
      if (assignmentId && !idSchema.safeParse(assignmentId).success) {
        return NextResponse.json({ error: "Conversation invalide." }, { status: 400 });
      }
      const filters = filtersSchema.safeParse({
        situation: params.get("situation") ?? undefined,
        funnel_stage: params.get("funnel_stage") ?? undefined,
        matched_persona_type: params.get("matched_persona_type") ?? undefined,
        chip: params.get("chip") ?? undefined,
        listId: params.get("listId") ?? undefined,
      });
      if (!filters.success) return NextResponse.json({ error: "Filtres invalides." }, { status: 400 });

      const page = z.coerce.number().int().min(0).max(1_000_000).safeParse(params.get("page") ?? 0);
      if (!page.success) return NextResponse.json({ error: "Page invalide." }, { status: 400 });
      const listId = filters.data.listId;
      const buildThreadsQuery = (withReactionCols: boolean, activeListId = listId, withReactionFilter = true) => {
        const offset = page.data * pageSize;
        const msgCols = withReactionCols ? "body,created_at,persona_source,reaction_emoji" : "body,created_at,persona_source";
        const listsJoin = activeListId ? ",matching_list:whatsapp_conversation_lists!inner()" : "";
        let q = db.from("whatsapp_conversations")
          .select(`*,latest_message:whatsapp_messages(${msgCols})${listsJoin}`, { count: "exact" })
          .order("last_message_at", { ascending: false }).order("id", { ascending: false })
          .range(offset, offset + pageSize - 1)
          .order("created_at", { ascending: false, referencedTable: "latest_message" })
          .order("id", { ascending: false, referencedTable: "latest_message" })
          .limit(1, { referencedTable: "latest_message" });
        const phone = (params.get("phone") || "").replace(/\D/g, "").replace(/^(?:00212|212|0)/, "");
        if (phone) q = q.ilike("phone", `%${phone}%`);
        if (filters.data.situation) q = q.eq("situation", filters.data.situation);
        if (filters.data.funnel_stage) q = q.eq("funnel_stage", filters.data.funnel_stage);
        if (filters.data.matched_persona_type) {
          q = q.eq("matched_persona_type", filters.data.matched_persona_type);
        }
        if (filters.data.chip === "unread") {
          q = q.gt("unread_count", 0);
        } else if (filters.data.chip === "to_confirm") {
          q = q.in("situation", [
            "Nouvelle demande",
            "En attente client",
            "Objection / Hésitation",
            "Intervention humaine",
          ]);
        } else if (filters.data.chip === "confirmed") {
          q = q.or('situation.eq.Confirmé,funnel_stage.in.("Commande Confirmée","Expédiée / Livrée")');
        }
        if (activeListId) q = q.eq("matching_list.list_id", activeListId);
        if (filters.data.chip === "reacted" && withReactionFilter) q = q.not("last_reaction_at", "is", null);
        return q.overrideTypes<(WhatsAppConversation & { latest_message: PreviewMessage[] })[], { merge: false }>();
      };

      const [threadsRes, personaTypes, catalog, chipColorsRes, reactedCountRes] = await Promise.all([
        buildThreadsQuery(true),
        db.rpc("teflook_whatsapp_persona_types"),
        readCustomLists(db),
        db.from("whatsapp_inbox_filter_colors").select("chip_key,color"),
        db.from("whatsapp_conversations").select("id", { count: "exact", head: true }).not("last_reaction_at", "is", null),
      ]);
      const { lists: customLists, local: localLists } = catalog;
      if (!isMissingColumnOrTable(reactedCountRes.error)) checkDb(reactedCountRes.error);
      const reactionsAvailable = !isMissingColumnOrTable(reactedCountRes.error);
      const usableListId = localLists ? "" : listId;
      const initialThreads = localLists && listId ? await buildThreadsQuery(true, usableListId, reactionsAvailable) : threadsRes;
      const threads = isMissingColumnOrTable(initialThreads.error)
        ? await buildThreadsQuery(false, usableListId, reactionsAvailable) : initialThreads;
      checkDb(threads.error);
      checkDb(personaTypes.error);
      const chipColors: InboxChipColors = {};
      if (!isMissingColumnOrTable(chipColorsRes.error)) {
        checkDb(chipColorsRes.error);
        for (const { chip_key, color } of chipColorsRes.data ?? []) {
          const key = inboxChipSchema.safeParse(chip_key);
          if (key.success) chipColors[key.data] = color;
        }
      }
      const rows = filters.data.chip === "reacted" && !reactionsAvailable ? [] : threads.data ?? [];
      const membershipIds = [...new Set([...rows.map(({ id }) => id), ...(assignmentId ? [assignmentId] : [])])];
      const memberships = await readMemberships(db, membershipIds, customLists.length > 0)
        .catch((error) => {
          console.error("WhatsApp inbox list memberships read failed", error);
          return null;
        });
      return NextResponse.json({
        threads: rows.map(({ latest_message, ...thread }) => ({
          ...thread,
          ...formatThreadPreview(thread, latest_message?.[0]),
        })),
        personaTypes: personaTypes.data,
        customLists,
        localLists,
        total: filters.data.chip === "reacted" && !reactionsAvailable ? 0 : threads.count ?? 0,
        reactedCount: reactedCountRes.count ?? 0,
        chipColors,
        memberships,
      }, { headers: { "Cache-Control": "private, no-store" } });
    }

    const buildMessagesQuery = (withReactions: boolean, withAudioMetadata = true) => {
      const columns = "id,direction,sender_type,body,meta_message_id,created_at,delivery_state,delivery_error,reply_to_message_id,reply_to_wamid,reply_to_preview,persona_source";
      const cols = columns + (withAudioMetadata ? ",audio_metadata" : "") +
        (withReactions ? ",reactions,reaction_emoji,reaction_target_wamid" : "");
      const base = db.from("whatsapp_messages")
        .select(cols)
        .eq("conversation_id", id)
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(51);
      const query = before && beforeId
        ? base.or(`created_at.lt."${before}",and(created_at.eq."${before}",id.lt.${beforeId})`)
        : before ? base.lt("created_at", before) : base;
      return query.overrideTypes<(WhatsAppMessage & WhatsAppAudioFields)[], { merge: false }>();
    };

    const readMessages = async (withReactions: boolean) => {
      const result = await buildMessagesQuery(withReactions);
      return isMissingColumnOrTable(result.error) && result.error?.message.includes("audio_metadata")
        ? buildMessagesQuery(withReactions, false)
        : result;
    };

    const [thread, historyRes, convListsRes] = await Promise.all([
      db.from("whatsapp_conversations").select("*").eq("id", id).maybeSingle(),
      readMessages(true),
      db.from("whatsapp_conversation_lists").select("list_id").eq("conversation_id", id),
    ]);
    let history = historyRes;
    if (isMissingColumnOrTable(history.error)) {
      history = await readMessages(false);
    }
    checkDb(thread.error);
    checkDb(history.error);
    if (!thread.data) return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
    const listIds = isMissingColumnOrTable(convListsRes.error)
      ? []
      : (checkDb(convListsRes.error), (convListsRes.data ?? []).map((r) => String(r.list_id)));
    const page = history.data ?? [];
    const messages = page.slice(0, 50).reverse();
    const [reactions, orders] = await Promise.all([
      readReactions(db, id, messages.map((message) => message.id)),
      before ? [] : listInboxOrders(db, thread.data.phone),
    ]);
    const reactionsByMessage = new Map(reactions.map((row) => [row.message_id, row]));
    return NextResponse.json({
      thread: { ...thread.data, list_ids: listIds },
      messages: messages.map((message) => ({
        ...message, reactions: reactionsByMessage.get(message.id)?.reactions ?? message.reactions ?? [],
        reaction_error: reactionsByMessage.get(message.id)?.reaction_error,
      })),
      hasOlder: page.length > 50,
      orders,
    });
  } catch (error) {
    console.error("WhatsApp inbox read failed", error);
    return failed();
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !auth.permissions.whatsapp_support.view) return forbidden();
  const parsed = mutationSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const body = parsed.data;
  if (body.action !== "read" && !auth.isSuperAdmin && !auth.permissions.whatsapp_support.edit) return forbidden();

  try {
    const db = whatsappDb();
    if (body.action === "read") {
      checkDb((await db.from("whatsapp_conversations").update({ unread_count: 0 })
        .eq("id", body.id).eq("inbound_revision", body.revision)).error);
    } else if (body.action === "mode") {
      checkDb((await db.from("whatsapp_conversations").update({ mode: body.mode }).eq("id", body.id)).error);
    } else if (body.action === "contact_name") {
      const { data, error } = await db.from("whatsapp_conversations").update({ manual_contact_name: body.name })
        .eq("id", body.id).select("id").maybeSingle();
      checkDb(error);
      if (!data) return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
    } else if (body.action === "update_chip_color") {
      const color = body.color.toUpperCase();
      const { error } = await db
        .from("whatsapp_inbox_filter_colors")
        .upsert({ chip_key: body.chip, color }, { onConflict: "chip_key" });
      checkDb(error);
      return NextResponse.json({ success: true, color });
    } else if (body.action === "create_list") {
      const { data, error } = await db
        .from("whatsapp_custom_lists")
        .insert({ name: body.name, color: body.color })
        .select("*")
        .single();
      checkDb(error);
      return NextResponse.json({ success: true, list: data });
    } else if (body.action === "update_list") {
      const { data, error } = await db
        .from("whatsapp_custom_lists")
        .update({ name: body.name, color: body.color })
        .eq("id", body.listId)
        .select("*")
        .single();
      checkDb(error);
      return NextResponse.json({ success: true, list: data });
    } else if (body.action === "delete_list") {
      const { error } = await db
        .from("whatsapp_custom_lists")
        .delete()
        .eq("id", body.listId);
      checkDb(error);
      return NextResponse.json({ success: true });
    } else if (body.action === "toggle_conversation_list") {
      if (body.assigned) {
        const { error } = await db
          .from("whatsapp_conversation_lists")
          .upsert(
            { conversation_id: body.id, list_id: body.listId },
            { onConflict: "conversation_id,list_id", ignoreDuplicates: true }
          );
        checkDb(error);
      } else {
        const { error } = await db
          .from("whatsapp_conversation_lists")
          .delete()
          .eq("conversation_id", body.id)
          .eq("list_id", body.listId);
        checkDb(error);
      }
      return NextResponse.json({ success: true });
    } else if (body.action === "reanalyze") {
      const result = await analyzeWhatsAppConversation(db, body.id);
      if (result.status === "missing") return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
      if (result.status === "superseded") {
        return NextResponse.json({ error: "La conversation a changé pendant l’analyse. Relancez l’analyse." }, { status: 409 });
      }
      return NextResponse.json({ success: true, source: result.source });
    } else {
      const { data, error } = await db.from("whatsapp_conversations").select("*").eq("id", body.id).maybeSingle();
      checkDb(error);
      const conversation = data as WhatsAppConversation | null;
      if (!conversation) return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
      if (body.action === "react") {
        const { data: target, error } = await db.from("whatsapp_messages").select("meta_message_id,body,created_at,direction")
          .eq("conversation_id", conversation.id).eq("id", body.messageId).maybeSingle();
        checkDb(error);
        if (!target?.meta_message_id || target.direction !== "inbound" || isLegacyWhatsAppReaction(target.body)) {
          return NextResponse.json({ error: "Ce message ne permet pas les réactions WhatsApp." }, { status: 422 });
        }
        if (Date.now() - Date.parse(target.created_at) >= 30 * 24 * 60 * 60_000) {
          return NextResponse.json({ error: "Ce message date de plus de 30 jours." }, { status: 409 });
        }
        const operationId = `reaction:${crypto.randomUUID()}`;
        const { data: started, error: pendingError } = await db.rpc("teflook_whatsapp_begin_admin_reaction", {
          thread_id: conversation.id, operation_id: operationId, message_wamid: target.meta_message_id, reaction_emoji: body.emoji,
        });
        if (isMissingColumnOrTable(pendingError)) {
          return NextResponse.json({ error: "Les réactions sortantes sont indisponibles tant que le schéma Supabase n’est pas à jour." }, { status: 503 });
        }
        checkDb(pendingError);
        if (!started) return NextResponse.json({ error: "Une réaction est déjà en cours d’envoi pour ce message." }, { status: 409 });
        const recipient = conversation.phone;
        async function finish(providerId: string | null, failure: string | null) {
          const args = {
            operation_id: operationId, provider_id: providerId, failure, recipient_phone: recipient,
          };
          let result = await db.rpc("teflook_whatsapp_finish_admin_reaction", args);
          if (result.error) result = await db.rpc("teflook_whatsapp_finish_admin_reaction", args);
          checkDb(result.error);
          return result.data;
        }
        let providerId: string;
        try {
          providerId = await sendWhatsAppReaction(conversation.phone, target.meta_message_id, body.emoji, operationId);
        } catch (error) {
          const detail = error instanceof WhatsAppDeliveryError ? error.message : "Envoi de la réaction WhatsApp indisponible.";
          if (error instanceof WhatsAppDeliveryError && error.httpStatus >= 400 && error.httpStatus < 500) {
            await finish(null, detail);
          }
          return NextResponse.json({ error: detail }, { status: 502 });
        }
        if (await finish(providerId, null) !== "accepted") {
          return NextResponse.json({ error: "WhatsApp n’a pas accepté la réaction." }, { status: 502 });
        }
        const [reaction] = await readReactions(db, conversation.id, [body.messageId]);
        return NextResponse.json({ success: true, reaction });
      }
      if (body.action === "send_template") {
        const row = await findWhatsAppOrder(db, body.orderId);
        if (row?.payment_method?.toUpperCase() !== "COD"
          || normalizeMoroccanPhone(row.customer_phone ?? "") !== conversation.phone) {
          return NextResponse.json({ error: "Commande introuvable pour ce contact." }, { status: 404 });
        }
        const result = await sendInboxOrderTemplate(db, conversation, mapRowToCODOrder(row), body.kind, body.locale);
        return result.error ? NextResponse.json({ error: result.error }, { status: 502 }) : NextResponse.json({ success: true });
      }
      if (conversation.mode !== "human") {
        return NextResponse.json({ error: "Prenez le relais avant de répondre." }, { status: 409 });
      }
      if (!conversation.last_inbound_at || Date.now() - Date.parse(conversation.last_inbound_at) >= 24 * 60 * 60_000) {
        return NextResponse.json({ error: "La fenêtre de réponse WhatsApp de 24 h est fermée." }, { status: 409 });
      }
      const quoted = body.replyToMessageId
        ? await findQuotedWhatsAppMessage(db, conversation.id, "id", body.replyToMessageId) : null;
      if (body.replyToMessageId && !quoted) {
        return NextResponse.json({ error: "Message cité introuvable dans cette conversation." }, { status: 404 });
      }
      await replyToConversation(db, conversation, body.text, "admin", quoted ? whatsappReplyReference(quoted) : undefined);
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("WhatsApp inbox update failed", error);
    return failed();
  }
}
