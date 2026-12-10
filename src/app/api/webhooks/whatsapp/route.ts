import { NextRequest } from "next/server";
import { sameSecret, validWebhookSignature } from "@/lib/whatsapp-cloud";
import { whatsappDb } from "@/lib/whatsapp-server";
import { handleDeliveryStatus, handleInbound } from "@/lib/whatsapp-webhook";

export const runtime = "nodejs";
export const maxDuration = 60;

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
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        if (change.field !== "messages" || !value ||
            value.metadata?.phone_number_id !== process.env.WHATSAPP_PHONE_NUMBER_ID) continue;
        for (const status of value.statuses ?? []) await handleDeliveryStatus(db, status);
        for (const message of value.messages ?? []) await handleInbound(db, message);
      }
    }
    return new Response("OK");
  } catch (error) {
    console.error("WhatsApp webhook processing failed", error);
    return new Response("Processing failed", { status: 500 });
  }
}
