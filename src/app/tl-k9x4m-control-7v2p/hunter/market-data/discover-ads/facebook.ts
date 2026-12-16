import { adDetailUrl, adSearchUrl, imageUrl, webUrl, type AdDiscoveryResult, type AdKeyword, type FacebookAd } from "../../market-ad-model";
import { checkProduct, statusOf } from "../verify-ad/check";
import { readPublicPage } from "../verify-ad/public-page";
import { countryName, pageRecords, productMatches, searchWeb } from "./web-search";

function isMeta(url: URL) {
  return (url.hostname === "facebook.com" || url.hostname.endsWith(".facebook.com")) && /^\/ads\/library\/?$/.test(url.pathname);
}

function storeUrl(raw: unknown) {
  if (typeof raw !== "string") return;
  const link = webUrl(raw);
  const target = link?.hostname === "l.facebook.com" ? webUrl(link.searchParams.get("u") ?? "") : link;
  if (target && !/(^|\.)(?:facebook|instagram|tiktok)\.com$/i.test(target.hostname)) return target;
}

function activeAds(html: string) {
  const ads = new Map<string, { id: string; store: string; links: URL[]; text: string; countries: unknown[] }>();
  for (const row of pageRecords(html)) {
    if (row.is_active !== true && row.isActive !== true) continue;
    const id = row.ad_archive_id ?? row.adArchiveID ?? row.adArchiveId;
    if (typeof id !== "string" || !/^\d+$/.test(id)) continue;
    const snapshot = row.snapshot as Record<string, unknown> | undefined;
    if (!snapshot) continue;
    const rawStore = row.page_name ?? row.pageName ?? snapshot.page_name ?? snapshot.pageName;
    const store = typeof rawStore === "string" ? rawStore.trim().slice(0, 500) : "";
    const cards = Array.isArray(snapshot.cards) ? snapshot.cards : [];
    const links = [snapshot.link_url ?? snapshot.linkUrl, ...cards.map((card) => card?.link_url ?? card?.linkUrl)]
      .map(storeUrl).filter((item): item is URL => Boolean(item));
    const body = snapshot.body as { text?: unknown } | undefined;
    const text = [body?.text, snapshot.title, ...cards.map((card) => card?.title)].filter((item) => typeof item === "string").join(" ");
    const countries = row.delivery_countries ?? row.deliveryCountries ?? row.country_codes;
    ads.set(id, { id, store, links, text, countries: Array.isArray(countries) ? countries : [] });
  }
  return [...ads.values()];
}

async function metaPage(url: URL, signal: AbortSignal) {
  try {
    const id = url.searchParams.get("id");
    const page = await readPublicPage(url, (target) => isMeta(target) && (
      id ? target.searchParams.get("id") === id :
        target.searchParams.get("country") === url.searchParams.get("country") &&
        target.searchParams.get("q") === url.searchParams.get("q") && target.searchParams.get("active_status") === "active"
    ), signal);
    if (statusOf(page.status, page.html) === "verified") return activeAds(page.html);
  } catch { /* Meta can require a browser session. */ }
  return [];
}

export async function hasActiveMetaAd(url: URL, signal: AbortSignal) {
  return (await metaPage(url, signal)).some(({ id }) => id === url.searchParams.get("id"));
}

function allowedImage(url: URL) {
  return Boolean(imageUrl(url.href)) && !/(^|\.)supabase\.(?:co|in)$/i.test(url.hostname)
    && !/\/storage\/v1\/(?:object|render\/image)\//i.test(url.pathname);
}

async function productAt(url: URL, keyword: string, signal: AbortSignal) {
  const product = await checkProduct(url.href, signal);
  if (product.productStatus !== "verified" || !product.isProduct || !product.productName ||
      !product.productLink || !product.storeName || !productMatches(keyword, product.productName)) return;
  const images = await Promise.all((product.images ?? []).map(async (source) => {
    try {
      const image = await readPublicPage(new URL(source), allowedImage, signal, true);
      return image.isImage ? image.url.href : undefined;
    } catch { return undefined; }
  }));
  const verifiedImages = [...new Set(images.filter((image): image is string => Boolean(image)))];
  if (!verifiedImages.length) return;
  return { productName: product.productName, storeName: product.storeName, productLink: product.productLink, images: verifiedImages };
}

function sameProduct(a: URL, b: URL) {
  return a.hostname.replace(/^www\./, "") === b.hostname.replace(/^www\./, "") &&
    a.pathname.replace(/\/$/, "") === b.pathname.replace(/\/$/, "");
}

export async function discoverFacebook({ keyword, product }: AdKeyword, country: string, signal: AbortSignal): Promise<AdDiscoveryResult<FacebookAd>> {
  const query = keyword.replaceAll('"', "");
  const market = countryName(country);
  const hint = product && !productMatches(keyword, product) ? ` ${product.slice(0, 100).replaceAll('"', "")}` : "";
  const [library, stores, indexed] = await Promise.all([
    metaPage(new URL(adSearchUrl("facebook", keyword, country)), signal),
    searchWeb(`"${query}" ${market}${hint} (inurl:products OR inurl:product OR inurl:produit OR inurl:dp)`, country, signal),
    searchWeb(`site:facebook.com/ads/library "${query}" ${market}`, country, signal),
  ]);
  const indexedAds = await Promise.all((indexed ?? []).flatMap((link) => {
    const detail = adDetailUrl("facebook", link.href);
    return detail ? [detail] : [];
  }).slice(0, 2).map(async (link) => (await metaPage(link, signal)).filter((ad) =>
    ad.id === link.searchParams.get("id") && (ad.countries.includes(country) || library.some(({ id }) => id === ad.id)))));
  const active = [...library, ...indexedAds.flat()].filter((ad) => ad.store);
  const links = new Map<string, URL>();
  for (const url of [...active.flatMap((ad) => ad.links), ...(stores ?? [])]) {
    if (!storeUrl(url.href)) continue;
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(?:utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
    }
    links.set(url.href, url);
    if (links.size === 4) break;
  }
  const products = await Promise.all([...links.values()].map(async (url) => ({ url, product: await productAt(url, keyword, signal) })));
  const seen = new Set<string>();
  const uniqueProducts = products.flatMap(({ url, product }) => {
    if (!product || seen.has(product.productLink)) return [];
    seen.add(product.productLink);
    return [{ url, product }];
  });
  const ads = await Promise.all(uniqueProducts.slice(0, 2).map(async ({ url, product: match }): Promise<FacebookAd> => {
    const search = adSearchUrl("facebook", match.storeName, country);
    const destination = new URL(match.productLink);
    const matches = (ad: typeof active[number]) => ad.links.some((link) =>
      sameProduct(link, url) || sameProduct(link, destination)) || (
      ad.store.toLowerCase() === match.storeName.toLowerCase() && productMatches(keyword, ad.text));
    const candidate = active.find(matches) ?? (await metaPage(new URL(search), signal)).find(matches);
    let exact: string | undefined;
    if (candidate) {
      const detail = `https://www.facebook.com/ads/library/?id=${candidate.id}`;
      if (await hasActiveMetaAd(new URL(detail), signal)) exact = detail;
    }
    return {
      ...match, id: crypto.randomUUID(), storeName: candidate?.store || match.storeName, productVerified: true,
      discovery: exact ? "verified" : "search-ready",
      adLink: exact ?? (candidate?.store ? adSearchUrl("facebook", candidate.store, country) : search),
    };
  }));
  return { ads, notice: !stores && !indexed ? "La recherche Google pour Meta est indisponible." : undefined };
}
