/** Identifies retired catalog items in saved orders and carts. */
export function isLegacyBundleLine(value: unknown, variantId?: string): boolean {
  if (!value || typeof value !== "object") return false;
  const line = value as Record<string, unknown>;
  return (
    line.isBundle === true ||
    (typeof line.bundleId === "string" && line.bundleId.trim() !== "") ||
    [line.productId, line.id, variantId].some(
      (id) => typeof id === "string" && id.trim().startsWith("bundle:")
    )
  );
}
