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
  getCollectionSlug,
  resolveChildStoreCategory,
  type ChildStoreCategory,
} from "@/lib/teflook-categories";
import { collectionPath, serializeJsonLd, storefrontBreadcrumbs } from "@/lib/storefront-seo";
import type { AdminCategory } from "@/lib/cod-service";

export const revalidate = 300;

async function resolveSlugFromDatabase(slug: string): Promise<{
  category: ChildStoreCategory | null;
  name?: string;
  description?: string;
  slug?: string;
  imageUrl?: string;
  categories?: AdminCategory[];
}> {
  const staticResolved = resolveChildStoreCategory(slug);
  try {
    const categories = await getCachedPublicCategoriesData();
    const matched = categories.find((c) => c.slug.toLowerCase() === slug.toLowerCase()) ||
      (staticResolved && categories.find((c) =>
        resolveChildStoreCategory(c.pillarKey || c.slug || c.name) === staticResolved
      ));
    if (matched) {
      const cat =
        resolveChildStoreCategory(String(matched.pillarKey || matched.name || slug)) ||
        staticResolved ||
        "discipline";
      return {
        category: cat,
        name: matched.name,
        description: matched.description,
        slug: matched.slug,
        imageUrl: matched.imageUrl,
        categories,
      };
    }
    return { category: null };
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
  const title = `${resolved.name || config.titleFr} — Collections TefLook`;
  const description = resolved.description || config.descFr;
  const url = collectionPath(resolved.slug || getCollectionSlug(resolved.category));
  const images = [{ url: resolved.imageUrl || config.imageUrl, alt: resolved.name || config.titleFr }];

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, images, siteName: "TefLook", type: "website" },
    twitter: { card: "summary_large_image", title, description, images },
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
  const config = getChildStoreCategoryConfig(resolved.category);
  const breadcrumbs = storefrontBreadcrumbs({
    name: resolved.name || config.titleFr,
    path: collectionPath(resolved.slug || getCollectionSlug(resolved.category)),
  });

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{
        __html: serializeJsonLd(breadcrumbs),
      }} />
      <CollectionDetailPageView
        category={resolved.category}
        collectionSlug={resolved.slug}
        initialProducts={products}
        initialCategories={resolved.categories ?? []}
      />
    </>
  );
}
