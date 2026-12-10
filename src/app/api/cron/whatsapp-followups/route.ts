import { NextRequest, NextResponse } from "next/server";
import { mapRowToCODOrder } from "@/lib/cod-service";
import { sameSecret } from "@/lib/whatsapp-cloud";
import { checkDb, deliverOrderTemplate, whatsappDb } from "@/lib/whatsapp-server";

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
    const cutoff90 = new Date(now - 90 * 60_000).toISOString();
    const cutoff150 = new Date(now - 150 * 60_000).toISOString();
    const { count, error } = await db.from("orders").update({
      whatsapp_status: "needs_call", needs_call_notified_at: new Date(now).toISOString(),
    }, { count: "exact" }).eq("status", "pending").is("whatsapp_responded_at", null)
      .in("whatsapp_status", ["reminder_sent", "sent_fr", "sent_ar"]).lte("whatsapp_first_sent_at", cutoff150);
    checkDb(error);

    const queueDeadline = new Date(now - 10 * 60_000).toISOString();
    const [confirmations, reminders, stalled] = await Promise.all([
      db.rpc("teflook_whatsapp_due", {
        dispatch_kind: "confirmation", earliest: queueDeadline, latest: new Date(now - 60_000).toISOString(),
      }),
      db.rpc("teflook_whatsapp_due", { dispatch_kind: "reminder", earliest: cutoff150, latest: cutoff90 }),
      db.from("orders").update({ whatsapp_status: "failed" }).eq("status", "pending")
        .eq("whatsapp_status", "pending").is("whatsapp_responded_at", null).lte("whatsapp_queued_at", queueDeadline),
    ]);
    checkDb(confirmations.error);
    checkDb(reminders.error);
    checkDb(stalled.error);

    let confirmationsSent = 0;
    let remindersSent = 0;
    let failed = 0;
    const jobs = [
      ...(confirmations.data ?? []).map((row: Record<string, unknown>) => ({ row, kind: "confirmation" as const })),
      ...(reminders.data ?? []).map((row: Record<string, unknown>) => ({ row, kind: "reminder" as const })),
    ];
    for (let index = 0; index < jobs.length; index += 15) {
      await Promise.all(jobs.slice(index, index + 15).map(async ({ row, kind }) => {
        try {
          const locale = kind === "reminder" ? (row.whatsapp_status === "sent_ar" ? "ar" : "fr") : undefined;
          if (await deliverOrderTemplate(db, mapRowToCODOrder(row), kind, locale)) {
            if (kind === "confirmation") confirmationsSent++;
            else remindersSent++;
          }
        } catch (error) {
          failed++;
          console.error("WhatsApp follow-up send failed", row.id, error);
        }
      }));
    }
    return NextResponse.json({ confirmations: confirmationsSent, reminders: remindersSent, needsCall: count ?? 0, failed });
  } catch (error) {
    console.error("WhatsApp follow-ups failed", error);
    return NextResponse.json({ error: "Follow-ups failed" }, { status: 500 });
  }
}
