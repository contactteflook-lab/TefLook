import { isLegacyBundleLine } from "@/lib/legacy-order-items";

export function lookupUnitCost(
  item: Record<string, any>,
  costById: Map<string, number>,
  costByTitle: Map<string, number>
): { cost: number; found: boolean } {
  // Historical orders may include component snapshots for cost reporting.
  if (
    isLegacyBundleLine(item) &&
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
      return { cost: combined, found: allFound };
    }
  }

  if (isLegacyBundleLine(item)) return { cost: 0, found: false };

  const pid = String(item?.productId || item?.id || "").trim();
  if (pid && costById.has(pid)) {
    const c = costById.get(pid) ?? 0;
    return { cost: c, found: c > 0 };
  }
  const titleKey = String(item?.title || item?.name || "")
    .trim()
    .toLowerCase();
  if (titleKey && costByTitle.has(titleKey)) {
    const c = costByTitle.get(titleKey) ?? 0;
    return { cost: c, found: c > 0 };
  }
  return { cost: 0, found: false };
}
