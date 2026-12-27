import type { Metadata } from "next";
import { cookies } from "next/headers";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { mapRowToCODOrder } from "@/lib/cod-service";
import { ORDER_CONFIRMATION_COOKIE, readOrderConfirmationSession } from "@/lib/order-confirmation-session";
import { createOrderProjection } from "@/app/api/admin/order-projection";
import { normalizeShippingSettings } from "@/lib/site-settings";
import { deliveryEmailKey } from "@/lib/order-delivery-details";
import { OrderReceipt } from "./order-receipt";
import { ReceiptUnavailable } from "./receipt-unavailable";

export const metadata: Metadata = {
  title: "Merci pour votre commande | TefLook",
  robots: { index: false, follow: false },
};

async function lookupReceipt(session: NonNullable<ReturnType<typeof readOrderConfirmationSession>>) {
  const db = createServiceRoleSupabaseClient();
  const readReceipt = createOrderProjection([
    "id", "created_at", "customer_name", "customer_phone", "customer_city", "items",
    "customer_address", "custom_fields", "whatsapp_status", "total_mad", "shipping_fee", "checkout_locale", "status", "confirmation_status", "custom_fields_summary",
  ]);
  const { data, error } = await readReceipt((columns) =>
    db.from("orders").select(columns)
      .eq("id", session.orderId).eq("created_at", session.createdAt)
      .maybeSingle<Record<string, unknown>>());
  if (error) throw error;
  if (!data) return null;

  const order = mapRowToCODOrder(data);
  const canUpsell = order.status === "pending" && Date.now() - Date.parse(order.createdAt) <= 30 * 60_000;
  const [config, settings] = await Promise.all([
    db.from("checkout_fields").select("field_key").eq("field_type", "email").order("display_order"),
    db.from("site_settings").select("shipping_settings").eq("id", "default").maybeSingle(),
  ]);
  const emailKey = deliveryEmailKey(order.customFields, (config.data ?? []).map(({ field_key }) => field_key));
  const rawEmail = order.customFields?.[emailKey];
  const email = typeof rawEmail === "string" ? rawEmail : "";
  delete order.customFields;
  const cities = normalizeShippingSettings(settings.data?.shipping_settings).city_rates.map(({ city }) => city);
  return { order, canUpsell, email, emailKey, cities };
}

export default async function MerciPage() {
  const token = (await cookies()).get(ORDER_CONFIRMATION_COOKIE)?.value;
  const session = readOrderConfirmationSession(token);
  if (!session) return <ReceiptUnavailable />;

  let receipt: Awaited<ReturnType<typeof lookupReceipt>>;
  try {
    receipt = await lookupReceipt(session);
  } catch {
    console.error("TefLook receipt lookup failed");
    return <ReceiptUnavailable lookupFailed />;
  }

  return receipt ? <OrderReceipt {...receipt} /> : <ReceiptUnavailable />;
}
