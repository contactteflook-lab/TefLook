import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { mapItemToShopifyProduct, type ShopifyProduct } from "@/lib/shopify-storefront";
import { getCachedPublicProductsData } from "@/lib/storefront-cache";
import { readPublishedProductLayout } from "@/lib/product-layout-public";
import { CHILD_STORE_CATEGORIES, matchesProductCategory } from "@/lib/teflook-categories";
import { cache } from "react";
import type { LayoutLocale } from "@/lib/product-layout";
import { ProductDetailView } from "@/components/product/ProductDetailView";
import {
  productPath,
  serializeJsonLd,
  storefrontBreadcrumbs,
  STOREFRONT_ORIGIN,
  STOREFRONT_SHARE_IMAGE,
} from "@/lib/storefront-seo";

const getCachedProductAndRelated = cache(async (handle: string) => {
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
    return { product: null, relatedProducts: [], layout: null };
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

  const layout = await readPublishedProductLayout(product.id).catch(() => null);
  return { product, relatedProducts, layout };
});

export async function productMetadata(handle: string, locale: LayoutLocale = "fr"): Promise<Metadata> {
  const { product, layout } = await getCachedProductAndRelated(handle);

  if (!product) {
    return {
      title: "Produit non trouvé — TefLook",
    };
  }

  const localizedTitle = (locale === "ar" ? product.title_ar : product.title_fr) || product.title;
  const title = layout?.seo.title[locale].trim() || (localizedTitle + " — TefLook");
  const description = layout?.seo.description[locale].trim() || (locale === "ar"
    ? truncateMetaText(metaPlainText(product.description_ar) || localizedTitle, MAX_DESCRIPTION_LENGTH)
    : productMetaDescription(product));
  const frPath = productPath(product.handle);
  const arPath = frPath + "/ar";
  const url = locale === "ar" ? arPath : frPath;
  const images = productImageUrls(product.images.edges.map(({ node }) => node.url));
  const shareImages = images.length ? [{ url: images[0], alt: product.title }] : [STOREFRONT_SHARE_IMAGE];

  return {
    title,
    description,
    alternates: { canonical: url, languages: { fr: frPath, ar: arPath } },
    openGraph: { title, description, url, images: shareImages, siteName: "TefLook", type: "website", locale: locale === "ar" ? "ar_MA" : "fr_MA" },
    twitter: { card: "summary_large_image", title, description, images: shareImages },
  };
}

const MIN_DESCRIPTION_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 160;

function textFromHtml(node: DefaultTreeAdapterTypes.ChildNode): string {
  if (node.nodeName === "#text") return (node as DefaultTreeAdapterTypes.TextNode).value;
  if (!("tagName" in node) || /^(script|style|template)$/.test(node.tagName)) return "";

  const text = node.childNodes.map(textFromHtml).join("");
  return /^(address|article|blockquote|br|div|h[1-6]|hr|li|p|section|td|th|tr)$/.test(node.tagName)
    ? ` ${text} `
    : text;
}

function metaPlainText(value?: string) {
  if (!value) return "";
  return parseFragment(value).childNodes.map(textFromHtml).join("")
    .replace(/[\u00ad\u200b\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function truncateMetaText(text: string, maxLength: number, minLength = 0) {
  if (text.length <= maxLength) return text;

  const excerpt = text.slice(0, maxLength - 1).replace(/[\uD800-\uDBFF]$/, "");
  const lastSpace = text.lastIndexOf(" ", excerpt.length);
  const end = lastSpace >= Math.max(minLength - 1, excerpt.length - 12) ? lastSpace : excerpt.length;
  return `${excerpt.slice(0, end)}…`;
}

function metaSentence(text: string) {
  return /[.!?…]$/.test(text) ? text : `${text}.`;
}

function productMetaDescription(product: ShopifyProduct) {
  const summary = metaPlainText(product.description_fr)
    || metaPlainText(product.description)
    || metaPlainText(product.pageContent?.story_intro);
  if (summary.length >= MIN_DESCRIPTION_LENGTH) {
    return truncateMetaText(summary, MAX_DESCRIPTION_LENGTH, MIN_DESCRIPTION_LENGTH);
  }

  const delivery = "Paiement à la livraison sur TefLook.";
  const context = `Activité sans écran au Maroc. ${delivery}`;
  const sentence = summary ? metaSentence(summary) : "";
  if (summary) {
    for (const ending of [delivery, `Disponible au Maroc. ${delivery}`, context]) {
      const description = `${sentence} ${ending}`;
      if (description.length >= MIN_DESCRIPTION_LENGTH && description.length <= MAX_DESCRIPTION_LENGTH) {
        return description;
      }
    }
  }

  const title = metaPlainText(product.title_fr) || metaPlainText(product.title) || "cette activité";
  const age = metaPlainText(product.ageBracket);
  const pillar = CHILD_STORE_CATEGORIES.find(({ value }) => value === product.category)?.titleFr;
  const label = summary ? title : [title, age, pillar].filter(Boolean).join(" · ");
  const intro = `Découvrez ${label}`;
  const details = sentence ? `${sentence} ` : "";
  const fallbackContext = `${details}${context}`;
  const ending = `${metaSentence(intro)} ${fallbackContext}`.length >= MIN_DESCRIPTION_LENGTH
    ? fallbackContext
    : `${details}Une activité sans écran, disponible au Maroc. Commandez sur TefLook et payez à la livraison.`;
  const introBudget = MAX_DESCRIPTION_LENGTH - ending.length - 2;
  return `${metaSentence(truncateMetaText(intro, introBudget))} ${ending}`;
}

function productImageUrls(sources: string[]) {
  return [...new Set(sources.flatMap((src) => {
    if (!URL.canParse(src, STOREFRONT_ORIGIN)) return [];
    const url = new URL(src, STOREFRONT_ORIGIN);
    return url.protocol === "https:" || url.protocol === "http:" ? [url.href] : [];
  }))];
}

export async function StorefrontProductPage({ handle, locale = "fr" }: { handle: string; locale?: LayoutLocale }) {
  const { product, relatedProducts, layout } = await getCachedProductAndRelated(handle);

  if (!product) {
    notFound();
  }

  const path = productPath(product.handle) + (locale === "ar" ? "/ar" : "");
  const localizedTitle = (locale === "ar" ? product.title_ar : product.title_fr) || product.title;
  const url = `${STOREFRONT_ORIGIN}${path}`;
  const availableVariant = product.variants.edges.find(({ node }) => node.availableForSale)?.node;
  const price = Number((availableVariant ?? product.variants.edges[0]?.node)?.price.amount ?? product.priceRange.minVariantPrice.amount);
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${url}#product`,
    url,
    name: localizedTitle,
    description: (locale === "ar" ? product.description_ar : product.description) || undefined,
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
        __html: serializeJsonLd(structuredData),
      }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{
        __html: serializeJsonLd(storefrontBreadcrumbs({ name: localizedTitle, path })),
      }} />
      <ProductDetailView product={product} relatedProducts={relatedProducts} layout={layout} forcedLocale={locale} />
    </>
  );
}
