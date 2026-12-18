import type { Metadata } from "next";
import { cookies } from "next/headers";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { mapRowToCODOrder } from "@/lib/cod-service";
import { ORDER_CONFIRMATION_COOKIE, readOrderConfirmationSession } from "@/lib/order-confirmation-session";
import { OrderReceipt } from "./order-receipt";
import { ReceiptUnavailable } from "./receipt-unavailable";

export const metadata: Metadata = {
  title: "Merci pour votre commande | TefLook",
  robots: { index: false, follow: false },
};

async function lookupReceipt(session: NonNullable<ReturnType<typeof readOrderConfirmationSession>>) {
  const { data, error } = await createServiceRoleSupabaseClient().from("orders").select("*")
    .eq("id", session.orderId).eq("created_at", session.createdAt).maybeSingle();
  if (error) throw error;
  if (!data) return null;

  const order = mapRowToCODOrder(data);
  const canUpsell = order.status === "pending" && Date.now() - Date.parse(order.createdAt) <= 30 * 60_000;
  return { order, canUpsell };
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
