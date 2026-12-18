import type { Metadata } from "next";
import { GuideHub } from "@/components/guides/GuideHub";
import { CHILD_STORE_CATEGORIES } from "@/lib/teflook-categories";
import { GUIDE_AGES, guidePageNumber } from "@/lib/guides";
import { getPublishedGuideCards, getRecommendedGuideCards } from "@/lib/guides-server";
import { STOREFRONT_SHARE_IMAGE } from "@/lib/storefront-seo";

const title = "Guides pour les familles | TefLook";
const description = "Des repères et des activités sans écran pour accompagner les 3–14 ans au quotidien, de la créativité à l’autonomie et à la confiance.";
export const metadata: Metadata = {
  title, description,
  alternates: { canonical: "/guides" },
  openGraph: { title, description, url: "/guides", type: "website", siteName: "TefLook", images: [STOREFRONT_SHARE_IMAGE] },
  twitter: { title, description, card: "summary_large_image", images: [STOREFRONT_SHARE_IMAGE] },
};

export const dynamic = "force-dynamic";

export default async function GuidesPage({ searchParams }: {
  searchParams: Promise<{ age?: string | string[]; pilier?: string | string[]; page?: string | string[] }>;
}) {
  const query = await searchParams;
  const age = GUIDE_AGES.find((value) => value === query.age);
  const pillar = CHILD_STORE_CATEGORIES.find(({ slug }) => slug === query.pilier)?.slug;
  const page = guidePageNumber(typeof query.page === "string" ? query.page : null);
  const [{ guides, hasNext }, recommended] = await Promise.all([
    getPublishedGuideCards(age, pillar, page),
    getRecommendedGuideCards(),
  ]);
  return <GuideHub age={age} pillar={pillar} page={page} guides={guides} recommended={recommended} hasNext={hasNext} />;
}
