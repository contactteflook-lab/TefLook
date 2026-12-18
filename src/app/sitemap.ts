import type { MetadataRoute } from "next";
import { getCachedPublicCategoriesData, getCachedPublicProductsData } from "@/lib/storefront-cache";
import { collectionPath, productPath, STOREFRONT_ORIGIN } from "@/lib/storefront-seo";

export const revalidate = 300;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [products, categories] = await Promise.all([
    getCachedPublicProductsData(),
    getCachedPublicCategoriesData(),
  ]);
  const paths = new Set([
    "/", "/collections", "/about", "/contact", "/privacy",
    ...products.filter(({ isActive }) => isActive !== false).map(({ handle, id }) => productPath(handle || id)),
    ...categories.map(({ slug }) => collectionPath(slug)),
  ]);

  return [...paths].map((path) => ({ url: `${STOREFRONT_ORIGIN}${path}` }));
}
