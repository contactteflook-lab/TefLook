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
    <div className="min-h-screen bg-[#FAF8F5] text-[#1A3C34] flex items-center justify-center px-4 py-16">
      <main className="w-full max-w-lg rounded-3xl border border-[#4B9393]/15 bg-white p-8 text-center shadow-sm space-y-4">
        <h1 className="font-display text-2xl font-bold text-[#1A3C34]">Votre commande TefLook</h1>
        <p className="text-sm text-[#1A3C34]/70">Aucune commande récente n&apos;a été trouvée dans ce navigateur.</p>
        <Link
          href="/"
          className="inline-flex items-center justify-center rounded-xl bg-[#4B9393] px-5 py-3 text-sm font-bold text-white hover:bg-[#3d7c7c] transition-colors"
        >
          Retour à la boutique
        </Link>
      </main>
    </div>
  );
}
