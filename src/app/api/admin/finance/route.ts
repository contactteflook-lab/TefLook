import { NextRequest, NextResponse } from "next/server";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

function getDbClient(req: NextRequest) {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return createServiceRoleSupabaseClient();
  }
  return createRouteSupabaseClient(req).supabase as unknown as ReturnType<
    typeof createServiceRoleSupabaseClient
  >;
}

function isMissingTableOrCol(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = (err.code || "").toUpperCase();
  const msg = (err.message || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table")
  );
}

function resolveDateRange(
  range: string,
  startDateParam?: string | null,
  endDateParam?: string | null
) {
  const now = new Date();
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);

  let start = new Date(now);
  start.setHours(0, 0, 0, 0);

  if (range === "today") {
    // start is today 00:00
  } else if (range === "7d") {
    start.setDate(start.getDate() - 6);
  } else if (range === "month") {
    start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  } else if (range === "custom" && startDateParam && endDateParam) {
    const parsedStart = new Date(`${startDateParam}T00:00:00.000Z`);
    const parsedEnd = new Date(`${endDateParam}T23:59:59.999Z`);
    if (!Number.isNaN(parsedStart.getTime()) && !Number.isNaN(parsedEnd.getTime())) {
      start = parsedStart;
      end.setTime(parsedEnd.getTime());
    }
  } else {
    // default 30d
    start.setDate(start.getDate() - 29);
  }

  const durationMs = Math.max(86_400_000, end.getTime() - start.getTime() + 1);
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - durationMs + 1);

  return { start, end, prevStart, prevEnd };
}

function computePeriodKpis(
  orders: any[],
  expenses: any[],
  productCostMap: Map<string, number>,
  courierFeePerOrder: number
) {
  let grossRevenueMad = 0;
  let deliveredRevenueMad = 0;
  let totalOrders = 0;
  let pendingCount = 0;
  let confirmedCount = 0;
  let shippedCount = 0;
  let deliveredCount = 0;
  let cancelledCount = 0;
  let cogsMad = 0;

  for (const order of orders) {
    totalOrders += 1;
    const total = Number(order.total_mad || 0);
    grossRevenueMad += total;
    const status = String(order.status || "pending");
    if (status === "pending") pendingCount += 1;
    else if (status === "confirmed" || status === "preparing") confirmedCount += 1;
    else if (status === "shipped") shippedCount += 1;
    else if (status === "delivered") {
      deliveredCount += 1;
      deliveredRevenueMad += total;
      const items = Array.isArray(order.items) ? order.items : [];
      for (const item of items) {
        const pid = String(item?.productId || "");
        const qty = Math.max(1, Number(item?.quantity || 1));
        const unitCost = productCostMap.get(pid) ?? 0;
        cogsMad += unitCost * qty;
      }
    } else if (status === "cancelled" || status === "returned") {
      cancelledCount += 1;
    }
  }

  const finalizedShipped = deliveredCount + shippedCount + cancelledCount;
  const deliveryRatePct =
    finalizedShipped > 0 ? (deliveredCount / finalizedShipped) * 100 : 0;
  const rtoRatePct =
    finalizedShipped > 0 ? (cancelledCount / finalizedShipped) * 100 : 0;
  const aovMad = deliveredCount > 0 ? deliveredRevenueMad / deliveredCount : 0;

  let adSpendMad = 0;
  let loggedShippingMad = 0;
  let otherExpensesMad = 0;

  for (const exp of expenses) {
    const amt = Number(exp.amount || 0);
    if (exp.category === "ads") adSpendMad += amt;
    else if (exp.category === "shipping") loggedShippingMad += amt;
    else otherExpensesMad += amt;
  }

  const shippingFeesMad =
    loggedShippingMad > 0
      ? loggedShippingMad
      : courierFeePerOrder * (deliveredCount + shippedCount);

  const totalExpensesMad = cogsMad + shippingFeesMad + adSpendMad + otherExpensesMad;
  const grossProfitMad = deliveredRevenueMad - cogsMad - shippingFeesMad;
  const netProfitMad = deliveredRevenueMad - totalExpensesMad;
  const netMarginPct =
    deliveredRevenueMad > 0 ? (netProfitMad / deliveredRevenueMad) * 100 : 0;
  const mer = adSpendMad > 0 ? deliveredRevenueMad / adSpendMad : 0;
  const blendedRoas = adSpendMad > 0 ? grossRevenueMad / adSpendMad : 0;

  return {
    totalOrders,
    pendingCount,
    confirmedCount,
    shippedCount,
    deliveredCount,
    cancelledCount,
    grossRevenueMad: Math.round(grossRevenueMad * 100) / 100,
    deliveredRevenueMad: Math.round(deliveredRevenueMad * 100) / 100,
    deliveryRatePct: Math.round(deliveryRatePct * 10) / 10,
    rtoRatePct: Math.round(rtoRatePct * 10) / 10,
    aovMad: Math.round(aovMad * 100) / 100,
    cogsMad: Math.round(cogsMad * 100) / 100,
    shippingFeesMad: Math.round(shippingFeesMad * 100) / 100,
    loggedShippingMad: Math.round(loggedShippingMad * 100) / 100,
    adSpendMad: Math.round(adSpendMad * 100) / 100,
    otherExpensesMad: Math.round(otherExpensesMad * 100) / 100,
    totalExpensesMad: Math.round(totalExpensesMad * 100) / 100,
    grossProfitMad: Math.round(grossProfitMad * 100) / 100,
    netProfitMad: Math.round(netProfitMad * 100) / 100,
    netMarginPct: Math.round(netMarginPct * 10) / 10,
    mer: Math.round(mer * 100) / 100,
    blendedRoas: Math.round(blendedRoas * 100) / 100,
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (
    !auth.isSuperAdmin &&
    !auth.permissions.funnel_analytics.view &&
    !auth.permissions.orders.view
  ) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }

  try {
    const url = new URL(req.url);
    const range = url.searchParams.get("range") || "30d";
    const startDateParam = url.searchParams.get("startDate");
    const endDateParam = url.searchParams.get("endDate");
    const courierFeePerOrder = Math.max(
      0,
      Number(url.searchParams.get("shippingPerOrder") ?? 35)
    );

    const { start, end, prevStart, prevEnd } = resolveDateRange(
      range,
      startDateParam,
      endDateParam
    );

    const db = getDbClient(req);
    const startIso = prevStart.toISOString();
    const endIso = end.toISOString();
    const startDay = prevStart.toISOString().slice(0, 10);
    const endDay = end.toISOString().slice(0, 10);

    const [ordersRes, productsRes, expensesRes] = await Promise.all([
      db
        .from("orders")
        .select("id, created_at, total_mad, status, items, discount_mad")
        .gte("created_at", startIso)
        .lte("created_at", endIso)
        .order("created_at", { ascending: true }),
      db.from("products").select("*"),
      db
        .from("business_expenses")
        .select("*")
        .gte("expense_date", startDay)
        .lte("expense_date", endDay)
        .order("expense_date", { ascending: false }),
    ]);

    const needsMigration = isMissingTableOrCol(expensesRes.error);
    const allOrders = Array.isArray(ordersRes.data) ? ordersRes.data : [];
    const allProducts = Array.isArray(productsRes.data) ? productsRes.data : [];
    const allExpenses = !expensesRes.error && Array.isArray(expensesRes.data)
      ? expensesRes.data
      : [];

    const productCostMap = new Map<string, number>();
    const productMetaMap = new Map<
      string,
      { id: string; title: string; priceMad: number; costPrice: number }
    >();
    for (const p of allProducts) {
      const id = String(p.id);
      const costPrice = p.cost_price != null ? Number(p.cost_price) : 0;
      const priceMad = Number(p.price_mad ?? p.price ?? 0);
      const title = String(p.title || p.name || id);
      productCostMap.set(id, costPrice);
      productMetaMap.set(id, { id, title, priceMad, costPrice });
    }

    const startMs = start.getTime();
    const endMs = end.getTime();
    const prevStartMs = prevStart.getTime();
    const prevEndMs = prevEnd.getTime();

    const currentOrders = allOrders.filter((o) => {
      const t = new Date(o.created_at).getTime();
      return t >= startMs && t <= endMs;
    });
    const prevOrders = allOrders.filter((o) => {
      const t = new Date(o.created_at).getTime();
      return t >= prevStartMs && t <= prevEndMs;
    });

    const curStartDay = start.toISOString().slice(0, 10);
    const curEndDay = end.toISOString().slice(0, 10);
    const prevStartDay = prevStart.toISOString().slice(0, 10);
    const prevEndDay = prevEnd.toISOString().slice(0, 10);

    const currentExpenses = allExpenses.filter(
      (e) => e.expense_date >= curStartDay && e.expense_date <= curEndDay
    );
    const prevExpenses = allExpenses.filter(
      (e) => e.expense_date >= prevStartDay && e.expense_date <= prevEndDay
    );

    const kpis = computePeriodKpis(
      currentOrders,
      currentExpenses,
      productCostMap,
      courierFeePerOrder
    );
    const previousKpis = computePeriodKpis(
      prevOrders,
      prevExpenses,
      productCostMap,
      courierFeePerOrder
    );

    // Daily Chart Series (Revenue vs Expenses & Net Profit)
    const dailyMap = new Map<
      string,
      { date: string; grossRevenue: number; deliveredRevenue: number; expenses: number; netProfit: number }
    >();
    const cursor = new Date(start);
    cursor.setHours(0, 0, 0, 0);
    while (cursor.getTime() <= endMs) {
      const key = cursor.toISOString().slice(0, 10);
      dailyMap.set(key, {
        date: key,
        grossRevenue: 0,
        deliveredRevenue: 0,
        expenses: 0,
        netProfit: 0,
      });
      cursor.setDate(cursor.getDate() + 1);
    }

    for (const o of currentOrders) {
      const key = String(o.created_at || "").slice(0, 10);
      const bucket = dailyMap.get(key);
      if (!bucket) continue;
      const total = Number(o.total_mad || 0);
      bucket.grossRevenue += total;
      if (o.status === "delivered") {
        bucket.deliveredRevenue += total;
        const items = Array.isArray(o.items) ? o.items : [];
        for (const item of items) {
          const qty = Math.max(1, Number(item?.quantity || 1));
          const unitCost = productCostMap.get(String(item?.productId || "")) ?? 0;
          bucket.expenses += unitCost * qty;
        }
        if (kpis.loggedShippingMad === 0) {
          bucket.expenses += courierFeePerOrder;
        }
      } else if (o.status === "shipped" && kpis.loggedShippingMad === 0) {
        bucket.expenses += courierFeePerOrder;
      }
    }

    for (const exp of currentExpenses) {
      const bucket = dailyMap.get(String(exp.expense_date || ""));
      if (bucket) {
        bucket.expenses += Number(exp.amount || 0);
      }
    }

    const dailySeries = Array.from(dailyMap.values()).map((d) => ({
      ...d,
      grossRevenue: Math.round(d.grossRevenue),
      deliveredRevenue: Math.round(d.deliveredRevenue),
      expenses: Math.round(d.expenses),
      netProfit: Math.round(d.deliveredRevenue - d.expenses),
    }));

    // Per-Product Profitability (based on delivered orders)
    const prodStatsMap = new Map<
      string,
      { id: string; title: string; unitsSold: number; revenueMad: number; cogsMad: number }
    >();
    for (const o of currentOrders) {
      if (o.status !== "delivered") continue;
      const items = Array.isArray(o.items) ? o.items : [];
      for (const item of items) {
        const pid = String(item?.productId || item?.title || "unknown");
        const qty = Math.max(1, Number(item?.quantity || 1));
        const unitPrice = Number(item?.price || 0);
        const meta = productMetaMap.get(pid);
        const unitCost = meta?.costPrice ?? 0;
        const curr = prodStatsMap.get(pid) || {
          id: pid,
          title: meta?.title || String(item?.title || pid),
          unitsSold: 0,
          revenueMad: 0,
          cogsMad: 0,
        };
        curr.unitsSold += qty;
        curr.revenueMad += unitPrice * qty;
        curr.cogsMad += unitCost * qty;
        prodStatsMap.set(pid, curr);
      }
    }

    const productProfitability = Array.from(prodStatsMap.values())
      .map((row) => {
        const netMarginMad = row.revenueMad - row.cogsMad;
        const marginPct = row.revenueMad > 0 ? (netMarginMad / row.revenueMad) * 100 : 0;
        return {
          ...row,
          revenueMad: Math.round(row.revenueMad * 100) / 100,
          cogsMad: Math.round(row.cogsMad * 100) / 100,
          netMarginMad: Math.round(netMarginMad * 100) / 100,
          marginPct: Math.round(marginPct * 10) / 10,
        };
      })
      .sort((a, b) => b.revenueMad - a.revenueMad);

    return NextResponse.json(
      {
        needsMigration,
        range: {
          key: range,
          startDate: curStartDay,
          endDate: curEndDay,
        },
        kpis,
        previousKpis,
        dailySeries,
        productProfitability,
        expenses: currentExpenses,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("GET /api/admin/finance exception:", err);
    return NextResponse.json(
      { error: "Erreur lors du calcul des KPIs financiers." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    const category = body?.category;
    const amount = Number(body?.amount);
    const expenseDate =
      typeof body?.expense_date === "string" && body.expense_date.trim()
        ? body.expense_date.trim()
        : new Date().toISOString().slice(0, 10);
    const notes = typeof body?.notes === "string" ? body.notes.trim() : "";

    if (!title) {
      return NextResponse.json({ error: "Le libellé est obligatoire." }, { status: 400 });
    }
    if (!["ads", "shipping", "packaging", "software", "other"].includes(category)) {
      return NextResponse.json({ error: "Catégorie de dépense invalide." }, { status: 400 });
    }
    if (!Number.isFinite(amount) || amount < 0) {
      return NextResponse.json({ error: "Montant invalide." }, { status: 400 });
    }

    const db = getDbClient(req);
    const { data, error } = await db
      .from("business_expenses")
      .insert([
        {
          title,
          category,
          amount,
          expense_date: expenseDate,
          notes,
          updated_at: new Date().toISOString(),
        },
      ])
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, expense: data }, { status: 201 });
  } catch (err) {
    console.error("POST /api/admin/finance exception:", err);
    return NextResponse.json({ error: "Erreur lors de l'ajout de la dépense." }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json({ error: "Identifiant dépense requis." }, { status: 400 });
    }

    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body?.title === "string" && body.title.trim()) updates.title = body.title.trim();
    if (["ads", "shipping", "packaging", "software", "other"].includes(body?.category)) {
      updates.category = body.category;
    }
    if (body?.amount !== undefined && Number(body.amount) >= 0) {
      updates.amount = Number(body.amount);
    }
    if (typeof body?.expense_date === "string" && body.expense_date.trim()) {
      updates.expense_date = body.expense_date.trim();
    }
    if (typeof body?.notes === "string") {
      updates.notes = body.notes.trim();
    }

    const db = getDbClient(req);
    const { data, error } = await db
      .from("business_expenses")
      .update(updates)
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, expense: data });
  } catch (err) {
    console.error("PATCH /api/admin/finance exception:", err);
    return NextResponse.json({ error: "Erreur lors de la modification." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const id = new URL(req.url).searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json({ error: "Identifiant dépense requis." }, { status: 400 });
    }

    const db = getDbClient(req);
    const { error } = await db.from("business_expenses").delete().eq("id", id);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("DELETE /api/admin/finance exception:", err);
    return NextResponse.json({ error: "Erreur lors de la suppression." }, { status: 500 });
  }
}
