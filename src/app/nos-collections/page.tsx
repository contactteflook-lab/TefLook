import { CollectionsPageView } from "@/components/collections/CollectionsPageView";

export const revalidate = 300;

export { metadata } from "@/app/collections/page";

export default function NosCollectionsPage() {
  return <CollectionsPageView />;
}
