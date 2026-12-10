import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { checkDb, replyToConversation, whatsappDb } from "@/lib/whatsapp-server";
import type { WhatsAppConversation } from "@/lib/whatsapp-types";

const idSchema = z.string().uuid();
const mutationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("read"), id: idSchema, revision: z.number().int().nonnegative() }),
  z.object({ action: z.literal("mode"), id: idSchema, mode: z.enum(["human", "bot"]) }),
  z.object({ action: z.literal("reply"), id: idSchema, text: z.string().trim().min(1).max(4096) }),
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
      let query = db.from("whatsapp_conversations").select("*").order("last_message_at", { ascending: false }).limit(100);
      const phone = (params.get("phone") || "").replace(/\D/g, "").replace(/^(?:00212|212|0)/, "");
      if (phone) query = query.ilike("phone", `%${phone}%`);
      const { data, error } = await query;
      checkDb(error);
      return NextResponse.json({ threads: data });
    }

    const messages = db.from("whatsapp_messages")
      .select("id,direction,sender_type,body,created_at,delivery_state")
      .eq("conversation_id", id).order("created_at", { ascending: false }).limit(51);
    const [thread, history] = await Promise.all([
      db.from("whatsapp_conversations").select("*").eq("id", id).maybeSingle(),
      before ? messages.lt("created_at", before) : messages,
    ]);
    checkDb(thread.error);
    checkDb(history.error);
    if (!thread.data) return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
    const page = history.data ?? [];
    return NextResponse.json({ thread: thread.data, messages: page.slice(0, 50).reverse(), hasOlder: page.length > 50 });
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
    } else {
      const { data, error } = await db.from("whatsapp_conversations").select("*").eq("id", body.id).maybeSingle();
      checkDb(error);
      const conversation = data as WhatsAppConversation | null;
      if (!conversation) return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
      if (conversation.mode !== "human") {
        return NextResponse.json({ error: "Prenez le relais avant de répondre." }, { status: 409 });
      }
      if (!conversation.last_inbound_at || Date.now() - Date.parse(conversation.last_inbound_at) >= 24 * 60 * 60_000) {
        return NextResponse.json({ error: "La fenêtre de réponse WhatsApp de 24 h est fermée." }, { status: 409 });
      }
      await replyToConversation(db, conversation, body.text, "admin");
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("WhatsApp inbox update failed", error);
    return failed();
  }
}
