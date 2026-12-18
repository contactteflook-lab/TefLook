import type { Metadata } from "next";
import { after } from "next/server";
import { GuideArticle } from "@/components/guides/GuideArticle";
import { GuideMarkdown } from "@/components/guides/GuideMarkdown";
import { notFound } from "next/navigation";
import { visibleGuideFaqs } from "@/components/guides/GuideContent";
import { guideImageUrl, guidePath } from "@/lib/guides";
import { getGuideCatalog, getPublishedGuide, getRecommendedGuideCards, incrementGuideViews, type PublishedGuide } from "@/lib/guides-server";
import { serializeJsonLd, STOREFRONT_ORIGIN, STOREFRONT_SHARE_IMAGE } from "@/lib/storefront-seo";

export const dynamic = "force-dynamic";
type PageProps = { params: Promise<{ slug: string }> };

function metaDescription(guide: PublishedGuide) {
  if (guide.seo_description) return guide.seo_description;
  const clean = (text: string) => text.replace(/\s+/g, " ").trim();
  let description = clean(guide.excerpt_fr);
  if (description.length < 120) {
    description = [description, clean(guide.quick_answer_fr)].filter(Boolean).join(" ");
  }
  if (description.length < 120) {
    description = [description, "Retrouvez les guides TefLook pour accompagner les 3–14 ans avec des repères et des idées à partager en famille au quotidien."].filter(Boolean).join(" ");
  }
  if (description.length <= 160) return description;
  const start = Array.from(description).slice(0, 159).join("");
  const boundary = start.lastIndexOf(" ");
  return `${boundary >= 119 ? start.slice(0, boundary) : start}…`;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const guide = await getPublishedGuide((await params).slug);
  if (!guide) notFound();

  const title = guide.seo_title || `${guide.title_fr} | TefLook`;
  const description = metaDescription(guide);
  const url = guidePath(guide.slug);
  const cover = guideImageUrl(guide.cover_image_url);
  const images = cover ? [{ url: cover, alt: guide.cover_image_alt || guide.title_fr }] : [STOREFRONT_SHARE_IMAGE];
  return {
    title, description,
    alternates: { canonical: url },
    openGraph: {
      title, description, url, type: "article", locale: "fr_MA", siteName: "TefLook", images,
      publishedTime: guide.published_at ?? undefined, modifiedTime: guide.updated_at,
    },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

function GuideStructuredData({ guide }: { guide: PublishedGuide }) {
  const articleUrl = new URL(guidePath(guide.slug), STOREFRONT_ORIGIN).href;
  const image = new URL(guideImageUrl(guide.cover_image_url) ?? STOREFRONT_SHARE_IMAGE.url, STOREFRONT_ORIGIN).href;
  const faqs = visibleGuideFaqs(guide.faq_items);
  const article = {
    "@type": "Article", headline: guide.title_fr, inLanguage: "fr-MA",
    description: metaDescription(guide), image, mainEntityOfPage: articleUrl,
    datePublished: guide.published_at ?? undefined, dateModified: guide.updated_at,
    author: { "@type": "Organization", name: "TefLook", url: STOREFRONT_ORIGIN },
    publisher: { "@type": "Organization", name: "TefLook", url: STOREFRONT_ORIGIN },
  };
  const breadcrumbs = {
    "@type": "BreadcrumbList",
    itemListElement: [
      { name: "Accueil", item: STOREFRONT_ORIGIN },
      { name: "Guides", item: new URL("/guides", STOREFRONT_ORIGIN).href },
      { name: guide.title_fr, item: articleUrl },
    ].map((entry, index) => ({ "@type": "ListItem", position: index + 1, ...entry })),
  };
  const faq = {
    "@type": "FAQPage",
    mainEntity: faqs.map(({ question, answer }) => ({
      "@type": "Question", name: question, acceptedAnswer: { "@type": "Answer", text: answer },
    })),
  };
  const json = serializeJsonLd({ "@context": "https://schema.org", "@graph": faqs.length ? [article, breadcrumbs, faq] : [article, breadcrumbs] });
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}

export default async function GuidePage({ params }: PageProps) {
  const guide = await getPublishedGuide((await params).slug);
  if (!guide) notFound();

  after(() => incrementGuideViews(guide.slug));
  const [candidates, products] = await Promise.all([
    getRecommendedGuideCards(guide.slug).catch((error) => {
      console.error("Guide recommendations", error);
      return [];
    }),
    guide.related_product_handles.length
      ? getGuideCatalog(guide.related_product_handles).catch(() => [])
      : [],
  ]);
  const catalog = new Map(products.map((product) => [product.handle, product]));
  const related = [...new Set(guide.related_product_handles)].flatMap((handle) => {
    const product = catalog.get(handle);
    return product ? [product] : [];
  });
  const { body_fr, body_ar, ...article } = guide;

  return (
    <>
      <GuideStructuredData guide={guide} />
      <GuideArticle key={guide.slug} guide={article} candidates={candidates} products={related}
        bodyFr={<GuideMarkdown source={body_fr} />}
        bodyAr={body_ar?.trim() ? <GuideMarkdown source={body_ar} /> : null} />
    </>
  );
}
