import { lookupUnitCost } from "@/lib/admin-order-cost";
import { casablancaDay, DEFAULT_COURIER, nonNegative, type Expense } from "../model";
import { offsetDay, type ChargeGroup, type DateRange, type FinanceCenterReport } from "./model";

export const REVENUE_STATUSES = ["confirmed", "preparing", "shipped", "delivered"] as const;
export const CENTER_ORDER_STATUSES = [...REVENUE_STATUSES, "returned"];

export type CenterOrder = {
  id: string;
  created_at: string;
  status: string;
  total_amount?: unknown;
  total_mad: unknown;
  items: Record<string, unknown>[] | null;
};

const expenseGroup: Record<Expense["category"], ChargeGroup> = {
  ads: "marketing", software: "platform", packaging: "product", shipping: "cod", other: "other",
};
const cents = (value: unknown) => Math.round(nonNegative(value) * 100);
const dayMs = 86_400_000;

export function buildFinanceCenter(
  range: DateRange,
  orders: CenterOrder[],
  expenses: Expense[],
  catalog: (Record<string, unknown> & { id: string })[],
): FinanceCenterReport {
  const groups = { marketing: 0, platform: 0, product: 0, cod: 0, other: 0 };
  const numDays = Math.round((Date.parse(range.date_to) - Date.parse(range.date_from)) / dayMs) + 1;
  const daysPerBucket = Math.max(1, Math.ceil(numDays / 28));
  const buckets = Array.from({ length: Math.ceil(numDays / daysPerBucket) }, (_, index) => {
    const start = index * daysPerBucket;
    return {
      from: offsetDay(range.date_from, start),
      to: offsetDay(range.date_from, Math.min(numDays, start + daysPerBucket) - 1),
      revenue: 0, charges: 0,
    };
  });
  const bucketFor = (day: string) =>
    buckets[Math.floor((Date.parse(day) - Date.parse(range.date_from)) / dayMs / daysPerBucket)];

  const costById = new Map<string, number>();
  const costByTitle = new Map<string, number>();
  for (const product of catalog) {
    const cost = nonNegative(product.cost_price ?? product.cogs);
    for (const id of [product.id, product.slug, product.handle]) {
      if (id) costById.set(String(id), cost);
    }
    const title = String(product.title || product.name || "").trim().toLowerCase();
    if (title) costByTitle.set(title, cost);
  }

  const missingCosts = new Set<string>();
  const journal: FinanceCenterReport["orders"] = [];
  const recordedShipping = expenses.some(({ category }) => category === "shipping");
  let estimatedDelivery = false;

  for (const order of orders) {
    const day = casablancaDay(new Date(order.created_at));
    if (day < range.date_from || day > range.date_to) continue;
    const bucket = bucketFor(day);
    const returned = order.status === "returned";
    if (!returned) {
      const amount = cents(order.total_amount ?? order.total_mad);
      bucket.revenue += amount;
      journal.push({ id: order.id, day, status: order.status, amount: amount / 100 });
      const items = Array.isArray(order.items) ? order.items.filter((item) => item && typeof item === "object") : [];
      if (!items.length) missingCosts.add(order.id);
      for (const item of items) {
        const { cost, found } = lookupUnitCost({ ...item, productId: item.productId || item.product_id }, costById, costByTitle);
        if (!found) missingCosts.add(order.id);
        const lineCost = cents(cost * Math.max(1, nonNegative(item.quantity)));
        groups.product += lineCost;
        bucket.charges += lineCost;
      }
    }
    if (!recordedShipping && (returned || order.status === "delivered")) {
      const delivery = cents(returned ? DEFAULT_COURIER.returned : DEFAULT_COURIER.delivery);
      estimatedDelivery = true;
      groups.cod += delivery;
      bucket.charges += delivery;
    }
  }

  for (const expense of expenses) {
    const amount = cents(expense.amount);
    groups[expenseGroup[expense.category] ?? "other"] += amount;
    bucketFor(expense.expense_date).charges += amount;
  }

  const revenue = buckets.reduce((sum, bucket) => sum + bucket.revenue, 0);
  const charges = Object.values(groups).reduce((sum, amount) => sum + amount, 0);
  const net = revenue - charges;
  return {
    range, revenue: revenue / 100, charges: charges / 100, net: net / 100,
    margin: revenue ? net / revenue : null,
    aov: journal.length ? revenue / journal.length / 100 : null,
    breakdown: {
      marketing: groups.marketing / 100, platform: groups.platform / 100, product: groups.product / 100,
      cod: groups.cod / 100, other: groups.other / 100,
    },
    series: buckets.map(({ from, to, revenue, charges }) => ({
      from, to, revenue: revenue / 100, charges: charges / 100, net: (revenue - charges) / 100,
    })),
    orders: journal, expenses, missingCosts: missingCosts.size, estimatedDelivery,
  };
}
