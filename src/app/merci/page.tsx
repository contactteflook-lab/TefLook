import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import { mapRowToCODOrder } from "@/lib/cod-service";
import { ORDER_CONFIRMATION_COOKIE, readOrderConfirmationSession } from "@/lib/order-confirmation-session";
import { OrderReceipt } from "./order-receipt";

export const metadata: Metadata = {
  title: "Merci pour votre commande | TefLook",
  robots: { index: false, follow: false },
};

export default async function MerciPage() {
  const token = (await cookies()).get(ORDER_CONFIRMATION_COOKIE)?.value;
  const session = readOrderConfirmationSession(token);
  if (session) {
    const { data, error } = await createServiceRoleSupabaseClient().from("orders").select("*")
      .eq("id", session.orderId).eq("created_at", session.createdAt).maybeSingle();
    if (error) throw error;
    if (data) {
      const order = mapRowToCODOrder(data);
      return (
        <OrderReceipt
          order={order}
          canUpsell={order.status === "pending" && Date.now() - Date.parse(order.createdAt) <= 30 * 60_000}
        />
      );
    }
  }

  return (
    <main className="mx-auto w-full max-w-lg px-5 py-16 text-center">
      <h1 className="font-display text-2xl font-bold">Votre commande TefLook</h1>
      <p className="my-4">Aucune commande récente dans ce navigateur.</p>
      <Link href="/" className="font-semibold underline">Retour à la boutique</Link>
    </main>
  );
}
