import { NextResponse } from "next/server";
import { guideImageUrl, guidePath } from "@/lib/guides";
import { getPublishedGuideCards } from "@/lib/guides-server";
import { getProductCardCoverImage } from "@/lib/product-media";
import { mapItemToShopifyProduct } from "@/lib/shopify-storefront";
import { getCachedPublicProductsData, NO_STORE_HEADERS } from "@/lib/storefront-cache";
import { searchMatcher, type SearchSuggestion } from "@/lib/storefront-search";
import { productPath } from "@/lib/storefront-seo";

const RESULT_LIMIT = 6;

function searchResponse(results: SearchSuggestion[]) {
  return NextResponse.json(results, { headers: NO_STORE_HEADERS });
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const query = (params.get("q") ?? "").trim().slice(0, 120);
  if (!query) return searchResponse([]);

  if (params.get("kind") === "guide") {
    const { guides } = await getPublishedGuideCards(undefined, undefined, "newest", query, {
      limit: RESULT_LIMIT,
      signal: request.signal,
    });
    return searchResponse(guides.map((guide): SearchSuggestion => ({
      kind: "guide",
      href: guidePath(guide.slug),
      title: guide.title_fr,
      titleAr: guide.title_ar,
      image: guideImageUrl(guide.cover_image_url),
    })));
  }

  const matches = searchMatcher(query);
  const results: SearchSuggestion[] = [];
  for (const item of await getCachedPublicProductsData()) {
    if (!item.isActive) continue;
    const product = mapItemToShopifyProduct(item);
    if (!matches(product.title, product.title_fr, product.title_ar, product.description,
      product.description_fr, product.description_ar, product.productType, product.productType_ar,
      product.vendor, product.vendor_ar, product.sku)) continue;

    results.push({
      kind: "product",
      href: productPath(product.handle),
      title: product.title_fr || product.title,
      titleAr: product.title_ar,
      image: getProductCardCoverImage(item),
    });
    if (results.length >= RESULT_LIMIT) break;
  }
  return searchResponse(results);
}
