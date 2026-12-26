import { unstable_cache } from "next/cache";
import { supabase } from "@/lib/supabase";
import type { ProductLayout } from "@/lib/product-layout";

export const readPublishedProductLayout = unstable_cache(async (id: string): Promise<ProductLayout | null> => {
  const { data, error } = await supabase.from("products")
    .select("page_layout_published").eq("id", id).neq("is_active", false)
    .maybeSingle<{ page_layout_published: unknown }>();
  if (error || !data?.page_layout_published) return null;
  const { productLayoutSchema } = await import("@/lib/product-layout-validation");
  const result = productLayoutSchema.safeParse(data.page_layout_published);
  if (!result.success) return null;
  if (!result.data.sections.some(({ type }) => type === "rich")) return result.data;

  const { sanitizeResearchHtml } = await import("@/lib/research-html");
  return {
    ...result.data,
    sections: result.data.sections.map((section) => section.type === "rich" ? {
      ...section,
      body: { fr: sanitizeResearchHtml(section.body.fr), ar: sanitizeResearchHtml(section.body.ar) },
    } : section),
  };
}, ["public-product-page-layout-v1"], { revalidate: 300, tags: ["products"] });
