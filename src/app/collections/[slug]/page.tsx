import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import { CollectionDetailPageView } from "@/components/collections/CollectionDetailPageView";
import { fetchProducts } from "@/lib/shopify-storefront";
import {
  getChildStoreCategoryConfig,
  resolveChildStoreCategory,
  type ChildStoreCategory,
} from "@/lib/teflook-categories";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ivyavsllykqiimnkteon.supabase.co";
const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "sb_publishable_IkjoHS4mwYG9qEXkBWy8Xg_jw3TI_AF";

async function resolveSlugFromDatabase(slug: string): Promise<{
  category: ChildStoreCategory | null;
  name?: string;
  description?: string;
}> {
  const staticResolved = resolveChildStoreCategory(slug);
  try {
    const client = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data } = await client
      .from("categories")
      .select("slug, pillar_key, name, description")
      .eq("slug", slug)
      .maybeSingle();

    if (data) {
      const cat =
        staticResolved ||
        resolveChildStoreCategory(String(data.pillar_key || data.name || slug)) ||
        "discipline";
      return {
        category: cat,
        name: typeof data.name === "string" ? data.name : undefined,
        description: typeof data.description === "string" ? data.description : undefined,
      };
    }
  } catch {
    // ignore DB lookup error, use static resolver
  }

  return { category: staticResolved };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const resolved = await resolveSlugFromDatabase(slug);

  if (!resolved.category) {
    return {
      title: "Collection introuvable — TefLook",
    };
  }

  const config = getChildStoreCategoryConfig(resolved.category);

  return {
    title: `${resolved.name || config.titleFr} — Collections TefLook`,
    description: resolved.description || config.descFr,
  };
}

export default async function CollectionSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const resolved = await resolveSlugFromDatabase(slug);

  if (!resolved.category) {
    notFound();
  }

  const products = await fetchProducts();

  return (
    <CollectionDetailPageView
      category={resolved.category}
      initialProducts={products}
    />
  );
}
