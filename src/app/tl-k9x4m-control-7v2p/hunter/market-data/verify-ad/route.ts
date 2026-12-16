import type { NextRequest } from "next/server";
import { z } from "zod";
import { adDetailUrl, linkField, webUrl, type AdPlatform, type AdVerification, type LinkStatus } from "../../market-ad-model";
import { json, marketAccess } from "../access";
import { extractProduct, pageTitle } from "./product-metadata";
import { readPublicPage } from "./public-page";

export const runtime = "nodejs";

const inputSchema = z.discriminatedUnion("platform", [
  z.object({ platform: z.literal("tiktok"), adLink: linkField }),
  z.object({ platform: z.literal("facebook"), adLink: linkField, productLink: linkField }),
]);

function statusOf(status: number, html: string): LinkStatus {
  const title = pageTitle(html);
  if (status === 404 || status === 410 || /^(?:404|page not found|page introuvable|this (?:page|content) isn.t available)\b/i.test(title)) return "invalid";
  if (status !== 200 || !html || /^(?:just a moment|access denied|log in|login|security check|verify (?:that )?you are human)\b/i.test(title)) return "blocked";
  return "verified";
}

async function checkAd(platform: AdPlatform, value: string): Promise<LinkStatus> {
  const url = adDetailUrl(platform, value);
  if (!url) return "invalid";
  try {
    const originalId = url.searchParams.get("id");
    const page = await readPublicPage(url, (target) => Boolean(adDetailUrl(platform, target.href))
      && (platform === "facebook" ? target.searchParams.get("id") === originalId
        : target.pathname.split("/")[4] === url.pathname.split("/")[4]));
    return statusOf(page.status, page.html);
  } catch {
    return "blocked";
  }
}

async function checkProduct(value: string): Promise<AdVerification> {
  const url = webUrl(value);
  if (!url) return { productStatus: "invalid" };
  try {
    const page = await readPublicPage(url);
    const productStatus = statusOf(page.status, page.html);
    return productStatus === "verified" ? { productStatus, ...extractProduct(page.html, page.url) } : { productStatus };
  } catch {
    return { productStatus: "blocked" };
  }
}

export async function POST(request: NextRequest) {
  const access = await marketAccess(request, true);
  if (!access.authorized) return access.response;
  const input = inputSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return json({ error: "Liens publicitaires invalides." }, 400);
  const result = input.data;
  const [adStatus, product] = await Promise.all([
    result.adLink.trim() ? checkAd(result.platform, result.adLink) : undefined,
    result.platform === "facebook" && result.productLink.trim() ? checkProduct(result.productLink) : undefined,
  ]);
  return json({ adStatus, ...product });
}
