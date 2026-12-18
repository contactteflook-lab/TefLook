import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { mapItemToShopifyProduct } from "@/lib/shopify-storefront";
import { getCachedPublicProductsData } from "@/lib/storefront-cache";
import { matchesProductCategory } from "@/lib/teflook-categories";
import { ProductDetailView } from "@/components/product/ProductDetailView";
import { productPath, STOREFRONT_ORIGIN, STOREFRONT_SHARE_IMAGE } from "@/lib/storefront-seo";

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

  const title = `${product.title} — TefLook`;
  const description = product.description;
  const url = productPath(product.handle);
  const images = productImageUrls(product.images.edges.map(({ node }) => node.url));
  const shareImages = images.length ? [{ url: images[0], alt: product.title }] : [STOREFRONT_SHARE_IMAGE];

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, images: shareImages, siteName: "TefLook", type: "website" },
    twitter: { card: "summary_large_image", title, description, images: shareImages },
  };
}

function productImageUrls(sources: string[]) {
  return [...new Set(sources.flatMap((src) => {
    if (!URL.canParse(src, STOREFRONT_ORIGIN)) return [];
    const url = new URL(src, STOREFRONT_ORIGIN);
    return url.protocol === "https:" || url.protocol === "http:" ? [url.href] : [];
  }))];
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

  const url = `${STOREFRONT_ORIGIN}${productPath(product.handle)}`;
  const availableVariant = product.variants.edges.find(({ node }) => node.availableForSale)?.node;
  const price = Number((availableVariant ?? product.variants.edges[0]?.node)?.price.amount ?? product.priceRange.minVariantPrice.amount);
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${url}#product`,
    url,
    name: product.title,
    description: product.description || undefined,
    image: productImageUrls(product.images.edges.map(({ node }) => node.url)),
    sku: product.sku,
    brand: { "@type": "Brand", name: product.vendor },
    offers: Number.isFinite(price) && price >= 0 ? {
      "@type": "Offer",
      url,
      price,
      priceCurrency: "MAD",
      availability: availableVariant ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
    } : undefined,
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{
        __html: JSON.stringify(structuredData).replace(/</g, "\\u003c"),
      }} />
      <ProductDetailView product={product} relatedProducts={relatedProducts} />
    </>
  );
}
