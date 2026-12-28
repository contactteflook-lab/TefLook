import { nonNegative, DEFAULT_COURIER } from "../model";
import {
  isDelivered, offsetDay, orderStatus, type CenterOrderEntry, type ChargeFilter, type DateRange,
  type FinanceCenterData, type FinanceCenterReport, type Transaction,
} from "./model";

const cents = (value: unknown) => Math.round(nonNegative(value) * 100);
const dayMs = 86_400_000;

export function automaticRevenue(order: CenterOrderEntry): Transaction {
  return {
    id: order.id, type: "revenue", day: order.day, title: "", category: "sales",
    amount: order.amount, notes: "", charge_type: null, frequency: null, order_id: order.id,
  };
}

export function buildFinanceCenter(
  range: DateRange, data: FinanceCenterData, chargeFilter: ChargeFilter,
): FinanceCenterReport {
  const inRange = (day: string) => day >= range.date_from && day <= range.date_to;
  const start = Date.parse(range.date_from);
  const numDays = Math.round((Date.parse(range.date_to) - start) / dayMs) + 1;
  const daysPerBucket = Math.max(1, Math.ceil(numDays / 28));
  const buckets = Array.from({ length: Math.ceil(numDays / daysPerBucket) }, (_, index) => {
    const offset = index * daysPerBucket;
    return {
      from: offsetDay(range.date_from, offset),
      to: offsetDay(range.date_from, Math.min(numDays, offset + daysPerBucket) - 1),
      revenue: 0, charges: 0,
    };
  });
  const bucketFor = (day: string) => buckets[Math.floor((Date.parse(day) - start) / dayMs / daysPerBucket)];
  const transactions = data.transactions.filter((entry) => !entry.order_id && inRange(entry.day));
  const overrides = new Map(data.transactions.filter((entry) => entry.order_id).map((entry) => [entry.order_id, entry]));
  const recordedShipping = transactions.some((entry) => entry.type === "expense" && entry.category === "shipping");
  const categoryTotals = new Map<string, number>();
  const categoryById = new Map(data.categories.map((category) => [category.id, category]));
  let missingCosts = 0;
  let estimatedDelivery = false;
  let orderRevenue = 0;
  let deliveredCount = 0;

  function addCharge(day: string, category: string, amount: number) {
    bucketFor(day).charges += amount;
    categoryTotals.set(category, (categoryTotals.get(category) ?? 0) + amount);
  }

  for (const order of data.orders) {
    if (isDelivered(order.status)) {
      const entry = overrides.get(order.id) ?? automaticRevenue(order);
      if (inRange(entry.day)) {
        transactions.push(entry);
        orderRevenue += cents(entry.amount);
        deliveredCount += 1;
      }
    }

    if (chargeFilter === "fixed" || !inRange(order.day)) continue;
    if (isDelivered(order.status)) {
      if (order.missingCosts) missingCosts += 1;
      if (order.productCost) addCharge(order.day, "product-cogs", cents(order.productCost));
    }
    if (!recordedShipping) {
      const returned = orderStatus(order.status) === "returned";
      addCharge(order.day, "shipping", cents(returned ? DEFAULT_COURIER.returned : DEFAULT_COURIER.delivery));
      estimatedDelivery = true;
    }
  }

  const visible = transactions.filter((entry) => entry.type === "revenue"
    || chargeFilter === "both" || entry.charge_type === chargeFilter);
  for (const entry of visible) {
    const amount = cents(entry.amount);
    if (entry.type === "revenue") bucketFor(entry.day).revenue += amount;
    else addCharge(entry.day, entry.category, amount);
  }

  const revenue = buckets.reduce((sum, bucket) => sum + bucket.revenue, 0);
  const charges = buckets.reduce((sum, bucket) => sum + bucket.charges, 0);
  const net = revenue - charges;
  return {
    range, revenue: revenue / 100, charges: charges / 100, net: net / 100,
    margin: revenue ? net / revenue : null,
    aov: deliveredCount ? orderRevenue / deliveredCount / 100 : null,
    breakdown: [...categoryTotals].map(([id, amount]) => ({
      id, amount: amount / 100,
      name: categoryById.get(id)?.name ?? (id === "product-cogs" ? "Produits / COGS" : id),
      name_ar: categoryById.get(id)?.name_ar ?? (id === "product-cogs" ? "المنتجات وتكلفتها" : null),
    })).sort((a, b) => b.amount - a.amount),
    series: buckets.map(({ from, to, revenue, charges }) => ({
      from, to, revenue: revenue / 100, charges: charges / 100, net: (revenue - charges) / 100,
    })),
    transactions: visible, categories: data.categories, missingCosts, estimatedDelivery,
  };
}
