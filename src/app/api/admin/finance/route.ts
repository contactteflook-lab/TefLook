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
    code === "PGRST204" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table") ||
    msg.includes("could not find the")
  );
}

function resolveOrderTotal(order: Record<string, any>): number {
  const val = Number(order.total_amount ?? order.total_mad ?? 0);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

function resolveDateRange(
  range: string,
  startDateParam?: string | null,
  endDateParam?: string | null
) {
  const now = new Date();
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);

  if (range === "all") {
    const allStart = new Date("2020-01-01T00:00:00.000Z");
    return {
      isAll: true,
      start: allStart,
      end,
      prevStart: null as Date | null,
      prevEnd: null as Date | null,
    };
  }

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

  return { isAll: false, start, end, prevStart, prevEnd };
}

function lookupUnitCost(
  item: Record<string, any>,
  costById: Map<string, number>,
  costByTitle: Map<string, number>,
  bundleCostById?: Map<string, number>,
  bundleCostByTitle?: Map<string, number>
): { cost: number; found: boolean } {
  // 1. Bundle line items: compute exact combined COGS from constituent components first
  if (
    item?.isBundle &&
    Array.isArray(item.bundleComponents) &&
    item.bundleComponents.length > 0
  ) {
    let combined = 0;
    let allFound = true;
    for (const comp of item.bundleComponents) {
      const cid = String(comp?.productId || comp?.product_id || "").trim();
      const cqty = Math.max(1, Number(comp?.quantity || 1));
      const ctitle = String(comp?.title || "").trim().toLowerCase();
      let unitC = 0;
      if (cid && costById.has(cid)) {
        unitC = costById.get(cid) ?? 0;
      } else if (ctitle && costByTitle.has(ctitle)) {
        unitC = costByTitle.get(ctitle) ?? 0;
      }
      if (unitC <= 0) allFound = false;
      combined += unitC * cqty;
    }
    if (combined > 0 || allFound) {
      return { cost: combined, found: combined > 0 };
    }
  }

  const rawBundleId = String(item?.bundleId || "").trim();
  const pid = String(item?.productId || item?.id || "").trim();
  const normalizedBundleId =
    rawBundleId ||
    (pid.startsWith("bundle:") ? pid.slice("bundle:".length).trim() : "");

  if (normalizedBundleId && bundleCostById?.has(normalizedBundleId)) {
    const bc = bundleCostById.get(normalizedBundleId) ?? 0;
    return { cost: bc, found: bc > 0 };
  }

  if (pid && costById.has(pid)) {
    const c = costById.get(pid) ?? 0;
    return { cost: c, found: c > 0 };
  }
  const titleKey = String(item?.title || item?.name || "")
    .trim()
    .toLowerCase();
  if (titleKey && bundleCostByTitle?.has(titleKey)) {
    const bc = bundleCostByTitle.get(titleKey) ?? 0;
    return { cost: bc, found: bc > 0 };
  }
  if (titleKey && costByTitle.has(titleKey)) {
    const c = costByTitle.get(titleKey) ?? 0;
    return { cost: c, found: c > 0 };
  }
  return { cost: 0, found: false };
}

function computePeriodKpis(
  orders: any[],
  expenses: any[],
  costById: Map<string, number>,
  costByTitle: Map<string, number>,
  courierFeePerOrder: number,
  rtoFeePerOrder: number,
  bundleCostById?: Map<string, number>,
  bundleCostByTitle?: Map<string, number>
) {
  let grossRevenueMad = 0; // Non-cancelled gross pipeline
  let deliveredRevenueMad = 0; // Strictly delivered collected revenue
  let pendingCodMad = 0; // Cash en transit (confirmed + preparing + shipped)
  let pendingCallsMad = 0; // Waiting confirmation calls (pending)
  let cancelledMad = 0;
  let returnedMad = 0;

  let totalOrders = 0;
  let pendingCount = 0;
  let confirmedCount = 0; // confirmed + preparing
  let shippedCount = 0;
  let deliveredCount = 0;
  let cancelledCount = 0;
  let returnedCount = 0;
  let cogsMad = 0;
  let deliveredShippingFromOrdersMad = 0;

  const missingCogsTitles = new Set<string>();

  for (const order of orders) {
    totalOrders += 1;
    const total = resolveOrderTotal(order);
    const status = String(order.status || "pending").toLowerCase();

    if (status !== "cancelled") {
      grossRevenueMad += total;
    }

    if (status === "pending") {
      pendingCount += 1;
      pendingCallsMad += total;
    } else if (status === "confirmed" || status === "preparing") {
      confirmedCount += 1;
      pendingCodMad += total;
    } else if (status === "shipped") {
      shippedCount += 1;
      pendingCodMad += total;
    } else if (status === "delivered") {
      deliveredCount += 1;
      deliveredRevenueMad += total;

      const orderShipping = Number(order.shipping_fee);
      deliveredShippingFromOrdersMad +=
        Number.isFinite(orderShipping) && orderShipping > 0
          ? orderShipping
          : courierFeePerOrder;

      const items = Array.isArray(order.items) ? order.items : [];
      for (const item of items) {
        const qty = Math.max(1, Number(item?.quantity || 1));
        const { cost, found } = lookupUnitCost(
          item,
          costById,
          costByTitle,
          bundleCostById,
          bundleCostByTitle
        );
        cogsMad += cost * qty;
        if (!found) {
          const itemTitle = String(item?.title || item?.name || "").trim();
          if (itemTitle) missingCogsTitles.add(itemTitle);
        }
      }
    } else if (status === "returned") {
      returnedCount += 1;
      returnedMad += total;
    } else if (status === "cancelled") {
      cancelledCount += 1;
      cancelledMad += total;
    }
  }

  // COD operational ratios per specification
  const confirmedGroup = confirmedCount + shippedCount + deliveredCount;
  const confirmationRatePct =
    totalOrders > 0 ? (confirmedGroup / totalOrders) * 100 : 0;

  const dispatchedTotal = shippedCount + deliveredCount + returnedCount;
  const deliveryRatePct =
    dispatchedTotal > 0 ? (deliveredCount / dispatchedTotal) * 100 : 0;
  const rtoRatePct =
    dispatchedTotal > 0 ? (returnedCount / dispatchedTotal) * 100 : 0;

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
    loggedShippingMad > 0 ? loggedShippingMad : deliveredShippingFromOrdersMad;
  const rtoLossMad = returnedCount * rtoFeePerOrder;
  const totalShippingAndRtoMad = shippingFeesMad + rtoLossMad;

  const totalExpensesMad =
    cogsMad + totalShippingAndRtoMad + adSpendMad + otherExpensesMad;
  const grossProfitMad =
    deliveredRevenueMad - cogsMad - totalShippingAndRtoMad;
  const netProfitMad = deliveredRevenueMad - totalExpensesMad;
  const netMarginPct =
    deliveredRevenueMad > 0 ? (netProfitMad / deliveredRevenueMad) * 100 : 0;
  const roas = adSpendMad > 0 ? deliveredRevenueMad / adSpendMad : 0;
  const blendedRoas = adSpendMad > 0 ? grossRevenueMad / adSpendMad : 0;
  const mer = roas;

  return {
    totalOrders,
    pendingCount,
    confirmedCount,
    shippedCount,
    deliveredCount,
    cancelledCount,
    returnedCount,
    grossRevenueMad: Math.round(grossRevenueMad * 100) / 100,
    deliveredRevenueMad: Math.round(deliveredRevenueMad * 100) / 100,
    pendingCodMad: Math.round(pendingCodMad * 100) / 100,
    pendingCallsMad: Math.round(pendingCallsMad * 100) / 100,
    cancelledMad: Math.round(cancelledMad * 100) / 100,
    returnedMad: Math.round(returnedMad * 100) / 100,
    confirmationRatePct: Math.round(confirmationRatePct * 10) / 10,
    deliveryRatePct: Math.round(deliveryRatePct * 10) / 10,
    rtoRatePct: Math.round(rtoRatePct * 10) / 10,
    aovMad: Math.round(aovMad * 100) / 100,
    cogsMad: Math.round(cogsMad * 100) / 100,
    missingCogsCount: missingCogsTitles.size,
    missingCogsSample: Array.from(missingCogsTitles).slice(0, 5),
    shippingFeesMad: Math.round(shippingFeesMad * 100) / 100,
    rtoLossMad: Math.round(rtoLossMad * 100) / 100,
    totalShippingAndRtoMad: Math.round(totalShippingAndRtoMad * 100) / 100,
    loggedShippingMad: Math.round(loggedShippingMad * 100) / 100,
    adSpendMad: Math.round(adSpendMad * 100) / 100,
    otherExpensesMad: Math.round(otherExpensesMad * 100) / 100,
    totalExpensesMad: Math.round(totalExpensesMad * 100) / 100,
    grossProfitMad: Math.round(grossProfitMad * 100) / 100,
    netProfitMad: Math.round(netProfitMad * 100) / 100,
    netMarginPct: Math.round(netMarginPct * 10) / 10,
    mer: Math.round(mer * 100) / 100,
    roas: Math.round(roas * 100) / 100,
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
      Number(url.searchParams.get("shippingPerOrder") ?? 35) || 0
    );
    const rtoFeePerOrder = Math.max(
      0,
      Number(url.searchParams.get("rtoFeePerOrder") ?? 20) || 0
    );

    const { isAll, start, end, prevStart, prevEnd } = resolveDateRange(
      range,
      startDateParam,
      endDateParam
    );

    const db = getDbClient(req);
    const queryStartIso = (prevStart || start).toISOString();
    const endIso = end.toISOString();
    const queryStartDay = (prevStart || start).toISOString().slice(0, 10);
    const endDay = end.toISOString().slice(0, 10);

    let ordersQuery = db
      .from("orders")
      .select(
        "id, created_at, total_mad, total_amount, shipping_fee, status, items, discount_mad, customer_name, customer_city"
      )
      .order("created_at", { ascending: true });

    if (!isAll) {
      ordersQuery = ordersQuery.gte("created_at", queryStartIso).lte("created_at", endIso);
    }

    let expensesQuery = db
      .from("business_expenses")
      .select("*")
      .order("expense_date", { ascending: false });

    if (!isAll) {
      expensesQuery = expensesQuery
        .gte("expense_date", queryStartDay)
        .lte("expense_date", endDay);
    }

    const [firstOrdersRes, productsRes, expensesRes, bundlesRes] = await Promise.all([
      ordersQuery,
      db.from("products").select("*"),
      expensesQuery,
      db.from("product_bundles").select("id, title_fr, title_ar, slug, items"),
    ]);

    let ordersRes = firstOrdersRes;
    // Safe fallback if total_amount or shipping_fee column doesn't exist in an older DB
    if (ordersRes.error && isMissingTableOrCol(ordersRes.error)) {
      let compatQuery = db
        .from("orders")
        .select(
          "id, created_at, total_mad, status, items, discount_mad, customer_name, customer_city"
        )
        .order("created_at", { ascending: true });
      if (!isAll) {
        compatQuery = compatQuery
          .gte("created_at", queryStartIso)
          .lte("created_at", endIso);
      }
      ordersRes = (await compatQuery) as typeof ordersRes;
    }

    const needsMigration = isMissingTableOrCol(expensesRes.error);
    const allOrders = Array.isArray(ordersRes.data) ? ordersRes.data : [];
    const allProducts = Array.isArray(productsRes.data) ? productsRes.data : [];
    const allExpenses =
      !expensesRes.error && Array.isArray(expensesRes.data)
        ? expensesRes.data
        : [];

    const costById = new Map<string, number>();
    const costByTitle = new Map<string, number>();
    const productMetaMap = new Map<
      string,
      { id: string; title: string; priceMad: number; costPrice: number }
    >();
    let productsMissingCostCount = 0;

    for (const p of allProducts) {
      const id = String(p.id);
      const handle = String(p.handle || p.slug || "").trim();
      const costPrice = p.cost_price != null ? Number(p.cost_price) : 0;
      const priceMad = Number(p.price_mad ?? p.price ?? 0);
      const title = String(p.title || p.name || id);
      if (costPrice <= 0) productsMissingCostCount += 1;

      costById.set(id, costPrice);
      if (handle) costById.set(handle, costPrice);
      costByTitle.set(title.trim().toLowerCase(), costPrice);
      productMetaMap.set(id, { id, title, priceMad, costPrice });
    }

    const bundleCostById = new Map<string, number>();
    const bundleCostByTitle = new Map<string, number>();
    if (!bundlesRes.error && Array.isArray(bundlesRes.data)) {
      for (const b of bundlesRes.data) {
        const bid = String(b.id);
        const itemsArr = Array.isArray(b.items) ? b.items : [];
        let combinedCost = 0;
        for (const it of itemsArr) {
          const cid = String(it?.product_id ?? it?.productId ?? "").trim();
          const qty = Math.max(1, Number(it?.quantity ?? 1) || 1);
          combinedCost += (costById.get(cid) ?? 0) * qty;
        }
        bundleCostById.set(bid, combinedCost);
        if (b.slug) bundleCostById.set(String(b.slug), combinedCost);
        if (b.title_fr) {
          bundleCostByTitle.set(String(b.title_fr).trim().toLowerCase(), combinedCost);
        }
        if (b.title_ar) {
          bundleCostByTitle.set(String(b.title_ar).trim().toLowerCase(), combinedCost);
        }
      }
    }

    const startMs = start.getTime();
    const endMs = end.getTime();

    const currentOrders = isAll
      ? allOrders
      : allOrders.filter((o) => {
          const t = new Date(o.created_at).getTime();
          return t >= startMs && t <= endMs;
        });

    const prevOrders =
      !isAll && prevStart && prevEnd
        ? allOrders.filter((o) => {
            const t = new Date(o.created_at).getTime();
            return t >= prevStart.getTime() && t <= prevEnd.getTime();
          })
        : [];

    const effectiveStartDate = (() => {
      if (!isAll) return start;
      if (currentOrders.length > 0) {
        return new Date(currentOrders[0].created_at);
      }
      const d = new Date(end);
      d.setDate(d.getDate() - 29);
      return d;
    })();

    const curStartDay = effectiveStartDate.toISOString().slice(0, 10);
    const curEndDay = end.toISOString().slice(0, 10);

    const currentExpenses = isAll
      ? allExpenses
      : allExpenses.filter(
          (e) => e.expense_date >= curStartDay && e.expense_date <= curEndDay
        );
    const prevExpenses =
      !isAll && prevStart && prevEnd
        ? allExpenses.filter((e) => {
            const ps = prevStart.toISOString().slice(0, 10);
            const pe = prevEnd.toISOString().slice(0, 10);
            return e.expense_date >= ps && e.expense_date <= pe;
          })
        : [];

    const kpis = computePeriodKpis(
      currentOrders,
      currentExpenses,
      costById,
      costByTitle,
      courierFeePerOrder,
      rtoFeePerOrder,
      bundleCostById,
      bundleCostByTitle
    );
    const previousKpis =
      !isAll && prevStart && prevEnd
        ? computePeriodKpis(
            prevOrders,
            prevExpenses,
            costById,
            costByTitle,
            courierFeePerOrder,
            rtoFeePerOrder,
            bundleCostById,
            bundleCostByTitle
          )
        : null;

    // 1. Time-series Curve Data (auto-granularity: daily up to 45d, weekly beyond 45d)
    const spanDays = Math.max(
      1,
      Math.ceil((endMs - effectiveStartDate.getTime()) / 86_400_000)
    );
    const useWeeklyBuckets = spanDays > 45;

    const getBucketKey = (isoDate: string) => {
      const dayStr = String(isoDate || "").slice(0, 10);
      if (!useWeeklyBuckets) return dayStr;
      const dt = new Date(`${dayStr}T00:00:00.000Z`);
      if (Number.isNaN(dt.getTime())) return dayStr;
      const dayOfWeek = dt.getUTCDay() || 7; // Mon=1..Sun=7
      dt.setUTCDate(dt.getUTCDate() - (dayOfWeek - 1));
      return dt.toISOString().slice(0, 10);
    };

    const seriesMap = new Map<
      string,
      {
        date: string;
        grossRevenue: number;
        deliveredRevenue: number;
        expenses: number;
        netProfit: number;
        ordersCount: number;
      }
    >();

    if (!useWeeklyBuckets) {
      const cursor = new Date(effectiveStartDate);
      cursor.setHours(0, 0, 0, 0);
      while (cursor.getTime() <= endMs) {
        const key = cursor.toISOString().slice(0, 10);
        seriesMap.set(key, {
          date: key,
          grossRevenue: 0,
          deliveredRevenue: 0,
          expenses: 0,
          netProfit: 0,
          ordersCount: 0,
        });
        cursor.setDate(cursor.getDate() + 1);
      }
    }

    const ensureBucket = (key: string) => {
      let bucket = seriesMap.get(key);
      if (!bucket) {
        bucket = {
          date: key,
          grossRevenue: 0,
          deliveredRevenue: 0,
          expenses: 0,
          netProfit: 0,
          ordersCount: 0,
        };
        seriesMap.set(key, bucket);
      }
      return bucket;
    };

    for (const o of currentOrders) {
      const key = getBucketKey(String(o.created_at || ""));
      if (!key) continue;
      const bucket = ensureBucket(key);
      const status = String(o.status || "pending").toLowerCase();
      const total = resolveOrderTotal(o);

      bucket.ordersCount += 1;
      if (status !== "cancelled") {
        bucket.grossRevenue += total;
      }

      if (status === "delivered") {
        bucket.deliveredRevenue += total;
        const items = Array.isArray(o.items) ? o.items : [];
        for (const item of items) {
          const qty = Math.max(1, Number(item?.quantity || 1));
          const { cost } = lookupUnitCost(
            item,
            costById,
            costByTitle,
            bundleCostById,
            bundleCostByTitle
          );
          bucket.expenses += cost * qty;
        }
        if (kpis.loggedShippingMad === 0) {
          const ordShip = Number(o.shipping_fee);
          bucket.expenses +=
            Number.isFinite(ordShip) && ordShip > 0
              ? ordShip
              : courierFeePerOrder;
        }
      } else if (status === "returned") {
        bucket.expenses += rtoFeePerOrder;
      }
    }

    for (const exp of currentExpenses) {
      const key = getBucketKey(String(exp.expense_date || ""));
      if (!key) continue;
      const bucket = ensureBucket(key);
      bucket.expenses += Number(exp.amount || 0);
    }

    const dailySeries = Array.from(seriesMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        date: d.date,
        label: useWeeklyBuckets ? `Sem. ${d.date.slice(5)}` : d.date.slice(5),
        grossRevenue: Math.round(d.grossRevenue),
        deliveredRevenue: Math.round(d.deliveredRevenue),
        expenses: Math.round(d.expenses),
        netProfit: Math.round(d.deliveredRevenue - d.expenses),
        ordersCount: d.ordersCount,
      }));

    // 2. COD Status Breakdown for Donut / Bar Chart
    const statusBreakdown = [
      {
        key: "delivered",
        label: "Livrée",
        count: kpis.deliveredCount,
        amountMad: Math.round(kpis.deliveredRevenueMad),
        color: "#10B981",
      },
      {
        key: "in_progress",
        label: "En cours / Expédiée",
        count: kpis.confirmedCount + kpis.shippedCount,
        amountMad: Math.round(kpis.pendingCodMad),
        color: "#2A7B7B",
      },
      {
        key: "pending",
        label: "En attente",
        count: kpis.pendingCount,
        amountMad: Math.round(kpis.pendingCallsMad),
        color: "#F59E0B",
      },
      {
        key: "returned",
        label: "Retour / RTO",
        count: kpis.returnedCount,
        amountMad: Math.round(kpis.returnedMad),
        color: "#F47B56",
      },
      {
        key: "cancelled",
        label: "Annulée",
        count: kpis.cancelledCount,
        amountMad: Math.round(kpis.cancelledMad),
        color: "#EF4444",
      },
    ];

    // 3. Per-Product Profitability (delivered orders)
    const prodStatsMap = new Map<
      string,
      { id: string; title: string; unitsSold: number; revenueMad: number; cogsMad: number }
    >();
    for (const o of currentOrders) {
      if (String(o.status || "").toLowerCase() !== "delivered") continue;
      const items = Array.isArray(o.items) ? o.items : [];
      for (const item of items) {
        const pid = String(item?.productId || item?.title || "unknown");
        const qty = Math.max(1, Number(item?.quantity || 1));
        const unitPrice = Number(item?.price || 0);
        const meta = productMetaMap.get(pid);
        const { cost: unitCost } = lookupUnitCost(
          item,
          costById,
          costByTitle,
          bundleCostById,
          bundleCostByTitle
        );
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
        const marginPct =
          row.revenueMad > 0 ? (netMarginMad / row.revenueMad) * 100 : 0;
        return {
          ...row,
          revenueMad: Math.round(row.revenueMad * 100) / 100,
          cogsMad: Math.round(row.cogsMad * 100) / 100,
          netMarginMad: Math.round(netMarginMad * 100) / 100,
          marginPct: Math.round(marginPct * 10) / 10,
        };
      })
      .sort((a, b) => b.revenueMad - a.revenueMad);

    // 4. Financial Ledger for Delivered & Returned orders (CSV export + Audit table)
    const ledger = currentOrders
      .filter((o) => {
        const s = String(o.status || "").toLowerCase();
        return s === "delivered" || s === "returned";
      })
      .sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      )
      .map((o) => {
        const status = String(o.status || "").toLowerCase();
        const orderTotal = resolveOrderTotal(o);
        const items = Array.isArray(o.items) ? o.items : [];
        let orderCogs = 0;
        let unitsCount = 0;
        const itemLabels: string[] = [];

        for (const item of items) {
          const qty = Math.max(1, Number(item?.quantity || 1));
          unitsCount += qty;
          const title = String(item?.title || item?.name || "Kit");
          itemLabels.push(`${qty}× ${title}`);
          if (status === "delivered") {
            const { cost } = lookupUnitCost(
            item,
            costById,
            costByTitle,
            bundleCostById,
            bundleCostByTitle
          );
            orderCogs += cost * qty;
          }
        }

        const ordShipRaw = Number(o.shipping_fee);
        const shippingCostMad =
          status === "delivered"
            ? Number.isFinite(ordShipRaw) && ordShipRaw > 0
              ? ordShipRaw
              : courierFeePerOrder
            : 0;
        const rtoLossMad = status === "returned" ? rtoFeePerOrder : 0;
        const collectedRevenueMad = status === "delivered" ? orderTotal : 0;
        const netMarginMad =
          collectedRevenueMad - orderCogs - shippingCostMad - rtoLossMad;
        const marginPct =
          collectedRevenueMad > 0
            ? (netMarginMad / collectedRevenueMad) * 100
            : 0;

        return {
          id: String(o.id),
          createdAt: String(o.created_at || ""),
          customerName: String(o.customer_name || "Client COD"),
          customerCity: String(o.customer_city || "Maroc"),
          status,
          itemsSummary: itemLabels.join(" + ") || "Articles",
          unitsCount,
          orderTotalMad: Math.round(orderTotal * 100) / 100,
          collectedRevenueMad: Math.round(collectedRevenueMad * 100) / 100,
          cogsMad: Math.round(orderCogs * 100) / 100,
          shippingCostMad: Math.round(shippingCostMad * 100) / 100,
          rtoLossMad: Math.round(rtoLossMad * 100) / 100,
          netMarginMad: Math.round(netMarginMad * 100) / 100,
          marginPct: Math.round(marginPct * 10) / 10,
        };
      });

    return NextResponse.json(
      {
        needsMigration,
        range: {
          key: range,
          startDate: curStartDay,
          endDate: curEndDay,
          granularity: useWeeklyBuckets ? "weekly" : "daily",
        },
        catalogCogsHealth: {
          totalProducts: allProducts.length,
          productsMissingCostCount,
        },
        kpis,
        previousKpis,
        dailySeries,
        statusBreakdown,
        productProfitability,
        ledger,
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
      return NextResponse.json(
        { error: "Le libellé est obligatoire." },
        { status: 400 }
      );
    }
    if (!["ads", "shipping", "packaging", "software", "other"].includes(category)) {
      return NextResponse.json(
        { error: "Catégorie de dépense invalide." },
        { status: 400 }
      );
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
    return NextResponse.json(
      { error: "Erreur lors de l'ajout de la dépense." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const body = await req.json();
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json(
        { error: "Identifiant dépense requis." },
        { status: 400 }
      );
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (typeof body?.title === "string" && body.title.trim()) {
      updates.title = body.title.trim();
    }
    if (
      ["ads", "shipping", "packaging", "software", "other"].includes(
        body?.category
      )
    ) {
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
    return NextResponse.json(
      { error: "Erreur lors de la modification." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;

  try {
    const id = new URL(req.url).searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json(
        { error: "Identifiant dépense requis." },
        { status: 400 }
      );
    }

    const db = getDbClient(req);
    const { error } = await db.from("business_expenses").delete().eq("id", id);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("DELETE /api/admin/finance exception:", err);
    return NextResponse.json(
      { error: "Erreur lors de la suppression." },
      { status: 500 }
    );
  }
}
