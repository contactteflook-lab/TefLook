import { adDetailUrl, webUrl, type AdPlatform, type AdVerification, type LinkStatus } from "../../market-ad-model";
import { extractProduct, pageTitle } from "./product-metadata";
import { readPublicPage } from "./public-page";

export function statusOf(status: number, html: string): LinkStatus {
  const title = pageTitle(html);
  if (status === 404 || status === 410 || /^(?:404|page not found|page introuvable|this (?:page|content) isn.t available)\b/i.test(title)) return "invalid";
  if (status !== 200 || !html || /^(?:just a moment|access denied|log in|login|security check|verify (?:that )?you are human)\b/i.test(title)) return "blocked";
  return "verified";
}

export async function checkAd(platform: AdPlatform, value: string, signal?: AbortSignal,
  evidence?: (html: string) => boolean): Promise<LinkStatus> {
  const url = adDetailUrl(platform, value);
  if (!url) return "invalid";
  try {
    const originalId = url.searchParams.get("id");
    const page = await readPublicPage(url, (target) => Boolean(adDetailUrl(platform, target.href))
      && (platform === "facebook" ? target.searchParams.get("id") === originalId
        : target.pathname.split("/")[4] === url.pathname.split("/")[4]), signal);
    const status = statusOf(page.status, page.html);
    return status === "verified" && evidence && !evidence(page.html) ? "blocked" : status;
  } catch {
    return "blocked";
  }
}

export async function checkProduct(value: string, signal?: AbortSignal): Promise<AdVerification> {
  const url = webUrl(value);
  if (!url) return { productStatus: "invalid" };
  try {
    const page = await readPublicPage(url, undefined, signal);
    const productStatus = statusOf(page.status, page.html);
    return productStatus === "verified"
      ? { productStatus, productLink: page.url.href, ...extractProduct(page.html, page.url) }
      : { productStatus };
  } catch {
    return { productStatus: "blocked" };
  }
}
