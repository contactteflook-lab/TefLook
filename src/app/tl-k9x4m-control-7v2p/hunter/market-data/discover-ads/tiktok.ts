import {
  adDays, adDetailUrl, adFormats, adSearchUrl, likesRange, webUrl,
  type AdDiscoveryResult, type AdKeyword, type TikTokAd,
} from "../../market-ad-model";
import { checkAd, checkProduct } from "../verify-ad/check";
import { countryName, fetchText, pageRecords, parseJson, productMatches, searchWeb } from "./web-search";

const salesFilters = "3,8,15";
const objectives: Record<string, TikTokAd["objective"]> = {
  campaign_objective_conversion: "Conversions",
  campaign_objective_lead_generation: "Lead Generation",
  campaign_objective_product_sales: "Product Sales",
};

function metadata(row: Record<string, unknown>) {
  const name = (value: unknown) => typeof value === "string" ? value.trim().slice(0, 500) : "";
  const id = name(row.id);
  const title = name(row.ad_title ?? row.adTitle);
  const brandName = name(row.brand_name ?? row.brandName);
  const landing = webUrl(name(row.landing_page ?? row.landingPage ?? row.landingPageUrl));
  const rawObjective = name(row.objective_key ?? row.objectiveKey);
  const objective = Object.hasOwn(objectives, rawObjective) ? objectives[rawObjective] : undefined;
  const like = row.like;
  const exactLikes = typeof like === "number" && Number.isSafeInteger(like) && like >= 0 ? like : undefined;
  const spark = row.is_spark_ad ?? row.isSparkAd;
  const format = typeof spark === "boolean" ? adFormats[spark ? 0 : 1] : undefined;
  const regions = row.country_code ?? row.countryCode;
  const countries = Array.isArray(regions) ? regions : typeof regions === "string" ? regions.split(",") : [];
  const timestamp = row.last_shown_at ?? row.lastShownAt ?? row.last_shown_date;
  const lastShown = typeof timestamp === "number" ? timestamp * (timestamp < 1e12 ? 1000 : 1)
    : typeof timestamp === "string" ? Date.parse(timestamp) : NaN;
  return { id, title, brandName, landing, objective, exactLikes, format, countries, lastShown };
}

export function tiktokAdRecord(html: string, id: string) {
  for (const row of pageRecords(html)) {
    if (row.id === id && (row.ad_title || row.adTitle)) return metadata(row);
  }
}

async function topAds(keyword: string, country: string, days: NonNullable<TikTokAd["days"]>, format: NonNullable<TikTokAd["format"]>, signal: AbortSignal) {
  const endpoint = new URL("https://ads.tiktok.com/creative_radar_api/v1/top_ads/v2/list");
  endpoint.search = new URLSearchParams({
    country_code: country, keyword, period: days, objective: salesFilters, ad_format: format === "Spark Ads" ? "1" : "2",
    order_by: "like", page: "1", limit: "20",
  }).toString();
  const response = parseJson(await fetchText(endpoint, signal, "application/json")) as {
    code?: number; data?: { materials?: Record<string, unknown>[] };
  } | undefined;
  if (response?.code !== 0 || !Array.isArray(response.data?.materials)) return [];
  return response.data.materials.filter((row) => row && typeof row === "object").map(metadata)
    .filter((row) => /^\d+$/.test(row.id) && row.objective && (!row.format || row.format === format) &&
      (!row.countries.length || row.countries.includes(country)) &&
      productMatches(keyword, `${row.title} ${row.brandName} ${row.landing?.pathname ?? ""}`));
}

export async function discoverTikTok({ keyword }: AdKeyword, country: string, signal: AbortSignal): Promise<AdDiscoveryResult<TikTokAd>> {
  const found = new Map<TikTokAd["format"], TikTokAd>();
  for (const days of adDays) {
    if (signal.aborted) break;
    const pending = adFormats.filter((format) => found.get(format)?.discovery !== "verified");
    if (!pending.length) break;
    const [lists, links] = await Promise.all([
      Promise.all(pending.map((format) => topAds(keyword, country, days, format, signal))),
      searchWeb(`site:ads.tiktok.com/business/creativecenter/topads "${keyword.replaceAll('"', '')}" ${countryName(country)}`, country, signal, days),
    ]);
    const candidates = new Map<string, { link: URL; listed?: ReturnType<typeof metadata>; format?: TikTokAd["format"] }>();
    lists.forEach((list, index) => {
      for (const listed of list.slice(0, 2)) {
        const link = new URL(`https://ads.tiktok.com/business/creativecenter/topads/${listed.id}/pc/en`);
        candidates.set(listed.id, { link, listed, format: pending[index] });
      }
    });
    for (const result of links ?? []) {
      const link = adDetailUrl("tiktok", result.href);
      const id = link?.pathname.split("/")[4];
      if (!link || !id || candidates.has(id)) continue;
      candidates.set(id, { link });
      if (candidates.size >= 4) break;
    }
    const checked = await Promise.all([...candidates].map(async ([id, { link, listed, format }]) => {
      let details: ReturnType<typeof metadata> | undefined;
      const status = await checkAd("tiktok", link.href, signal, (html) => {
        details = tiktokAdRecord(html, id);
        return Boolean(details);
      });
      const ad = details ?? listed;
      const actualFormat = details?.format ?? format;
      const objective = ad?.objective ?? listed?.objective;
      if (!ad || !actualFormat || !objective || found.get(actualFormat)?.discovery === "verified") return;
      if (ad.countries.length && !ad.countries.includes(country)) return;
      if (!listed && (!ad.countries.includes(country) || !Number.isFinite(ad.lastShown) ||
        ad.lastShown > Date.now() || Date.now() - ad.lastShown > Number(days) * 86_400_000 ||
        !productMatches(keyword, `${ad.title} ${ad.brandName} ${ad.landing?.pathname ?? ""}`))) return;
      const verified = status === "verified";
      const landing = ad.landing ?? listed?.landing;
      const product = landing && await checkProduct(landing.href, signal);
      const exactLikes = ad.exactLikes ?? listed?.exactLikes;
      return {
        id: crypto.randomUUID(), days, format: actualFormat, objective, exactLikes,
        likes: exactLikes === undefined ? undefined : likesRange(exactLikes),
        brandName: ad.brandName || listed?.brandName || "",
        storeName: product?.storeName ?? landing?.hostname.replace(/^www\./, "") ?? "",
        productName: product?.productName ?? "",
        discovery: verified ? "verified" : "search-ready",
        adLink: verified ? link.href : adSearchUrl("tiktok", keyword, country, days, { format: actualFormat, objectives: salesFilters }),
      } satisfies TikTokAd;
    }));
    for (const ad of checked) {
      if (!ad) continue;
      const previous = found.get(ad.format);
      if (!previous || (previous.discovery === "search-ready" && ad.discovery === "verified")) found.set(ad.format, ad);
    }
  }
  const ads = adFormats.map((format): TikTokAd => found.get(format) ?? ({
    id: crypto.randomUUID(), days: "180", format, brandName: "", storeName: "", productName: "",
    discovery: "search-ready", adLink: adSearchUrl("tiktok", keyword, country, "180", { format, objectives: salesFilters }),
  }));
  return { ads };
}
