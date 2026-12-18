import { NextRequest, NextResponse } from "next/server";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { aggregateAdminClients } from "@/lib/admin-clients";
import { mapRowToCODOrder, type CODOrder } from "@/lib/cod-service";
import { createOrderProjection, type ProjectedOrderRow } from "../order-projection";

const headers = { "Cache-Control": "private, no-store" };
const PAGE_SIZE = 500;
const clientOrderColumns = ["id", "created_at", "customer_name", "customer_phone", "customer_city", "items", "total_mad", "status"];

export async function GET(request: NextRequest) {
  const auth = await requireAdminApiAuth(request);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !auth.permissions.orders.view) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403, headers });
  }

  const db = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    ? createServiceRoleSupabaseClient()
    : createRouteSupabaseClient(request).supabase as unknown as ReturnType<typeof createServiceRoleSupabaseClient>;

  try {
    const orders: CODOrder[] = [];
    const readClientOrders = createOrderProjection(clientOrderColumns);
    let after: string | undefined;
    for (;;) {
      const { data, error } = await readClientOrders((columns) => {
        const query = db.from("orders").select(columns).order("id").limit(PAGE_SIZE);
        return (after ? query.gt("id", after) : query)
          .overrideTypes<ProjectedOrderRow[], { merge: false }>();
      });
      if (error) throw error;
      if (!data.length) break;
      for (const row of data) orders.push(mapRowToCODOrder(row));
      after = String(data[data.length - 1].id);
    }

    return NextResponse.json(aggregateAdminClients(orders), { headers });
  } catch (error) {
    console.error("Admin clients orders:", error);
    return NextResponse.json({ error: "Impossible de charger les clients." }, { status: 500, headers });
  }
}
