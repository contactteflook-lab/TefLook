import { NextRequest, NextResponse } from "next/server";
import {
  createRouteSupabaseClient,
  createServiceRoleSupabaseClient,
  requireAdminApiAuth,
} from "@/lib/admin-auth-server";
import { lookupUnitCost } from "@/lib/admin-order-cost";
import { normalizeProductCategoryIds, normalizeProductCategorySlugs } from "@/lib/cod-service";
import { CENTER_ORDER_STATUSES, centerOrders } from "../center/orders";
import { DEFAULT_CATEGORIES, validDay, type FinanceCategory, type Transaction, type FinanceCenterData } from "../center/model";
import { resolveChildStoreCategory } from "@/lib/teflook-categories";
import {
  casablancaDay, DEFAULT_COURIER, nonNegative, PERIODS, PILLARS,
  type Expense, type FinanceReport, type FinanceRow, type Period, type PricingProduct,
} from "../model";

const responseHeaders = { "Cache-Control": "private, no-store" };
const pageSize = 500;

function missingFinanceSchema(error: { code?: string } | null) {
  return ["42P01", "42703", "PGRST204", "PGRST205"].includes(error?.code ?? "");
}

async function readRows<Row extends { id: string }>(
  getPage: (after: string | null) => PromiseLike<{
    data: unknown[] | null;
    error: { code?: string; message: string } | null;
  }>,
) {
  const rows: Row[] = [];
  let after: string | null = null;
  for (;;) {
    const { data, error } = await getPage(after);
    if (error) throw error;
    const page = (data ?? []) as Row[];
    if (page.length === 0) return rows;
    rows.push(...page);
    after = page[page.length - 1].id;
  }
}

type CatalogRow = Record<string, unknown> & { id: string };
type Order = {
  id: string; created_at: string; status: string; total_mad: unknown;
  total_amount?: unknown; items: OrderItem[] | null;
};
type OrderItem = Record<string, unknown>;

function toProduct(row: CatalogRow): PricingProduct {
  return {
    id: row.id,
    title: String(row.title || row.name || row.id),
    price: nonNegative(row.price_mad ?? row.price),
    cost: nonNegative(row.cost_price ?? row.cogs),
  };
}

function getStartDay(period: Period, day: string) {
  if (period === "all") return null;
  if (period === "year") return `${day.slice(0, 4)}-01-01`;
  if (period === "month") return `${day.slice(0, 7)}-01`;
  if (period === "today") return day;
  const start = new Date(`${day}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 6);
  return start.toISOString().slice(0, 10);
}

function newRow(id: string, title: string): FinanceRow {
  return { id, title, units: 0, revenue: 0, cogs: 0, courier: 0, overhead: 0 };
}

function aggregate(
  orders: Order[],
  catalog: CatalogRow[],
  categories: CatalogRow[],
  expenses: Expense[],
  expensesAvailable: boolean,
  deliveryFee: number,
  returnFee: number,
): FinanceReport {
  const categoryById = new Map(categories.map((category) => [
    category.id,
    resolveChildStoreCategory(String(category.pillar_key || category.slug || category.name || "")),
  ]));
  const productsById = new Map<string, PricingProduct>();
  const productsByTitle = new Map<string, PricingProduct>();
  const pillarById = new Map<string, string>();
  for (const row of catalog) {
    const product = toProduct(row);
    productsById.set(row.id, product);
    for (const handle of [row.handle, row.slug]) {
      if (handle) productsById.set(String(handle), product);
    }
    productsByTitle.set(product.title.trim().toLowerCase(), product);
    const primaryCategoryId = normalizeProductCategoryIds({
      category_id: row.category_id, category_ids: row.category_ids,
    })[0];
    const primaryCategorySlug = normalizeProductCategorySlugs({
      category: row.category, category_slug: row.category_slug, category_slugs: row.category_slugs,
    })[0];
    const pillar = categoryById.get(primaryCategoryId)
      ?? resolveChildStoreCategory(primaryCategorySlug)
      ?? resolveChildStoreCategory(String(row.category_name || ""));
    if (pillar) pillarById.set(row.id, pillar);
  }

  const costById = new Map([...productsById].map(([key, value]) => [key, value.cost]));
  const costByTitle = new Map([...productsByTitle].map(([key, value]) => [key, value.cost]));
  const shippingExpenses = expenses.filter((expense) => expense.category === "shipping");
  const recordedDeliveryFees = shippingExpenses.length > 0;
  const recordedShipping = shippingExpenses.reduce((sum, expense) => sum + Number(expense.amount), 0);
  const manual = expenses
    .filter((expense) => expense.category !== "shipping")
    .reduce((sum, expense) => sum + Number(expense.amount), 0);
  const delivered = orders.filter((order) => order.status === "delivered").length;
  const deliveryFees = recordedDeliveryFees ? recordedShipping : deliveryFee * delivered;
  const deliveryPerParcel = delivered > 0 ? deliveryFees / delivered : 0;

  const productRows = new Map<string, FinanceRow>();
  const pillarRows = new Map(PILLARS.map((pillar) => [pillar.id as string, newRow(pillar.id, pillar.title)]));
  const missingCosts = new Set<string>();
  let gross = 0;
  let collected = 0;
  let cogs = 0;
  let returned = 0;

  for (const order of orders) {
    const total = nonNegative(order.total_amount ?? order.total_mad);
    gross += total;
    const isDelivered = order.status === "delivered";
    if (!isDelivered && order.status !== "returned") continue;
    if (isDelivered) collected += total;
    else returned += 1;

    const items = Array.isArray(order.items)
      ? order.items.filter((item) => item && typeof item === "object")
      : [];
    const lines = items.length > 0 ? items : [{}];
    const quantities = lines.map((item) => Math.max(1, nonNegative(item.quantity)));
    const values = lines.map((item, index) =>
      nonNegative(item.price ?? item.priceMad ?? item.price_mad) * quantities[index]
    );
    const lineValue = values.reduce((sum, value) => sum + value, 0);
    const quantityTotal = quantities.reduce((sum, value) => sum + value, 0);
    lines.forEach((item, index) => {
      const itemId = String(item.productId || item.product_id || item.id || "").trim();
      const itemTitle = String(item.title || item.name || "").trim();
      const product = productsById.get(itemId) ?? productsByTitle.get(itemTitle.toLowerCase());
      const id = product?.id ?? (itemId || itemTitle.toLowerCase() || "unassigned");
      const title = product?.title ?? (itemTitle || itemId || "Produit non identifié");
      const row = productRows.get(id) ?? newRow(id, title);
      const share = lineValue > 0 ? values[index] / lineValue : quantities[index] / quantityTotal;
      if (isDelivered) {
        const cost = lookupUnitCost({ ...item, productId: itemId }, costById, costByTitle);
        if (!cost.found) missingCosts.add(title);
        const lineCost = cost.cost * quantities[index];
        row.units += lines === items ? quantities[index] : 0;
        row.revenue += total * share;
        row.cogs += lineCost;
        cogs += lineCost;
      }
      row.courier += (isDelivered ? deliveryPerParcel : returnFee) * share;
      productRows.set(id, row);
    });
  }

  const returnFees = returned * returnFee;
  if ((collected === 0 && manual > 0) || (delivered === 0 && deliveryFees > 0)) {
    const row = newRow("unallocated", "Charges non affectées");
    row.overhead = collected === 0 ? manual : 0;
    row.courier = delivered === 0 ? deliveryFees : 0;
    productRows.set(row.id, row);
  }
  for (const row of productRows.values()) {
    if (collected > 0) row.overhead = manual * row.revenue / collected;
    const pillarId = pillarById.get(row.id) ?? "unassigned";
    const pillar = pillarRows.get(pillarId) ?? newRow(pillarId, "Sans pilier attribué");
    pillar.units += row.units;
    pillar.revenue += row.revenue;
    pillar.cogs += row.cogs;
    pillar.courier += row.courier;
    pillar.overhead += row.overhead;
    pillarRows.set(pillarId, pillar);
  }

  return {
    gross, collected, orders: orders.length, delivered, returned, cogs, deliveryFees, returnFees,
    recordedDeliveryFees, manual, expensesAvailable, expenses,
    missingCosts: [...missingCosts].sort((a, b) => a.localeCompare(b, "fr")),
    products: [...productRows.values()].sort((a, b) => b.revenue - a.revenue || a.title.localeCompare(b.title, "fr")),
    pillars: [...pillarRows.values()],
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminApiAuth(req);
  if (!auth.authorized) return auth.response;
  if (!auth.isSuperAdmin && !auth.permissions.orders.view && !auth.permissions.funnel_analytics.view) {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403, headers: responseHeaders });
  }

  try {
    const db = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
      ? createServiceRoleSupabaseClient()
      : createRouteSupabaseClient(req).supabase as unknown as ReturnType<typeof createServiceRoleSupabaseClient>;
    const readCatalog = () => readRows<CatalogRow>((after) => {
      const query = db.from("products").select("*").order("id").limit(pageSize);
      return after ? query.gt("id", after) : query;
    });
    const params = req.nextUrl.searchParams;
    if (params.get("view") === "catalog") {
      const products = (await readCatalog()).map(toProduct).sort((a, b) => a.title.localeCompare(b.title, "fr"));
      return NextResponse.json({ products }, { headers: responseHeaders });
    }

    const center = params.get("view") === "center";
    const dateFrom = params.get("date_from") ?? "";
    const dateTo = params.get("date_to") ?? "";
    if (center && (!validDay(dateFrom) || !validDay(dateTo) || dateFrom > dateTo)) {
      return NextResponse.json({ error: "Période invalide." }, { status: 400, headers: responseHeaders });
    }

    const requestedPeriod = params.get("period");
    const period = PERIODS.find(([key]) => key === requestedPeriod)?.[0] ?? "month";
    const today = center ? dateTo : casablancaDay();
    const startDay = center ? dateFrom : getStartDay(period, today);
    // Fetch one extra UTC day on either side, then filter using Moroccan calendar days.
    const startUtc = startDay ? new Date(Date.parse(startDay) - 86_400_000).toISOString() : null;
    const endUtc = new Date(Date.parse(today) + 172_800_000).toISOString();
    const readOrders = (includeTotal: boolean, ids?: string[]) => readRows<Order>((after) => {
      let query = db.from("orders")
        .select(includeTotal ? "id,created_at,status,total_mad,total_amount,items" : "id,created_at,status,total_mad,items")
        .order("id").limit(pageSize);
      if (ids) query = query.in("id", ids);
      else {
        query = query.lt("created_at", endUtc);
        if (startUtc) query = query.gte("created_at", startUtc);
      }
      if (center) query = query.or(CENTER_ORDER_STATUSES.map((status) => "status.ilike." + status).join(","));
      if (after) query = query.gt("id", after);
      return query;
    });
    const compatibleOrders = (ids?: string[]) => readOrders(true, ids).catch((error) => {
      if (error?.code === "42703" || error?.code === "PGRST204") return readOrders(false, ids);
      throw error;
    });
    if (center) {
      const ledger = Promise.all([
        readRows<FinanceCategory>((after) => {
          const query = db.from("finance_center_categories").select("id,name,name_ar,archived").order("id").limit(pageSize);
          return after ? query.gt("id", after) : query;
        }),
        readRows<Transaction>((after) => {
          let query = db.from("finance_center_transactions").select("*")
            .or("order_id.not.is.null,and(day.gte." + dateFrom + ",day.lte." + dateTo + ")")
            .order("id").limit(pageSize);
          if (after) query = query.gt("id", after);
          return query;
        }),
      ]).then(([categories, transactions]) => ({
        categories, transactions: transactions.map((entry) => ({ ...entry, amount: Number(entry.amount) })), localScope: null,
      })).catch(async (error) => {
        if (!missingFinanceSchema(error)) throw error;
        const expenses = await readRows<Expense>((after) => {
          const query = db.from("business_expenses").select("id,title,category,amount,expense_date,notes")
            .gte("expense_date", dateFrom).lte("expense_date", dateTo).order("id").limit(pageSize);
          return after ? query.gt("id", after) : query;
        }).catch((legacyError) => {
          if (!missingFinanceSchema(legacyError)) throw legacyError;
          return [];
        });
        const transactions = expenses.map((expense): Transaction => ({
          id: expense.id, title: expense.title, category: expense.category,
          type: "expense", amount: Number(expense.amount), day: expense.expense_date, notes: expense.notes ?? "",
          charge_type: "variable", frequency: null, order_id: null,
        }));
        return { categories: DEFAULT_CATEGORIES, transactions, localScope: auth.userId };
      });
      const [orders, catalog, entries] = await Promise.all([compatibleOrders(), readCatalog(), ledger]);
      const ordersById = new Map(orders.map((order) => [order.id, order]));
      const extraIds = entries.transactions.flatMap((entry) => entry.order_id && !ordersById.has(entry.order_id)
        && entry.day >= dateFrom && entry.day <= dateTo ? [entry.order_id] : []);
      for (let index = 0; index < extraIds.length; index += 50) {
        for (const order of await compatibleOrders(extraIds.slice(index, index + 50))) ordersById.set(order.id, order);
      }
      const data: FinanceCenterData = {
        orders: centerOrders([...ordersById.values()], catalog), ...entries,
      };
      return NextResponse.json(data, { headers: responseHeaders });
    }

    const [orders, catalog, categories, expenseResult] = await Promise.all([
      compatibleOrders(),
      readCatalog(),
      readRows<CatalogRow>((after) => {
        const query = db.from("categories").select("*").order("id").limit(pageSize);
        return after ? query.gt("id", after) : query;
      }),
      readRows<Expense>((after) => {
        let query = db.from("business_expenses").select("id,title,category,amount,expense_date,notes")
          .order("id").limit(pageSize).lte("expense_date", today);
        if (startDay) query = query.gte("expense_date", startDay);
        if (after) query = query.gt("id", after);
        return query;
      }).then((rows) => ({
        available: true,
        rows: rows.sort((a, b) => b.expense_date.localeCompare(a.expense_date) || b.id.localeCompare(a.id)),
      })).catch((error) => {
        if (error?.code === "42P01" || error?.code === "PGRST205") return { available: false, rows: [] };
        throw error;
      }),
    ]);
    const inPeriod = orders.filter((order) => {
      const day = casablancaDay(new Date(order.created_at));
      return (!startDay || day >= startDay) && day <= today;
    });
    const report = aggregate(
      inPeriod, catalog, categories, expenseResult.rows, expenseResult.available,
      nonNegative(params.get("delivery") ?? DEFAULT_COURIER.delivery),
      nonNegative(params.get("returned") ?? DEFAULT_COURIER.returned),
    );
    return NextResponse.json(report, { headers: responseHeaders });
  } catch (error) {
    console.error("Admin COD finance:", error);
    return NextResponse.json({ error: "Impossible de charger les données COD." }, { status: 500, headers: responseHeaders });
  }
}
