import { imageUrl } from "../../market-ad-model";

const entities: Record<string, string> = {
  amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", ndash: "–", mdash: "—",
  eacute: "é", egrave: "è", ecirc: "ê", agrave: "à", ccedil: "ç", rsquo: "’",
};
export function decode(value: string) {
  return value.replace(/&(#(?:x[\da-f]+|\d+)|[a-z]+);/gi, (entity, key: string) => {
    if (key[0] !== "#") return entities[key] ?? entity;
    const hex = key[1].toLowerCase() === "x";
    const number = parseInt(key.slice(hex ? 2 : 1), hex ? 16 : 10);
    return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : entity;
  });
}

export function attributes(tag: string) {
  const attrs: Record<string, string> = Object.create(null);
  for (const [, key, quoted, single, bare] of tag.matchAll(/([^\s=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    attrs[key.toLowerCase()] ??= decode(quoted ?? single ?? bare);
  }
  return attrs;
}

type JsonLd = { "@type"?: string | string[]; "@graph"?: unknown; mainEntity?: unknown; name?: unknown; image?: unknown };
function products(value: unknown, depth = 0): JsonLd[] {
  if (depth > 8 || !value || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.flatMap((item) => products(item, depth + 1));
  const item = value as JsonLd;
  if ([item["@type"]].flat().some((type) => typeof type === "string" && /(?:^|\/)Product$/.test(type))) return [item];
  return [item.mainEntity, item["@graph"]].flatMap((node) => products(node, depth + 1));
}

function imageValues(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap((item) => imageValues(item));
  if (typeof value === "string") return [value];
  if (!value || typeof value !== "object") return [];
  const item = value as { contentUrl?: unknown; url?: unknown };
  return [item.contentUrl, item.url].filter((link): link is string => typeof link === "string");
}

export function pageTitle(html: string) {
  return decode(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html)?.[1] ?? "").trim();
}

export function extractProduct(html: string, url: URL) {
  let product: JsonLd | undefined;
  const tags = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (_, tag: string, body: string) => {
      if (!product && attributes(tag).type?.toLowerCase() === "application/ld+json") {
        try { product = products(JSON.parse(body))[0]; } catch { /* Continue with page metadata. */ }
      }
      return "";
    })
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "");
  const metadata = new Map<string, string[]>();
  const productImages: string[] = [];
  for (const [tag, kind] of tags.matchAll(/<(meta|img)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi)) {
    const attrs = attributes(tag);
    if (kind.toLowerCase() === "meta") {
      const key = (attrs.property ?? attrs.name ?? "").toLowerCase();
      if (key && attrs.content) {
        const values = metadata.get(key);
        if (values) values.push(attrs.content);
        else metadata.set(key, [attrs.content]);
      }
      continue;
    }
    const src = attrs["data-src"] || attrs["data-original"] || attrs.src
      || (attrs["data-srcset"] || attrs.srcset)?.trim().split(/[,\s]/, 1)[0];
    if (src && /product|woocommerce|gallery|\/cdn\/shop\/files\//i.test([attrs.itemprop, attrs.class, attrs.id, src].join(" "))) {
      productImages.push(src);
    }
  }
  const heading = decode((/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i.exec(tags)?.[1] ?? "").replace(/<[^>]*>/g, " "));
  const name = [typeof product?.name === "string" ? product.name : "", metadata.get("og:title")?.[0], heading, pageTitle(tags)]
    .find((value) => value?.trim());
  const images = new Set<string>();
  for (const source of [
    ...imageValues(product?.image),
    ...["og:image", "og:image:url", "og:image:secure_url", "twitter:image", "twitter:image:src"].flatMap((key) => metadata.get(key) ?? []),
    ...productImages,
  ]) {
    if (!source.trim()) continue;
    const image = imageUrl(source, url);
    if (!image) continue;
    image.hash = "";
    images.add(image.href);
    if (images.size === 3) break;
  }
  return {
    productName: name?.trim().replace(/\s+/g, " ").slice(0, 500),
    storeName: (metadata.get("og:site_name")?.[0]?.trim() || url.hostname.replace(/^www\./, "")).slice(0, 500),
    isProduct: Boolean(product || metadata.get("og:type")?.some((value) => value.toLowerCase() === "product")
      || metadata.has("product:price:amount") || /\/products\/[^/]+|\/product\/[^/]+|\/produit\/[^/]+|\/dp\/[\w-]+/i.test(url.pathname)),
    images: [...images],
  };
}
