import { NextResponse } from "next/server";
import type { createServiceRoleSupabaseClient } from "@/lib/admin-auth-server";
import type { ProductBlock } from "@/lib/product-content";

export const PRODUCT_CONTENT_BUCKET = "product-content";
export const PRODUCT_CONTENT_MEDIA_TABLE = "product_content_media";
export const PRODUCT_CONTENT_TABLE = "product_content_publications";

export function productContentJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function sanitizeProductBlock(block: ProductBlock): Promise<ProductBlock> {
  if (block.type !== "richText") return block;

  const { sanitizeResearchHtml } = await import("@/lib/research-html");
  const sanitizeRichText = (html: string) => {
    const sanitized = sanitizeResearchHtml(html);
    const text = sanitized.replace(/<[^>]*>/g, "").replace(/[\s\u200b\u200e\u200f\u2060\ufeff]/g, "");
    return text || /<(?:img|hr)(?:\s|>)/i.test(sanitized) ? sanitized : "";
  };
  return {
    ...block,
    html: sanitizeRichText(block.html),
    ar: block.ar && { ...block.ar, html: sanitizeRichText(block.ar.html ?? "") },
  };
}

export async function cleanupProductContentMedia(
  client?: ReturnType<typeof createServiceRoleSupabaseClient>,
  productId?: string,
) {
  try {
    const db = client ?? (await import("@/lib/admin-auth-server")).createServiceRoleSupabaseClient();
    const table = db.from(PRODUCT_CONTENT_MEDIA_TABLE);
    const expiry = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { error: expiryError } = await table.update({ state: "retired" })
      .in("state", ["ready", "uploading"]).lt("created_at", expiry);
    if (expiryError) throw expiryError;

    const retired = table.select("id, backend, object_key").eq("state", "retired");
    if (productId) retired.eq("product_id", productId);
    const { data, error } = await retired.order("created_at").limit(48);
    if (error) throw error;

    const results = await Promise.allSettled(data.map(async ({ id, backend, object_key }) => {
      if (backend === "r2") {
        const { deleteFromR2 } = await import("@/lib/r2");
        await deleteFromR2(object_key, AbortSignal.timeout(10_000));
      } else {
        const { error } = await db.storage.from(PRODUCT_CONTENT_BUCKET).remove([object_key]);
        if (error) throw error;
      }
      const { error } = await table.delete().eq("id", id).eq("state", "retired");
      if (error) throw error;
    }));
    const failures = results.filter((result) => result.status === "rejected");
    if (failures.length) console.error("Product content media cleanup", failures);
  } catch (error) {
    console.error("Product content media cleanup", error);
  }
}
