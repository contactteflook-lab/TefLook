import type { Metadata } from "next";
import { CollectionsPageView } from "@/components/collections/CollectionsPageView";
import { STOREFRONT_SHARE_IMAGE } from "@/lib/storefront-seo";

export const revalidate = 300;

const title = "Nos Collections — TefLook";
const description = "Des outils d'apprentissage sans écran pensés pour chaque étape de l'enfant : discipline, intelligence émotionnelle, autonomie, confiance, créativité et esprit critique.";
const url = "/collections";
const images = [STOREFRONT_SHARE_IMAGE];

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: url },
  openGraph: { title, description, url, images, siteName: "TefLook", type: "website" },
  twitter: { card: "summary_large_image", title, description, images },
};

export default function CollectionsPage() {
  return <CollectionsPageView />;
}
