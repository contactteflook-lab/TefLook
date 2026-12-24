import { type NextRequest } from "next/server";
import type { ProductBlock } from "@/lib/product-content";
import { productContentJson as json, sanitizeProductBlock } from "@/lib/product-content-server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id")?.trim();
  if (!id || id.length > 200) return json({ error: "Produit invalide." }, 400);

  try {
    const { createServiceRoleSupabaseClient } = await import("@/lib/admin-auth-server");
    const { data, error } = await createServiceRoleSupabaseClient()
      .rpc("read_public_product_content", { product_key: id });
    if (error?.code === "22P02") return json({ blocks: [] });
    if (error) throw error;
    const blocks = (data ?? []) as ProductBlock[];
    return json({ blocks: await Promise.all(blocks.map(sanitizeProductBlock)) });
  } catch (error) {
    console.error("Product content read", error);
    return json({ error: "Contenu produit indisponible." }, 503);
  }
}
