import type { MetadataRoute } from "next";
import { getCachedPublicCategoriesData, getCachedPublicProductsData } from "@/lib/storefront-cache";
import { collectionPath, productPath, STOREFRONT_ORIGIN } from "@/lib/storefront-seo";
import { guidePath } from "@/lib/guides";
import { getPublishedGuideSitemapEntries } from "@/lib/guides-server";

// Read guide publication status for each sitemap request.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [products, categories, guides] = await Promise.all([
    getCachedPublicProductsData(),
    getCachedPublicCategoriesData(),
    getPublishedGuideSitemapEntries(),
  ]);
  const paths = new Set([
    "/", "/collections", "/about", "/contact", "/privacy", "/guides",
    ...products.filter(({ isActive }) => isActive !== false).map(({ handle, id }) => productPath(handle || id)),
    ...categories.map(({ slug }) => collectionPath(slug)),
  ]);

  return [
    ...[...paths].map((path) => ({ url: `${STOREFRONT_ORIGIN}${path}` })),
    ...guides.map(({ slug, updated_at }) => ({
      url: `${STOREFRONT_ORIGIN}${guidePath(slug)}`, lastModified: updated_at,
    })),
  ];
}
