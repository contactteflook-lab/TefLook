import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { mapItemToShopifyProduct } from "@/lib/shopify-storefront";
import { getCachedPublicProductsData } from "@/lib/storefront-cache";
import { matchesProductCategory } from "@/lib/teflook-categories";
import { ProductDetailView } from "@/components/product/ProductDetailView";

export const revalidate = 300;

async function getCachedProductAndRelated(handle: string) {
  const normalized = handle.trim().toLowerCase();
  const cachedAdminProducts = await getCachedPublicProductsData();
  const allProducts = cachedAdminProducts.map(mapItemToShopifyProduct);
  const product =
    allProducts.find(
      (p) =>
        p.handle.toLowerCase() === normalized ||
        p.id.toLowerCase() === normalized
    ) || null;

  if (!product) {
    return { product: null, relatedProducts: [] };
  }

  const pool = allProducts.filter((p) => p.id !== product.id);
  const sameCategory = product.category
    ? pool.filter((p) => matchesProductCategory(p, product.category!))
    : [];
  const relatedProducts =
    sameCategory.length >= 4
      ? sameCategory.slice(0, 4)
      : [
          ...sameCategory,
          ...pool.filter(
            (p) => !(product.category && matchesProductCategory(p, product.category))
          ),
        ].slice(0, 4);

  return { product, relatedProducts };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ handle: string }>;
}): Promise<Metadata> {
  const { handle } = await params;
  const { product } = await getCachedProductAndRelated(handle);

  if (!product) {
    return {
      title: "Produit non trouvé — TefLook",
    };
  }

  return {
    title: `${product.title} — TefLook`,
    description: product.description,
    openGraph: {
      title: `${product.title} — TefLook`,
      description: product.description,
      images: [
        {
          url: product.images.edges[0]?.node?.url || "/images/teflook-mark.png",
          alt: product.title,
        },
      ],
    },
  };
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const { product, relatedProducts } = await getCachedProductAndRelated(handle);

  if (!product) {
    notFound();
  }

  return <ProductDetailView product={product} relatedProducts={relatedProducts} />;
}
