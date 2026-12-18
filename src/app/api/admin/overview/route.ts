import { NextRequest, NextResponse } from "next/server";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { lookupUnitCost } from "@/lib/admin-order-cost";
import {
  DEFAULT_OVERVIEW_PERIOD,
  getOverviewRange,
  OVERVIEW_PERIODS,
  type AdminOverview,
} from "@/lib/admin-overview";
import { isDeliveredPaidOrder, isMissingOrderColumnError, mapRowToCODOrder } from "@/lib/cod-service";
import { createOrderProjection, type ProjectedOrderRow } from "../order-projection";

const headers = { "Cache-Control": "private, no-store" };
const pageSize = 500;
const confirmedStatuses = new Set(["confirmed", "preparing", "shipped", "returned"]);
const recentOrderColumns = [
  "id", "created_at", "customer_name", "customer_phone", "customer_city", "customer_address",
  "notes", "custom_fields", "custom_fields_summary", "items", "total_mad", "shipping_fee",
  "discount_mad", "coupon_code", "checkout_locale", "whatsapp_status", "was_modified_by_customer",
  "modified_fields_json", "status", "risk_level", "confirmation_status",
];
const summaryOrderColumns = ["id", "status", "confirmation_status", "total_mad", "total_amount", "items"];

interface CatalogProduct {
  id: string;
  handle: string | null;
  title: string | null;
  is_active: boolean | null;
  cost_price?: number;
}

async function readPages<T extends { id: string }>(
  readPage: (after: string | undefined) => PromiseLike<{
    data: T[] | null;
    error: { code?: string; message: string } | null;
  }>,
  visit: (row: T) => void,
) {
  let after: string | undefined;
  for (;;) {
    const { data, error } = await readPage(after);
    if (error) throw error;
    if (!data?.length) return;
    for (const row of data) visit(row);
    after = data[data.length - 1].id;
  }
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !auth.permissions.overview.view) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403, headers });
  }

  const requested = req.nextUrl.searchParams.get("period");
  const period = OVERVIEW_PERIODS.find(({ id }) => id === requested)?.id;
  if (requested !== null && !period) {
    return NextResponse.json({ error: "Période invalide." }, { status: 400, headers });
  }
  const range = getOverviewRange(period ?? DEFAULT_OVERVIEW_PERIOD);
  const db = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    ? createServiceRoleSupabaseClient()
    : createRouteSupabaseClient(req).supabase as unknown as ReturnType<typeof createServiceRoleSupabaseClient>;

  try {
    const costById = new Map<string, number>();
    const costByTitle = new Map<string, number>();
    let activeProducts = 0;
    let hasCostColumn = true;
    const catalog = readPages<CatalogProduct>(async (after) => {
      const read = (includeCost: boolean) => {
        const query = db.from("products")
          .select(includeCost ? "id,handle,title,is_active,cost_price" : "id,handle,title,is_active")
          .order("id").limit(pageSize);
        return (after ? query.gt("id", after) : query)
          .overrideTypes<CatalogProduct[], { merge: false }>();
      };
      const result = await read(hasCostColumn);
      if (hasCostColumn && isMissingOrderColumnError(result.error)) {
        hasCostColumn = false;
        return read(false);
      }
      return result;
    }, (product) => {
      if (product.is_active !== false) activeProducts++;
      const cost = Number(product.cost_price) || 0;
      costById.set(product.id, cost);
      if (product.handle) costById.set(product.handle, cost);
      if (product.title) costByTitle.set(product.title.trim().toLowerCase(), cost);
    });

    const sessions = new Set<string>();
    const visits = readPages((after) => {
      const query = db.from("analytics_events").select("id,session_id")
        .gte("created_at", range.start).lt("created_at", range.end)
        .order("id").limit(pageSize);
      return after ? query.gt("id", after) : query;
    }, ({ session_id }) => {
      if (session_id) sessions.add(session_id);
    }).then(() => sessions.size).catch((error) => {
      console.error("Admin overview visits:", error.message);
      return null;
    });

    let expenseTotal = 0;
    const expenses = readPages((after) => {
      const query = db.from("business_expenses").select("id,amount")
        .gte("expense_date", range.startDay).lte("expense_date", range.today)
        .order("id").limit(pageSize);
      return after ? query.gt("id", after) : query;
    }, ({ amount }) => {
      expenseTotal += Number(amount) || 0;
    }).then(() => expenseTotal).catch((error) => {
      // Older databases may have no expense tracking table.
      if (error.code === "42P01" || error.code === "PGRST205") return 0;
      console.error("Admin overview expenses:", error.message);
      return null;
    });

    const ordersInPeriod = (columns: string) => db.from("orders").select(columns)
      .gte("created_at", range.start).lt("created_at", range.end);
    const readRecentOrders = createOrderProjection(recentOrderColumns);
    const readSummaryOrders = createOrderProjection(summaryOrderColumns);
    const [recent, sessionCount, trackedExpenses] = await Promise.all([
      readRecentOrders((columns) => ordersInPeriod(columns)
        .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(5)
        .overrideTypes<ProjectedOrderRow[], { merge: false }>()),
      visits,
      expenses,
      catalog,
    ]);
    if (recent.error) throw recent.error;

    let collectedRevenue = 0;
    let totalOrderValue = 0;
    let orderCount = 0;
    let pendingCount = 0;
    let confirmedCount = 0;
    let deliveredCount = 0;
    let productCosts = 0;
    let missingProductCosts = false;

    await readPages((after) => readSummaryOrders((columns) => {
      const query = ordersInPeriod(columns).order("id").limit(pageSize);
      return (after ? query.gt("id", after) : query)
        .overrideTypes<ProjectedOrderRow[], { merge: false }>();
    }), (order) => {
      const status = String(order.status || "pending").trim().toLowerCase();
      const delivered = isDeliveredPaidOrder(status);
      const total = Number(order.total_mad ?? order.total_amount ?? order.total_price) || 0;
      orderCount++;
      totalOrderValue += total;
      if (status === "pending") pendingCount++;
      if (delivered || confirmedStatuses.has(status) || order.confirmation_status === "confirmed") confirmedCount++;
      if (!delivered) return;

      deliveredCount++;
      collectedRevenue += total;
      const items = Array.isArray(order.items) ? order.items.filter(Boolean) : [];
      if (items.length === 0) missingProductCosts = true;
      for (const item of items) {
        const { cost, found } = lookupUnitCost(item, costById, costByTitle);
        productCosts += cost * Math.max(1, Number(item.quantity) || 1);
        if (!found) missingProductCosts = true;
      }
    });

    const overview: AdminOverview = {
      netProfit: trackedExpenses === null ? null : collectedRevenue - productCosts - trackedExpenses,
      missingProductCosts,
      collectedRevenue,
      orderCount,
      pendingCount,
      confirmationRate: orderCount ? confirmedCount / orderCount : 0,
      deliveryRate: confirmedCount ? deliveredCount / confirmedCount : 0,
      averageOrderValue: orderCount ? totalOrderValue / orderCount : 0,
      visits: sessionCount,
      activeProducts,
      recentOrders: (recent.data ?? []).map(mapRowToCODOrder),
    };
    return NextResponse.json(overview, { headers });
  } catch (error) {
    console.error("Admin overview:", error);
    return NextResponse.json({ error: "Impossible de charger la vue d’ensemble." }, { status: 500, headers });
  }
}
