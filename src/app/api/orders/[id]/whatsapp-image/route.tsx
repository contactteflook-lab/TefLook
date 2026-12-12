import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { mapRowToCODOrder, normalizeProductImages } from "@/lib/cod-service";
import { imageToken, sameSecret, storeOrigin } from "@/lib/whatsapp-cloud";
import { checkDb, findWhatsAppOrder, whatsappDb } from "@/lib/whatsapp-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const BACKGROUND = "#FAF8F5";
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function imageUrl(value: string) {
  if (!value.trim()) return null;
  try {
    const url = new URL(value, storeOrigin());
    return url.protocol === "https:" && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function publicAssetHosts() {
  const r2PublicUrl = imageUrl(process.env.R2_PUBLIC_URL || "");
  return new Set([
    new URL(storeOrigin()).host, "www.teflook.com", "images.unsplash.com", "cdn.shopify.com",
    process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host : "",
    r2PublicUrl?.host || "", "*.r2.dev", "pub-89584fcbd2c94d70ac0e008deec66c4e.r2.dev",
    ...(process.env.WHATSAPP_IMAGE_HOSTS || "").split(",").map((host) => host.trim().toLowerCase()),
  ]);
}

function isPublicAssetHost(url: URL, hosts: Set<string>) {
  return hosts.has(url.host) ||
    (hosts.has("*.r2.dev") && !url.port && /^[a-z0-9-]+\.r2\.dev$/.test(url.hostname));
}

async function loadImage(url: URL, hosts: Set<string>) {
  // The renderer only fetches from public asset hosts and rejects redirects.
  if (!isPublicAssetHost(url, hosts)) return null;
  try {
    const result = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(6_000) });
    if (!result.ok || !result.body || Number(result.headers.get("content-length")) > MAX_IMAGE_BYTES) return null;
    const reader = result.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_IMAGE_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const { data, info } = await sharp(Buffer.concat(chunks), { limitInputPixels: 20_000_000 })
      .rotate().resize(560, 560, { fit: "inside", withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true });
    return { src: `data:image/png;base64,${data.toString("base64")}`, width: info.width, height: info.height };
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!process.env.WHATSAPP_APP_SECRET || !sameSecret(req.nextUrl.searchParams.get("token") || "", imageToken(id))) {
    return new Response("Not found", { status: 404 });
  }

  try {
    const db = whatsappDb();
    const row = await findWhatsAppOrder(db, id);
    if (!row) return new Response("Not found", { status: 404 });
    const seen = new Set<string>();
    const products = mapRowToCODOrder(row).items.filter((item) => {
      const key = item.productId || item.title;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 4);
    const ids = products.map((item) => item.productId).filter(Boolean);
    const catalog = ids.length ? await db.from("products").select("*").in("id", ids) : { data: [], error: null };
    checkDb(catalog.error);
    const byId = new Map(catalog.data?.map((product) => [String(product.id), normalizeProductImages(product)]));
    const hosts = publicAssetHosts();
    const logo = new URL("/logo-icon.png", storeOrigin());
    const urls = products.map((item) => {
      const originals = byId.get(item.productId) ?? [];
      const original = item.imageUrl || "";
      const saved = imageUrl(original);
      return saved && (originals.includes(original) || isPublicAssetHost(saved, hosts))
        ? saved : imageUrl(originals[0] || "") ?? logo;
    });
    if (urls.length <= 1) return Response.redirect(urls[0] ?? logo);

    const images = await Promise.all(urls.map((url) => loadImage(url, hosts)));
    const cols = 2;
    const rows = images.length === 2 ? 1 : 2;
    const width = rows === 1 ? 1200 : 1000;
    const height = rows === 1 ? 630 : 1000;
    const tileWidth = width / cols;
    const tileHeight = height / rows;

    return new ImageResponse(
      <div style={{ display: "flex", flexWrap: "wrap", width, height, background: BACKGROUND }}>
        {images.map((photo, index) => (
          <div key={index} style={{ display: "flex", width: tileWidth, height: tileHeight, alignItems: "center", justifyContent: "center" }}>
            {photo && (
              // ImageResponse renders the native img element.
              // eslint-disable-next-line @next/next/no-img-element
              <img alt="" src={photo.src} width={tileWidth - 44} height={tileHeight - 44} style={{ objectFit: "contain" }} />
            )}
          </div>
        ))}
      </div>,
      { width, height, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("WhatsApp product image failed", id, error);
    return new Response("Image unavailable", { status: 502 });
  }
}
