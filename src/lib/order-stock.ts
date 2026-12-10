import { isLegacyBundleLine } from "@/lib/legacy-order-items";
import type { SupabaseClient } from "@supabase/supabase-js";

function collectStockDeltas(items: unknown[], direction: -1 | 1): Map<string, number> {
  const deltas = new Map<string, number>();
  if (!Array.isArray(items) || items.length === 0) return deltas;

  for (const entry of items) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const orderQty = Math.max(1, Math.round(Number(item.quantity || 1)));

    if (isLegacyBundleLine(item)) {
      // Use only components recorded on the historical order.
      const components = Array.isArray(item.bundleComponents) ? item.bundleComponents : [];
      for (const comp of components) {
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
    if (rawPid) {
      deltas.set(rawPid, (deltas.get(rawPid) || 0) + direction * orderQty);
    }
  }

  return deltas;
}

/**
 * Applies stock deltas (`direction * qty`) safely to `public.products.stock_quantity` & `in_stock`.
 */
export async function applyOrderStockAdjustment(params: {
  items: unknown[];
  db: SupabaseClient;
  direction: -1 | 1;
}): Promise<number> {
  const { items, db, direction } = params;
  const qtyDeltas = collectStockDeltas(items, direction);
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
