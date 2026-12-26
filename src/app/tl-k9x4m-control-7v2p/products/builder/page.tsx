import { ProductPageBuilder } from "@/components/admin/ProductPageBuilder";

export const dynamic = "force-dynamic";

export default async function ProductPageBuilderPage({ searchParams }: {
  searchParams: Promise<{ id?: string }>;
}) {
  return <ProductPageBuilder initialId={(await searchParams).id} />;
}
