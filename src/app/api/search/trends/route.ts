import { unstable_cache } from "next/cache";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/review-server";
import { getGuideSearchSuggestions } from "@/lib/guides-server";
import { CACHE_TAGS, getCachedPublicProductsData } from "@/lib/storefront-cache";
import { productPath } from "@/lib/storefront-seo";
import type { SearchSuggestion } from "@/lib/storefront-search";

const recentReads = unstable_cache(async () => {
  try {
    const { data, error } = await getSupabaseAdmin().rpc("storefront_search_trends")
      .abortSignal(AbortSignal.timeout(2500));
    if (!error) return (data ?? []) as { path: string; reads: number }[];
  } catch {
    // The catalog still supplies suggestions if analytics is unavailable.
  }
  return [];
}, ["storefront-search-trends"], { revalidate: 300 });

const suggestions = unstable_cache(async () => {
  const [reads, products] = await Promise.all([
    recentReads(),
    getCachedPublicProductsData().catch(() => []),
  ]);
  const guides = await getGuideSearchSuggestions(reads.map(({ path }) => path)).catch(() => []);
  const scores = new Map(reads.map(({ path, reads }) => [path, Number(reads)]));
  const rank = (items: SearchSuggestion[]) => items
    .sort((a, b) => (scores.get(b.href) ?? 0) - (scores.get(a.href) ?? 0))
    .slice(0, 4);
  return [
    ...rank(products.map((product) => ({
      kind: "product", href: productPath(product.handle), title: product.title, titleAr: product.title_ar,
    }))),
    ...rank(guides),
  ];
}, ["storefront-search-suggestions"], { revalidate: 300, tags: [CACHE_TAGS.products] });

export async function GET() {
  return NextResponse.json(await suggestions(), { headers: { "Cache-Control": "public, max-age=60" } });
}
