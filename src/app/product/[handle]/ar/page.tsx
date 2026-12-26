import { productMetadata, StorefrontProductPage } from "@/components/product/StorefrontProductPage";

export const revalidate = 300;

type Props = { params: Promise<{ handle: string }> };

export async function generateMetadata({ params }: Props) {
  return productMetadata((await params).handle, "ar");
}

export default async function ProductPage({ params }: Props) {
  return <StorefrontProductPage handle={(await params).handle} locale="ar" />;
}
