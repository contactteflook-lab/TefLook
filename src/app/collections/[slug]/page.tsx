import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { CollectionDetailPageView } from "@/components/collections/CollectionDetailPageView";
import { mapItemToShopifyProduct } from "@/lib/shopify-storefront";
import {
  getCachedPublicCategoriesData,
  getCachedPublicProductsData,
} from "@/lib/storefront-cache";
import {
  getChildStoreCategoryConfig,
  resolveChildStoreCategory,
  type ChildStoreCategory,
} from "@/lib/teflook-categories";

export const revalidate = 300;

async function resolveSlugFromDatabase(slug: string): Promise<{
  category: ChildStoreCategory | null;
  name?: string;
  description?: string;
}> {
  const staticResolved = resolveChildStoreCategory(slug);
  try {
    const categories = await getCachedPublicCategoriesData();
    const matched = categories.find(
      (c) =>
        c.slug.toLowerCase() === slug.toLowerCase() ||
        resolveChildStoreCategory(c.pillarKey || c.slug || c.name) === staticResolved
    );
    if (matched) {
      const cat =
        staticResolved ||
        resolveChildStoreCategory(String(matched.pillarKey || matched.name || slug)) ||
        "discipline";
      return {
        category: cat,
        name: matched.name,
        description: matched.description,
      };
    }
  } catch {
    // ignore cached lookup errors
  }

  return { category: staticResolved };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const resolved = await resolveSlugFromDatabase(slug);

  if (!resolved.category) {
    return {
      title: "Collection introuvable — TefLook",
    };
  }

  const config = getChildStoreCategoryConfig(resolved.category);

  return {
    title: `${resolved.name || config.titleFr} — Collections TefLook`,
    description: resolved.description || config.descFr,
  };
}

export default async function CollectionSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const resolved = await resolveSlugFromDatabase(slug);

  if (!resolved.category) {
    notFound();
  }

  const cachedProducts = await getCachedPublicProductsData();
  const products = cachedProducts.map(mapItemToShopifyProduct);

  return (
    <CollectionDetailPageView
      category={resolved.category}
      initialProducts={products}
    />
  );
}
