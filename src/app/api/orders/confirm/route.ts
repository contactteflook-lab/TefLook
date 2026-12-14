import { NextRequest, NextResponse } from "next/server";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { WHATSAPP_ORDER_CHANGE_STATES } from "@/lib/order-confirmation";
import { ORDER_CONFIRMATION_COOKIE, readOrderConfirmationSession } from "@/lib/order-confirmation-session";

export const runtime = "nodejs";

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  if (req.headers.get("sec-fetch-site") === "cross-site" ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return json({ error: "Requête non autorisée." }, 403);
  }

  try {
    const session = readOrderConfirmationSession(req.cookies.get(ORDER_CONFIRMATION_COOKIE)?.value);
    const body = await req.json().catch(() => null);
    if (!session || body?.orderId !== session.orderId) {
      return json({ error: "Cette session de confirmation a expiré." }, 403);
    }

    const db = createServiceRoleSupabaseClient();
    const { data: updated, error: updateError } = await db.from("orders")
      .update({ status: "confirmed", confirmation_status: "confirmed" })
      .eq("id", session.orderId).eq("created_at", session.createdAt).eq("status", "pending")
      .in("confirmation_status", ["pending", "needs_review"])
      .or(`whatsapp_status.is.null,whatsapp_status.not.in.(${WHATSAPP_ORDER_CHANGE_STATES.join(",")})`)
      .select("id").maybeSingle();
    if (updateError) throw updateError;
    if (updated) return json({ confirmationStatus: "confirmed" });

    const { data: order, error } = await db.from("orders").select("status,confirmation_status")
      .eq("id", session.orderId).eq("created_at", session.createdAt).maybeSingle();
    if (error) throw error;
    if (!order) return json({ error: "Commande introuvable." }, 404);
    if (order.confirmation_status === "confirmed" && ["confirmed", "preparing", "shipped", "delivered"].includes(order.status)) {
      return json({ confirmationStatus: "confirmed" });
    }
    return json({ error: "Cette commande ne peut plus être confirmée ici. Contactez-nous sur WhatsApp." }, 409);
  } catch (error) {
    console.error("POST /api/orders/confirm failed", error);
    return json({ error: "Confirmation indisponible. Réessayez dans un instant." }, 500);
  }
}
