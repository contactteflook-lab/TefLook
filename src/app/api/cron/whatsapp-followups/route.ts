import { NextRequest, NextResponse } from "next/server";
import { sameSecret } from "@/lib/whatsapp-cloud";
import { checkDb, whatsappDb } from "@/lib/whatsapp-server";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !sameSecret(req.headers.get("authorization") || "", `Bearer ${secret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const db = whatsappDb();
    const now = Date.now();
    const cutoff150 = new Date(now - 150 * 60_000).toISOString();
    const { count, error } = await db.from("orders").update({
      whatsapp_status: "needs_call", needs_call_notified_at: new Date(now).toISOString(),
    }, { count: "exact" }).eq("status", "pending").is("whatsapp_responded_at", null)
      .in("whatsapp_status", ["reminder_sent", "sent_fr", "sent_ar"]).lte("whatsapp_first_sent_at", cutoff150);
    checkDb(error);

    return NextResponse.json({ confirmations: 0, reminders: 0, needsCall: count ?? 0, failed: 0 });
  } catch (error) {
    console.error("WhatsApp follow-ups failed", error);
    return NextResponse.json({ error: "Follow-ups failed" }, { status: 500 });
  }
}
