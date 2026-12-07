import { normalizeBundleItemsSpec } from "@/lib/bundles";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Expands order line items (both standalone products and bundles) into exact
 * constituent product_id -> delta quantity totals for stock synchronization.
 */
export async function expandOrderItemsToProductDeltas(
  items: any[],
  db: SupabaseClient,
  direction: -1 | 1
): Promise<Map<string, number>> {
  const deltas = new Map<string, number>();
  if (!Array.isArray(items) || items.length === 0) return deltas;

  const missingBundleIds = new Set<string>();

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const orderQty = Math.max(1, Math.round(Number(item.quantity || 1)));

    if (
      item.isBundle &&
      Array.isArray(item.bundleComponents) &&
      item.bundleComponents.length > 0
    ) {
      for (const comp of item.bundleComponents) {
        const compPid = String(comp?.productId || comp?.product_id || "").trim();
        const compQty = Math.max(1, Math.round(Number(comp?.quantity || 1)));
        if (compPid) {
          deltas.set(
            compPid,
            (deltas.get(compPid) || 0) + direction * compQty * orderQty
          );
        }
      }
      continue;
    }

    const rawPid = String(item.productId || item.id || "").trim();
    const explicitBundleId = String(item.bundleId || "").trim();
    if (explicitBundleId) {
      missingBundleIds.add(explicitBundleId);
      continue;
    }
    if (rawPid.startsWith("bundle:")) {
      missingBundleIds.add(rawPid.slice("bundle:".length).trim());
      continue;
    }

    if (rawPid) {
      deltas.set(rawPid, (deltas.get(rawPid) || 0) + direction * orderQty);
    }
  }

  // Fallback DB lookup if any bundle item had no inline bundleComponents
  if (missingBundleIds.size > 0) {
    try {
      const { data: bundleRows } = await db
        .from("product_bundles")
        .select("id, items")
        .in("id", Array.from(missingBundleIds));

      const bundleById = new Map<string, { product_id: string; quantity: number }[]>();
      for (const b of bundleRows || []) {
        bundleById.set(String(b.id), normalizeBundleItemsSpec(b.items));
      }

      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        if (
          item.isBundle &&
          Array.isArray(item.bundleComponents) &&
          item.bundleComponents.length > 0
        ) {
          continue;
        }
        const rawPid = String(item.productId || item.id || "").trim();
        const bid =
          String(item.bundleId || "").trim() ||
          (rawPid.startsWith("bundle:") ? rawPid.slice("bundle:".length).trim() : "");
        if (!bid || !bundleById.has(bid)) continue;

        const orderQty = Math.max(1, Math.round(Number(item.quantity || 1)));
        for (const spec of bundleById.get(bid) || []) {
          deltas.set(
            spec.product_id,
            (deltas.get(spec.product_id) || 0) + direction * spec.quantity * orderQty
          );
        }
      }
    } catch {
      // Ignore if product_bundles table is not yet created
    }
  }

  return deltas;
}

/**
 * Applies stock deltas (`direction * qty`) safely to `public.products.stock_quantity` & `in_stock`.
 */
export async function applyOrderStockAdjustment(params: {
  items: any[];
  db: SupabaseClient;
  direction: -1 | 1;
}): Promise<number> {
  const { items, db, direction } = params;
  const qtyDeltas = await expandOrderItemsToProductDeltas(items, db, direction);
  if (qtyDeltas.size === 0) return 0;

  let updatedCount = 0;
  try {
    const { data: prodRows } = await db
      .from("products")
      .select("id, stock_quantity")
      .in("id", Array.from(qtyDeltas.keys()));

    for (const p of prodRows || []) {
      const delta = qtyDeltas.get(String(p.id)) || 0;
      if (delta === 0) continue;
      const currentQty = p.stock_quantity != null ? Number(p.stock_quantity) : 25;
      const nextQty = Math.max(0, currentQty + delta);
      await db
        .from("products")
        .update({ stock_quantity: nextQty, in_stock: nextQty > 0 })
        .eq("id", p.id);
      updatedCount += 1;
    }
  } catch (err) {
    console.warn("applyOrderStockAdjustment note:", err);
  }
  return updatedCount;
}
