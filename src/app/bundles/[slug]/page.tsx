import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getCachedPublicBundlesData } from "@/lib/storefront-cache";
import { BundleDetailView } from "@/components/bundles/BundleDetailView";

export const revalidate = 300;

async function findCachedBundle(slug: string) {
  const normalized = slug.trim().toLowerCase();
  const bundles = await getCachedPublicBundlesData();
  return (
    bundles.find(
      (b) =>
        b.slug.toLowerCase() === normalized || b.id.toLowerCase() === normalized
    ) || null
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const bundle = await findCachedBundle(slug);
  if (!bundle) {
    return { title: "Pack introuvable — TefLook" };
  }
  return {
    title: `${bundle.title_fr} — TefLook`,
    description:
      bundle.description_fr ||
      `${bundle.title_fr} à ${bundle.bundle_price} MAD sur TefLook.`,
  };
}

export default async function BundleDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const bundle = await findCachedBundle(slug);

  if (!bundle) {
    notFound();
  }

  return <BundleDetailView bundle={bundle} />;
}
