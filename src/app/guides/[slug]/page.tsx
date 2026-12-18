import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GuideCover, GuideFaqs, GuideMarkdown, QuickAnswer, visibleGuideFaqs } from "@/components/guides/GuideContent";
import { guideAgeLabel, guideImageUrl, guidePath } from "@/lib/guides";
import { getGuideCatalog, getPublishedGuide, type PublishedGuide } from "@/lib/guides-server";
import { productPath, serializeJsonLd, STOREFRONT_ORIGIN, STOREFRONT_SHARE_IMAGE } from "@/lib/storefront-seo";
import { CHILD_STORE_CATEGORIES } from "@/lib/teflook-categories";

export const dynamic = "force-dynamic";
type PageProps = { params: Promise<{ slug: string }> };

function metaDescription(guide: PublishedGuide) {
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

  const title = `${guide.title_fr} | TefLook`;
  const description = metaDescription(guide);
  const url = guidePath(guide.slug);
  const cover = guideImageUrl(guide.cover_image_url);
  const images = cover ? [{ url: cover, alt: guide.title_fr }] : [STOREFRONT_SHARE_IMAGE];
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

async function RelatedProducts({ handles }: { handles: string[] }) {
  if (!handles.length) return null;
  const productsByHandle = await getGuideCatalog(handles).catch((error) => {
    console.error("Guide related products", error);
    return [];
  });
  const catalog = new Map(productsByHandle.map((product) => [product.handle, product]));
  const products = [...new Set(handles)].flatMap((handle) => {
    const product = catalog.get(handle);
    return product ? [product] : [];
  });
  if (!products.length) return null;
  const price = new Intl.NumberFormat("fr-MA", { style: "currency", currency: "MAD" });
  return (
    <section aria-labelledby="guide-products" className="space-y-4">
      <h2 id="guide-products" className="text-2xl font-bold">À découvrir chez TefLook</h2>
      <ul className="grid gap-4 sm:grid-cols-2">
        {products.map((product) => {
          const image = guideImageUrl(product.image);
          return (
            <li key={product.handle} className="overflow-hidden rounded-xl border border-[#4B9393]/25 bg-white">
              <Link href={productPath(product.handle)} className="group flex h-full items-center gap-3 p-3">
                {image && <Image src={image} alt="" width={80} height={80} unoptimized className="size-20 shrink-0 rounded-lg bg-[#FAF8F5] object-cover" />}
                <div className="min-w-0 space-y-1">
                  <h3 className="font-semibold wrap-anywhere group-hover:underline">{product.title}</h3>
                  <p className="text-sm">{price.format(product.price)}</p>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default async function GuidePage({ params }: PageProps) {
  const guide = await getPublishedGuide((await params).slug);
  if (!guide) notFound();

  const pillar = CHILD_STORE_CATEGORIES.find(({ slug }) => slug === guide.pillar_slug);
  const topics = [pillar?.titleFr, ...guide.age_stages.map(guideAgeLabel)].filter(Boolean);
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-8 sm:py-12">
      <GuideStructuredData guide={guide} />
      <nav aria-label="Fil d’Ariane" className="mb-6 flex flex-wrap gap-2 text-sm font-semibold">
        <Link href="/" className="underline underline-offset-4">Accueil</Link><span aria-hidden="true">/</span>
        <Link href="/guides" className="underline underline-offset-4">Guides</Link>
      </nav>
      <article className="space-y-8 sm:space-y-10">
        <header className="space-y-3">
          {topics.length > 0 && <p className="text-sm font-semibold">{topics.join(" · ")}</p>}
          <h1 className="font-display text-4xl font-bold tracking-tight wrap-anywhere sm:text-5xl">{guide.title_fr}</h1>
          {guide.excerpt_fr && <p className="text-lg leading-relaxed wrap-anywhere">{guide.excerpt_fr}</p>}
        </header>
        <QuickAnswer answer={guide.quick_answer_fr} />
        {guide.cover_image_url && <div className="overflow-hidden rounded-2xl"><GuideCover url={guide.cover_image_url} priority /></div>}
        <GuideMarkdown source={guide.body_fr} />
        <GuideFaqs items={guide.faq_items} />
        <RelatedProducts handles={guide.related_product_handles} />
      </article>
    </main>
  );
}
