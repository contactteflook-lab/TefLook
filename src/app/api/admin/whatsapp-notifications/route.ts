import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApiAuth } from "@/lib/admin-auth-server";
import { readWhatsAppNotifications } from "@/lib/admin-whatsapp-notifications";
import { checkDb, whatsappDb } from "@/lib/whatsapp-server";

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  const orders = auth.isSuperAdmin || auth.permissions.orders.view;
  const inbox = auth.isSuperAdmin || auth.permissions.whatsapp_support.view;
  try {
    return NextResponse.json(await readWhatsAppNotifications(orders, inbox), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("WhatsApp notifications read failed", error);
    return NextResponse.json({ error: "Notifications indisponibles." }, { status: 502 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  const orders = auth.isSuperAdmin || auth.permissions.orders.view;
  const inbox = auth.isSuperAdmin || auth.permissions.whatsapp_support.view;
  if (!orders && !inbox) return NextResponse.json({ error: "Permission insuffisante." }, { status: 403 });
  if (req.headers.get("sec-fetch-site") === "cross-site" ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return NextResponse.json({ error: "Requête non autorisée." }, { status: 403 });
  }
  const parsed = z.object({ id: z.string().uuid().optional() }).strict()
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });

  try {
    const readAt = new Date().toISOString();
    const update = whatsappDb().from("admin_notifications").update({ is_read: true, read_at: readAt }).eq("is_read", false);
    if (parsed.data.id) update.eq("id", parsed.data.id);
    if (!orders) update.eq("type", "whatsapp_handoff");
    if (!inbox) update.neq("type", "whatsapp_handoff");
    checkDb((await update).error);
    return NextResponse.json({ success: true, readAt }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("WhatsApp notification acknowledgement failed", error);
    return NextResponse.json({ error: "Notifications indisponibles." }, { status: 502 });
  }
}
