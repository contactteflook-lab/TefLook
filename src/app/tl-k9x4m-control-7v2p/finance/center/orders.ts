import { lookupUnitCost } from "@/lib/admin-order-cost";
import { casablancaDay, nonNegative } from "../model";
import { isDelivered, orderStatus, type CenterOrderEntry } from "./model";

export const CENTER_ORDER_STATUSES = ["delivered", "livrée", "livree", "livré", "livre", "returned"];

export type CenterOrder = {
  id: string;
  created_at: string;
  status: string;
  total_amount?: unknown;
  total_mad: unknown;
  items: Record<string, unknown>[] | null;
};

export function centerOrders(
  orders: CenterOrder[], catalog: (Record<string, unknown> & { id: string })[],
): CenterOrderEntry[] {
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

  return orders.flatMap((order) => {
    const delivered = isDelivered(order.status);
    if (!delivered && orderStatus(order.status) !== "returned") return [];
    const items = Array.isArray(order.items) ? order.items.filter((item) => item && typeof item === "object") : [];
    let productCost = 0;
    let missingCosts = delivered && !items.length;
    if (delivered) {
      for (const item of items) {
        const { cost, found } = lookupUnitCost({ ...item, productId: item.productId || item.product_id }, costById, costByTitle);
        if (!found) missingCosts = true;
        productCost += Math.round(cost * Math.max(1, nonNegative(item.quantity)) * 100) / 100;
      }
    }
    return [{
      id: order.id, status: delivered ? "delivered" : "returned",
      day: casablancaDay(new Date(order.created_at)),
      amount: delivered ? nonNegative(order.total_amount ?? order.total_mad) : 0,
      productCost, missingCosts,
    }];
  });
}
