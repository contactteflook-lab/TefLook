"use client";

import Image from "next/image";
import { useQuery } from "@tanstack/react-query";
import { Package, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BUNDLE_ITEM_PREFIX, type StorefrontBundle } from "@/lib/bundles";
import { useCartStore } from "@/lib/shopify-cart";
import { mapItemToShopifyProduct } from "@/lib/shopify-storefront";
import { useTefLookLanguage } from "@/lib/teflook-language";

export function StorefrontBundles({ onAdded }: { onAdded: () => void }) {
  const { locale } = useTefLookLanguage();
  const isAr = locale === "ar";
  const { addItem, isLoading } = useCartStore();
  const { data: bundles = [] } = useQuery({
    queryKey: ["storefront-bundles"],
    staleTime: 60_000,
    queryFn: async (): Promise<StorefrontBundle[]> => {
      const response = await fetch("/api/bundles");
      if (!response.ok) throw new Error("Bundles indisponibles");
      return response.json();
    },
  });
  if (!bundles.length) return null;

  const money = new Intl.NumberFormat(isAr ? "ar-MA" : "fr-MA", { style: "currency", currency: "MAD" });
  async function add(bundle: StorefrontBundle) {
    const id = BUNDLE_ITEM_PREFIX + bundle.id;
    const title = isAr ? bundle.titleAr || bundle.title : bundle.title;
    const product = mapItemToShopifyProduct({
      id, title, title_ar: bundle.titleAr, title_fr: bundle.title, priceMad: bundle.price,
      images: bundle.products.map(({ image }) => image).filter(Boolean),
    });
    await addItem({ product, variantId: "var-" + id,
      variantTitle: isAr ? "باقة" : "Bundle", quantity: 1, price: product.priceRange.minVariantPrice });
    if (!useCartStore.getState().error) onAdded();
  }

  return (
    <section id="bundles" aria-labelledby="bundles-heading" className="mx-auto w-full max-w-7xl space-y-4 px-4 py-8 sm:px-6">
      <h2 id="bundles-heading" className="font-display text-2xl font-bold text-[#2E6F65] sm:text-3xl">
        {isAr ? "باقات تيفلوك" : "Les bundles TefLook"}
      </h2>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {bundles.map((bundle) => (
          <li key={bundle.id} className="flex flex-col gap-3 rounded-xl border border-[#4C8F8B]/30 bg-white p-4">
            <div className="flex flex-wrap gap-2">
              {bundle.products.slice(0, 4).map(({ id, image }) => (
                <span key={id} className="relative grid size-14 place-items-center overflow-hidden rounded-md bg-[#4C8F8B]/10">
                  {image ? <Image unoptimized src={image} alt="" fill sizes="56px" className="object-cover" />
                    : <Package aria-hidden="true" size={20} className="text-[#2E6F65]" />}
                </span>
              ))}
            </div>
            <div>
              <h3 className="font-display text-lg font-bold">{isAr ? bundle.titleAr || bundle.title : bundle.title}</h3>
              <p className="text-sm text-[#395851]">{bundle.products.map((product) => isAr ? product.titleAr || product.title : product.title).join(isAr ? "، " : ", ")}</p>
            </div>
            <div className="mt-auto flex flex-wrap items-center gap-2">
              <strong className="text-[#2E6F65]"><bdi>{money.format(bundle.price)}</bdi></strong>
              {bundle.basePrice > bundle.price && (
                <span className="rounded bg-[#E7B84B]/25 px-2 py-1 text-xs text-[#1A3C34]">
                  {isAr ? "توفير" : "Économie"} <bdi>{money.format(bundle.basePrice - bundle.price)}</bdi>
                </span>
              )}
            </div>
            <Button type="button" onClick={() => void add(bundle)} disabled={!bundle.available || isLoading}
              className="w-full bg-[#2E6F65] text-white hover:bg-[#255A52]">
              {bundle.available && <Plus aria-hidden="true" size={16} />}
              {bundle.available ? (isAr ? "أضف الباقة للسلة" : "Ajouter le bundle au panier") : (isAr ? "غير متوفر" : "Indisponible")}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
