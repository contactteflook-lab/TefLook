import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { limitPublicRequests, publicBody, PublicRequestError } from "@/lib/public-request";
import { calculateShippingFee, normalizeShippingSettings } from "@/lib/site-settings";
import { deliveryEmailKey } from "@/lib/order-delivery-details";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { WHATSAPP_ORDER_CHANGE_STATES } from "@/lib/order-confirmation";
import { ORDER_CONFIRMATION_COOKIE, readOrderConfirmationSession } from "@/lib/order-confirmation-session";

export const runtime = "nodejs";

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

const detailsSchema = z.object({
  phone: z.string().trim().min(8).max(40),
  city: z.string().trim().min(2).max(100).regex(/\p{L}/u).refine((value) => !/[\x00-\x1f\x7f]/.test(value)),
  address: z.string().trim().min(1).max(2000),
  email: z.string().trim().max(254).pipe(z.union([z.string().email(), z.literal("")])),
});

const changeAllowed = `whatsapp_status.is.null,whatsapp_status.not.in.(${WHATSAPP_ORDER_CHANGE_STATES.join(",")})`;

export async function PATCH(req: NextRequest) {
  if (req.headers.get("sec-fetch-site") === "cross-site" ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return json({ error: "Requête non autorisée." }, 403);
  }
  const limited = limitPublicRequests(req, "order-delivery-details", 20);
  if (limited) return limited;
  const invalid = () => json({ error: "Vérifiez vos coordonnées de livraison." }, 400);
  const conflict = () => json({ error: "La commande a changé. Actualisez la page ou contactez-nous sur WhatsApp." }, 409);
  try {
    const session = readOrderConfirmationSession(req.cookies.get(ORDER_CONFIRMATION_COOKIE)?.value);
    const body = await publicBody(req, 16 * 1024, (request) => request.json());
    if (!session || body?.orderId !== session.orderId) {
      return json({ error: "Cette session de confirmation a expiré." }, 403);
    }
    const parsed = detailsSchema.safeParse(body.details);
    if (!parsed.success) return invalid();
    const details = parsed.data;
    const db = createServiceRoleSupabaseClient();

    const [current, shipping, config, security, normalized] = await Promise.all([
      db.from("orders").select("total_mad,shipping_fee,custom_fields,custom_fields_summary")
        .eq("id", session.orderId).eq("created_at", session.createdAt).eq("status", "pending")
        .in("confirmation_status", ["pending", "needs_review"]).or(changeAllowed).maybeSingle(),
      db.from("site_settings").select("shipping_settings").eq("id", "default").maybeSingle(),
      db.from("checkout_fields").select("field_key").eq("field_type", "email").order("display_order"),
      db.from("security_settings").select("block_fake_ma_phones").eq("id", true).maybeSingle(),
      db.rpc("normalize_security_phone", { raw: details.phone }),
    ]);
    for (const { error } of [current, shipping, config, security, normalized]) if (error) throw error;
    const row = current.data;
    if (!row) return conflict();
    const phone = normalized.data as string | null;
    if (!phone) return invalid();
    const lastDigits = phone.slice(-8);
    if (security.data?.block_fake_ma_phones &&
      (!/^\+212[67]\d{8}$/.test(phone) || /^(\d)\1{7}$/.test(lastDigits) ||
       ["12345678", "87654321", "01234567", "98765432"].includes(lastDigits))) return invalid();
    const blocked = await db.from("security_blocklist").select("value").eq("type", "phone").eq("value", phone).maybeSingle();
    if (blocked.error) throw blocked.error;
    if (blocked.data) return invalid();

    const currentFields = row.custom_fields as Record<string, string | boolean> | null;
    const emailKey = deliveryEmailKey(currentFields ?? undefined, (config.data ?? []).map(({ field_key }) => field_key));
    const fields = { ...currentFields, ...details, [emailKey]: details.email };
    if (emailKey !== "email") delete (fields as Record<string, unknown>).email;
    const labels = [
      ["phone", "Téléphone", "الهاتف", details.phone],
      ["city", "Ville", "المدينة", details.city],
      ["address", "Adresse complète", "العنوان الكامل", details.address],
      [emailKey, "E-mail", "البريد الإلكتروني", details.email],
    ];
    const keys = new Set(["email", ...labels.map(([key]) => key)]);
    const summary = (Array.isArray(row.custom_fields_summary) ? row.custom_fields_summary : [])
      .filter((entry) => !keys.has(entry.key))
      .concat(labels.filter(([, , , value]) => value).map(([key, labelFr, labelAr, value]) => ({ key, labelFr, labelAr, value })));
    const subtotal = Math.max(0, Number(row.total_mad) - Number(row.shipping_fee ?? 0));
    const fee = calculateShippingFee(subtotal, normalizeShippingSettings(shipping.data?.shipping_settings), details.city).fee;
    const total = Math.round((subtotal + fee) * 100) / 100;

    let update = db.from("orders").update({
      customer_phone: details.phone, customer_city: details.city, customer_address: details.address,
      custom_fields: fields, custom_fields_summary: summary, shipping_fee: fee, total_mad: total, total_amount: total,
    })
      .eq("id", session.orderId).eq("created_at", session.createdAt).eq("status", "pending")
      .in("confirmation_status", ["pending", "needs_review"]).or(changeAllowed).eq("total_mad", row.total_mad);
    update = currentFields === null ? update.is("custom_fields", null) : update.eq("custom_fields", JSON.stringify(currentFields));
    const { data, error } = await update.select("id").maybeSingle();
    if (error) throw error;
    return data ? json({ details, shippingFee: fee, totalMad: total }) : conflict();
  } catch (error) {
    if (error instanceof PublicRequestError) return json({ error: error.fr }, error.status);
    console.error("PATCH /api/orders/confirm failed");
    return json({ error: "Impossible d’enregistrer vos coordonnées pour le moment." }, 500);
  }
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
      .or(changeAllowed)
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
