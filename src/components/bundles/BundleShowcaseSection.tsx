"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Layers,
  LoaderCircle,
  Package,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  buildBundleCartLineItem,
  getBundleSavings,
  getBundleThumbnails,
  type ProductBundle,
} from "@/lib/bundles";
import { useCartStore, type CartLineItem } from "@/lib/shopify-cart";
import { cn } from "@/lib/utils";

/* ── Shared Client Cache for Active Public Bundles ─────────────────────── */
let cachedPublicBundles: ProductBundle[] = [];
let cachedPublicBundlesAt = 0;
let inFlightBundlesPromise: Promise<ProductBundle[]> | null = null;

async function fetchPublicBundlesClient(): Promise<ProductBundle[]> {
  const now = Date.now();
  if (cachedPublicBundles.length > 0 && now - cachedPublicBundlesAt < 30_000) {
    return cachedPublicBundles;
  }
  if (inFlightBundlesPromise) return inFlightBundlesPromise;

  inFlightBundlesPromise = (async () => {
    try {
      const res = await fetch("/api/bundles");
      if (!res.ok) return cachedPublicBundles;
      const data = await res.json();
      const list = Array.isArray(data?.bundles)
        ? (data.bundles as ProductBundle[])
        : [];
      cachedPublicBundles = list;
      cachedPublicBundlesAt = Date.now();
      return list;
    } catch {
      return cachedPublicBundles;
    } finally {
      inFlightBundlesPromise = null;
    }
  })();

  return inFlightBundlesPromise;
}

export function usePublicBundles(): {
  bundles: ProductBundle[];
  loading: boolean;
} {
  const [bundles, setBundles] = useState<ProductBundle[]>(
    () => cachedPublicBundles
  );
  const [loading, setLoading] = useState(cachedPublicBundles.length === 0);

  useEffect(() => {
    let active = true;
    void fetchPublicBundlesClient().then((list) => {
      if (active) {
        setBundles(list);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return { bundles, loading };
}

/* ── Cover Art or Smart Collage of Included Kits ────────────────────────── */
export function BundleCoverArt({
  bundle,
  alt,
  className,
}: {
  bundle: ProductBundle;
  alt?: string;
  className?: string;
}) {
  const thumbs = getBundleThumbnails(bundle);
  if (bundle.cover_image) {
    return (
      <img
        src={bundle.cover_image}
        alt={alt || bundle.title_fr}
        className={cn("w-full h-full object-cover", className)}
      />
    );
  }

  return (
    <div
      className={cn(
        "w-full h-full grid gap-0.5 bg-[#E6EFEF]",
        thumbs.length === 1
          ? "grid-cols-1"
          : thumbs.length === 2
          ? "grid-cols-2"
          : "grid-cols-2 grid-rows-2",
        className
      )}
    >
      {thumbs.slice(0, 4).map((url, idx) => (
        <img
          key={`${url}-${idx}`}
          src={url}
          alt={alt || bundle.title_fr}
          className="w-full h-full object-cover"
        />
      ))}
    </div>
  );
}

/* ── Storefront Bundle Card ────────────────────────────────────────────── */
export function BundleCard({
  bundle,
  locale = "fr",
  onAdded,
}: {
  bundle: ProductBundle;
  locale?: "fr" | "ar";
  onAdded?: (bundleTitle: string) => void;
}) {
  const addItem = useCartStore((s) => s.addItem);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);

  const isAr = locale === "ar";
  const title = isAr && bundle.title_ar?.trim() ? bundle.title_ar : bundle.title_fr;
  const description =
    isAr && bundle.description_ar?.trim()
      ? bundle.description_ar
      : bundle.description_fr;
  const { savingsMad, savingsPct } = getBundleSavings(bundle);
  const kits = bundle.hydrated_items || [];
  const inStock = bundle.is_in_stock !== false;

  async function handleAddPack(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (adding || !inStock) return;
    setAdding(true);
    const lineItem = buildBundleCartLineItem(bundle, locale);
    await addItem(lineItem);
    setAdding(false);
    setAdded(true);
    setTimeout(() => setAdded(false), 1800);
    onAdded?.(title);
  }

  return (
    <article className="group rounded-3xl border border-[#4B9393]/18 bg-white overflow-hidden shadow-xs hover:shadow-lg hover:border-[#4B9393]/45 transition-all duration-300 flex flex-col justify-between">
      <div>
        <Link
          href={`/bundles/${bundle.slug}`}
          className="block relative aspect-[16/10] w-full overflow-hidden bg-[#F3EFE6]/60"
        >
          <BundleCoverArt
            bundle={bundle}
            alt={title}
            className="group-hover:scale-[1.03] transition-transform duration-500"
          />

          <div className="absolute top-3 start-3 flex flex-wrap gap-1.5">
            {bundle.badge_text && (
              <span className="rounded-full bg-[#F67D56] text-white px-3 py-1 text-[10px] font-extrabold tracking-wide shadow-sm">
                {bundle.badge_text}
              </span>
            )}
            {savingsPct > 0 && (
              <span className="rounded-full bg-[#1A3C34] text-white px-2.5 py-1 text-[10px] font-extrabold shadow-sm">
                -{savingsPct}%
              </span>
            )}
          </div>

          {!inStock && (
            <span className="absolute bottom-3 start-3 rounded-full bg-rose-600 text-white px-2.5 py-0.5 text-[10px] font-bold">
              {isAr ? "نفدت الكمية مؤقتاً" : "Rupture temporaire"}
            </span>
          )}
        </Link>

        <div className="p-5 space-y-3">
          <Link href={`/bundles/${bundle.slug}`} className="block">
            <h3 className="font-display text-lg font-extrabold text-[#1A3C34] group-hover:text-[#4B9393] transition-colors line-clamp-2">
              {title}
            </h3>
          </Link>

          {description && (
            <p className="text-xs text-[#1A3C34]/70 line-clamp-2 leading-relaxed">
              {description}
            </p>
          )}

          {/* Included Kits Summary */}
          {kits.length > 0 && (
            <div className="rounded-2xl bg-[#F3EFE6]/65 border border-[#4B9393]/12 p-3 space-y-1.5">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#4B9393] flex items-center gap-1">
                <Package size={11} />
                {isAr
                  ? `تحتوي هذه الباقة على (${kits.length} منتجات):`
                  : `Ce coffret inclut (${kits.length} kits) :`}
              </p>
              <ul className="space-y-1">
                {kits.map((k) => (
                  <li
                    key={k.product_id}
                    className="flex items-center gap-2 text-xs text-[#1A3C34]/85"
                  >
                    <Check size={12} className="text-[#4B9393] shrink-0" />
                    <span className="truncate font-medium">
                      <strong>{k.quantity}×</strong>{" "}
                      {isAr && k.title_ar?.trim() ? k.title_ar : k.title}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      <div className="px-5 pb-5 pt-2 border-t border-[#4B9393]/10 space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <span className="font-display text-2xl font-black text-[#1A3C34]">
              {bundle.bundle_price} {isAr ? "درهم" : "MAD"}
            </span>
            {bundle.compare_at_price > bundle.bundle_price && (
              <span className="text-sm line-through text-[#1A3C34]/45 font-semibold">
                {bundle.compare_at_price} {isAr ? "درهم" : "MAD"}
              </span>
            )}
          </div>
          {savingsMad > 0 && (
            <span className="text-[11px] font-extrabold text-[#F67D56]">
              {isAr
                ? `وفّر ${savingsMad} درهم`
                : `Économisez ${savingsMad} MAD`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            disabled={adding || !inStock}
            onClick={(e) => void handleAddPack(e)}
            className="flex-1 h-11 rounded-2xl bg-[#F67D56] hover:bg-[#e56c45] text-white font-bold text-xs sm:text-sm gap-2 cursor-pointer shadow-sm"
          >
            {adding ? (
              <LoaderCircle size={15} className="animate-spin" />
            ) : added ? (
              <>
                <Check size={15} />
                <span>{isAr ? "تمت الإضافة" : "Pack ajouté !"}</span>
              </>
            ) : (
              <>
                <ShoppingBag size={15} />
                <span>
                  {isAr ? "أضف الباقة للسلة" : "Ajouter le Pack"}
                </span>
              </>
            )}
          </Button>
          <Link
            href={`/bundles/${bundle.slug}`}
            className="h-11 px-3.5 rounded-2xl border border-[#4B9393]/25 hover:border-[#4B9393] text-[#1A3C34] hover:text-[#4B9393] inline-flex items-center justify-center text-xs font-bold transition"
            title={isAr ? "التفاصيل" : "Voir le détail"}
          >
            <ArrowRight size={15} className={cn(isAr && "rotate-180")} />
          </Link>
        </div>
      </div>
    </article>
  );
}

/* ── Homepage Section: "Nos Packs & Coffrets Éducatifs" ─────────────────── */
export function HomeBundlesSection({
  locale = "fr",
  onBundleAdded,
}: {
  locale?: "fr" | "ar";
  onBundleAdded?: (bundleTitle: string) => void;
}) {
  const { bundles } = usePublicBundles();
  const isAr = locale === "ar";

  if (!bundles || bundles.length === 0) return null;

  return (
    <section
      id="packs"
      className="store-shell py-12 sm:py-16"
      aria-label={
        isAr ? "باقاتنا ومجموعاتنا التعليمية" : "Nos Packs & Coffrets Éducatifs"
      }
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 sm:mb-10">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F67D56]/12 text-[#F67D56] px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider">
            <Layers size={13} />
            {isAr ? "توفير ذكي للأسر" : "Packs Économiques"}
          </span>
          <h2 className="mt-2 font-display text-2xl sm:text-3xl lg:text-4xl font-bold text-[#1A3C34] tracking-tight">
            {isAr
              ? "باقاتنا ومجموعاتنا التعليمية"
              : "Nos Packs & Coffrets Éducatifs"}
          </h2>
          <p className="mt-1.5 text-sm sm:text-base text-[#1A3C34]/75">
            {isAr
              ? "اجمع بين أدواتنا التعليمية واستفد من خصومات حصرية على الباقات الجاهزة."
              : "Combinez plusieurs kits complémentaires et économisez jusqu'à 25% avec nos coffrets prêts à offrir."}
          </p>
        </div>

        <Link
          href="/bundles"
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#4B9393] hover:text-[#F67D56] transition-colors shrink-0"
        >
          <span>
            {isAr ? "عرض جميع الباقات" : "Voir tous les Packs & Coffrets"}
          </span>
          <ArrowRight size={15} className={cn(isAr && "rotate-180")} />
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {bundles.slice(0, 6).map((bundle) => (
          <BundleCard
            key={bundle.id}
            bundle={bundle}
            locale={locale}
            onAdded={onBundleAdded}
          />
        ))}
      </div>
    </section>
  );
}

/* ── Product Detail Page Callout: "Disponible aussi dans ce Pack" ──────── */
export function ProductBundleOffersCard({
  productId,
  locale = "fr",
  onBundleAdded,
}: {
  productId: string;
  locale?: "fr" | "ar";
  onBundleAdded?: (bundleTitle: string) => void;
}) {
  const { bundles } = usePublicBundles();
  const addItem = useCartStore((s) => s.addItem);
  const [addingId, setAddingId] = useState<string | null>(null);
  const isAr = locale === "ar";

  const matching = bundles.filter((b) =>
    b.items.some((it) => it.product_id === productId)
  );
  if (matching.length === 0) return null;

  async function handleQuickAdd(bundle: ProductBundle) {
    if (addingId) return;
    setAddingId(bundle.id);
    await addItem(buildBundleCartLineItem(bundle, locale));
    setAddingId(null);
    const title = isAr && bundle.title_ar?.trim() ? bundle.title_ar : bundle.title_fr;
    onBundleAdded?.(title);
  }

  return (
    <div className="space-y-2.5">
      {matching.slice(0, 2).map((bundle) => {
        const title =
          isAr && bundle.title_ar?.trim() ? bundle.title_ar : bundle.title_fr;
        const { savingsMad, savingsPct } = getBundleSavings(bundle);
        const thumbs = getBundleThumbnails(bundle);
        return (
          <div
            key={bundle.id}
            className="rounded-2xl border-2 border-[#F67D56]/35 bg-gradient-to-br from-[#FFF8F5] to-[#F3EFE6]/65 p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#F67D56]">
                <Sparkles size={13} />
                {isAr
                  ? `متوفر أيضاً ضمن هذه الباقة ${savingsPct > 0 ? `بخصم -${savingsPct}%` : ""}`
                  : `Disponible aussi dans ce Pack ${savingsPct > 0 ? `avec -${savingsPct}% !` : "!"}`}
              </span>
              {savingsMad > 0 && (
                <span className="rounded-full bg-[#1A3C34] text-white px-2 py-0.5 text-[10px] font-bold">
                  -{savingsMad} MAD
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              <Link
                href={`/bundles/${bundle.slug}`}
                className="size-14 rounded-xl overflow-hidden border border-[#4B9393]/20 bg-white shrink-0 grid grid-cols-2 gap-px"
              >
                {thumbs.slice(0, 4).map((url, idx) => (
                  <img
                    key={`${url}-${idx}`}
                    src={url}
                    alt={title}
                    className="w-full h-full object-cover"
                  />
                ))}
              </Link>

              <div className="min-w-0 flex-1">
                <Link
                  href={`/bundles/${bundle.slug}`}
                  className="font-display text-sm font-bold text-[#1A3C34] hover:text-[#4B9393] line-clamp-1"
                >
                  {title}
                </Link>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-sm font-black text-[#4B9393]">
                    {bundle.bundle_price} {isAr ? "درهم" : "MAD"}
                  </span>
                  {bundle.compare_at_price > bundle.bundle_price && (
                    <span className="text-xs line-through text-[#1A3C34]/45">
                      {bundle.compare_at_price} MAD
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#1A3C34]/65 truncate mt-0.5">
                  {(bundle.hydrated_items || [])
                    .map(
                      (k) =>
                        `${k.quantity}× ${isAr && k.title_ar ? k.title_ar : k.title}`
                    )
                    .join(" + ")}
                </p>
              </div>

              <Button
                type="button"
                size="sm"
                disabled={addingId === bundle.id || bundle.is_in_stock === false}
                onClick={() => void handleQuickAdd(bundle)}
                className="rounded-xl bg-[#1A3C34] hover:bg-[#4B9393] text-white text-xs font-bold px-3 h-9 shrink-0 cursor-pointer"
              >
                {addingId === bundle.id ? (
                  <LoaderCircle size={13} className="animate-spin" />
                ) : isAr ? (
                  "اختر الباقة"
                ) : (
                  "Choisir ce Pack"
                )}
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ── Cart Line Item Bundle Breakdown Renderer ───────────────────────────── */
export function CartBundleLineMeta({
  item,
  isAr = false,
}: {
  item: CartLineItem;
  isAr?: boolean;
}) {
  if (!item.isBundle) return null;

  return (
    <div className="mt-1 space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full bg-[#4B9393]/12 text-[#2A7B7B] px-2 py-0.5 text-[10px] font-extrabold">
          <Layers size={10} />
          {isAr ? "باقة" : "Pack"}
        </span>
        {item.savingsBadge && (
          <span className="rounded-full bg-[#F67D56]/15 text-[#F67D56] px-2 py-0.5 text-[10px] font-bold">
            {item.savingsBadge}
          </span>
        )}
        {item.compareAtPriceMad &&
          item.compareAtPriceMad > Number(item.price.amount) && (
            <span className="text-[11px] line-through text-muted-foreground">
              {item.compareAtPriceMad} MAD
            </span>
          )}
      </div>
      {Array.isArray(item.bundleComponents) && item.bundleComponents.length > 0 && (
        <ul className="space-y-0.5 text-[11px] text-muted-foreground ps-1 border-s-2 border-[#4B9393]/25">
          {item.bundleComponents.map((comp) => (
            <li key={comp.productId} className="truncate">
              <strong className="text-foreground">{comp.quantity}×</strong>{" "}
              {isAr && comp.title_ar?.trim() ? comp.title_ar : comp.title}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
