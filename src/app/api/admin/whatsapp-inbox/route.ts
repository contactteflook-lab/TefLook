import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { mapRowToCODOrder } from "@/lib/cod-service";
import { analyzeWhatsAppConversation } from "@/lib/whatsapp-inbox-analysis";
import {
  checkDb, findQuotedWhatsAppMessage, findWhatsAppOrder, listInboxOrders, replyToConversation,
  sendInboxOrderTemplate, whatsappDb, whatsappReplyReference,
} from "@/lib/whatsapp-server";
import {
  normalizeMoroccanPhone, ORDER_TEMPLATES, WHATSAPP_FUNNEL_STAGES, WHATSAPP_SITUATIONS, whatsAppReplyPreview,
  type WhatsAppConversation,
} from "@/lib/whatsapp-types";

export const maxDuration = 60;

const idSchema = z.string().uuid();
const filtersSchema = z.object({
  situation: z.enum(WHATSAPP_SITUATIONS).optional(),
  funnel_stage: z.enum(WHATSAPP_FUNNEL_STAGES).optional(),
  matched_persona_type: z.string().trim().min(1).max(100).optional(),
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
  z.object({ action: z.literal("contact_name"), id: idSchema, name: z.string().trim()
    .min(1).max(120).refine((name) => !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)).nullable() }),
]);

const forbidden = () => NextResponse.json({ error: "Permission insuffisante." }, { status: 403 });
const failed = () => NextResponse.json({ error: "Le service WhatsApp est indisponible." }, { status: 502 });

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !auth.permissions.whatsapp_support.view) return forbidden();

  const params = req.nextUrl.searchParams;
  const id = params.get("id");
  const before = params.get("before");
  if ((id && !idSchema.safeParse(id).success) || (before && !z.string().datetime({ offset: true }).safeParse(before).success)) {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }

  try {
    const db = whatsappDb();
    if (!id) {
      const filters = filtersSchema.safeParse({
        situation: params.get("situation") ?? undefined,
        funnel_stage: params.get("funnel_stage") ?? undefined,
        matched_persona_type: params.get("matched_persona_type") ?? undefined,
      });
      if (!filters.success) return NextResponse.json({ error: "Filtres invalides." }, { status: 400 });
      let query = db.from("whatsapp_conversations")
        .select("*,latest_message:whatsapp_messages(body)")
        .order("last_message_at", { ascending: false })
        .limit(100)
        .order("created_at", { ascending: false, referencedTable: "latest_message" })
        .order("id", { ascending: false, referencedTable: "latest_message" })
        .limit(1, { referencedTable: "latest_message" });
      const phone = (params.get("phone") || "").replace(/\D/g, "").replace(/^(?:00212|212|0)/, "");
      if (phone) query = query.ilike("phone", `%${phone}%`);
      for (const [field, value] of Object.entries(filters.data)) {
        if (value !== undefined) query = query.eq(field, value);
      }
      const [threads, personaTypes] = await Promise.all([query, db.rpc("teflook_whatsapp_persona_types")]);
      checkDb(threads.error);
      checkDb(personaTypes.error);
      return NextResponse.json({
        threads: (threads.data ?? []).map(({ latest_message, ...thread }) => ({
          ...thread,
          preview: latest_message[0] ? whatsAppReplyPreview(latest_message[0].body) : null,
        })),
        personaTypes: personaTypes.data,
      });
    }

    const messages = db.from("whatsapp_messages")
      .select("id,direction,sender_type,body,created_at,delivery_state,delivery_error,reply_to_message_id,reply_to_wamid,reply_to_preview")
      .eq("conversation_id", id).order("created_at", { ascending: false }).limit(51);
    const [thread, history] = await Promise.all([
      db.from("whatsapp_conversations").select("*").eq("id", id).maybeSingle(),
      before ? messages.lt("created_at", before) : messages,
    ]);
    checkDb(thread.error);
    checkDb(history.error);
    if (!thread.data) return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
    const page = history.data ?? [];
    const orders = before ? [] : await listInboxOrders(db, thread.data.phone);
    return NextResponse.json({ thread: thread.data, messages: page.slice(0, 50).reverse(), hasOlder: page.length > 50, orders });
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
