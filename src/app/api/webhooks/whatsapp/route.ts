import { after, NextRequest } from "next/server";
import { ADMIN_WHATSAPP_INBOX_PATH } from "@/lib/admin-config";
import { sendAdminPushNotification } from "@/lib/admin-push-server";
import { normalizeMoroccanPhone, sameSecret, validWebhookSignature } from "@/lib/whatsapp-cloud";
import { analyzeWhatsAppConversation } from "@/lib/whatsapp-inbox-analysis";
import { whatsappDb } from "@/lib/whatsapp-server";
import { whatsAppReplyPreview } from "@/lib/whatsapp-types";
import { handleDeliveryStatus, handleInbound } from "@/lib/whatsapp-webhook";

export const runtime = "nodejs";
export const maxDuration = 60;

const PREVIEW_BY_TYPE: Record<string, string> = {
  audio: "Message vocal",
  image: "Photo",
  video: "Vidéo",
  document: "Document",
  sticker: "Sticker",
  location: "Localisation",
  contacts: "Contact partagé",
};

export function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  const challenge = params.get("hub.challenge");
  if (token && challenge && params.get("hub.mode") === "subscribe" &&
    sameSecret(params.get("hub.verify_token") || "", token)) {
    return new Response(challenge, { headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!validWebhookSignature(raw, req.headers.get("x-hub-signature-256") || "")) {
    return new Response("Forbidden", { status: 403 });
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }
  if (payload?.object !== "whatsapp_business_account") return new Response("OK");

  try {
    const db = whatsappDb();
    const threads = new Map<string, { profile?: string; contact: string; preview: string }>();
    after(async () => {
      await Promise.all([...threads].map(async ([id, { profile, contact, preview }]) => {
        await Promise.all([
          sendAdminPushNotification({
            eventType: "whatsapp_inbound",
            title: `${contact} · WhatsApp`,
            body: preview,
            url: `https://teflook.com${ADMIN_WHATSAPP_INBOX_PATH}?conversation=${encodeURIComponent(id)}`,
            tag: `whatsapp-${id}`,
          }),
          (async () => {
            try {
              const result = await analyzeWhatsAppConversation(db, id, profile);
              if (result.status === "superseded") await analyzeWhatsAppConversation(db, id, profile);
            } catch (error) {
              console.error("WhatsApp inbox analysis failed", id, error instanceof Error ? error.name : "unknown");
            }
          })(),
        ]);
      }));
    });
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        if (change.field !== "messages" || !value ||
            value.metadata?.phone_number_id !== process.env.WHATSAPP_PHONE_NUMBER_ID) continue;
        for (const status of value.statuses ?? []) await handleDeliveryStatus(db, status);
        const contacts = (value.contacts ?? []) as { wa_id?: string; profile?: { name?: string } }[];
        for (const message of value.messages ?? []) {
          const inbound = await handleInbound(db, message);
          if (!inbound) continue;
          const { conversation, previewText } = inbound;
          const { id, phone, manual_contact_name, ai_contact_name } = conversation;
          const profileName = contacts.find(({ wa_id }) => normalizeMoroccanPhone(wa_id ?? "") === phone)?.profile?.name;
          const profile = profileName?.trim() || threads.get(id)?.profile;
          const contact = whatsAppReplyPreview(manual_contact_name ?? "") ||
            whatsAppReplyPreview(profile ?? "") || whatsAppReplyPreview(ai_contact_name ?? "") || `+${phone}`;
          const preview = whatsAppReplyPreview(previewText) ||
            (typeof message.type === "string" && Object.hasOwn(PREVIEW_BY_TYPE, message.type) ? PREVIEW_BY_TYPE[message.type] : "Nouveau message");
          threads.set(id, { profile, contact, preview });
        }
      }
    }
    return new Response("OK");
  } catch (error) {
    console.error("WhatsApp webhook processing failed", error);
    return new Response("Processing failed", { status: 500 });
  }
}
