export function canOptimizeStorefrontImage(src: string) {
  if (src.startsWith("/") && !src.startsWith("//")) return true;
  if (!URL.canParse(src)) return false;

  const url = new URL(src);
  if (url.protocol !== "https:") return false;

  if (url.hostname === "images.unsplash.com" || url.hostname.endsWith(".supabase.co")) return true;
  if (!url.port && url.hostname.endsWith(".r2.dev")) return true;

  const publicBase = process.env.NEXT_PUBLIC_STOREFRONT_R2_IMAGE_BASE;
  return publicBase ? url.href.startsWith(publicBase) : false;
}
