import type { NextRequest } from "next/server";
import { z } from "zod";
import { adDetailUrl, linkField } from "../../market-ad-model";
import { json, marketAccess } from "../access";
import { hasActiveMetaAd } from "../discover-ads/facebook";
import { tiktokAdRecord } from "../discover-ads/tiktok";
import { checkAd, checkProduct } from "./check";

export const runtime = "nodejs";

const inputSchema = z.discriminatedUnion("platform", [
  z.object({ platform: z.literal("tiktok"), adLink: linkField }),
  z.object({ platform: z.literal("facebook"), adLink: linkField, productLink: linkField }),
]);

async function verifyAd(platform: "tiktok" | "facebook", value: string, signal: AbortSignal) {
  const url = adDetailUrl(platform, value);
  if (!url) return "invalid";
  if (platform === "facebook") return await hasActiveMetaAd(url, signal) ? "verified" : "blocked";
  return checkAd(platform, value, signal, (html) => Boolean(tiktokAdRecord(html, url.pathname.split("/")[4])));
}

export async function POST(request: NextRequest) {
  const access = await marketAccess(request, true);
  if (!access.authorized) return access.response;
  const input = inputSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return json({ error: "Liens publicitaires invalides." }, 400);
  if (globalThis.navigator?.userAgent === "Cloudflare-Workers") {
    return json({ error: "Vérifiez les liens dans le navigateur et capturez les annonces avec l’extension." }, 503);
  }
  const result = input.data;
  const [adStatus, product] = await Promise.all([
    result.adLink.trim() ? verifyAd(result.platform, result.adLink, request.signal) : undefined,
    result.platform === "facebook" && result.productLink.trim() ? checkProduct(result.productLink, request.signal) : undefined,
  ]);
  return json({ adStatus, ...product });
}
