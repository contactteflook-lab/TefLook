import { z } from "zod";
import { adDetailUrl, facebookAd, likesRange, tiktokAd, webUrl } from "@/app/tl-k9x4m-control-7v2p/hunter/market-ad-model";
import { competitorProduct, keyOf, metricsSchema, researchSectionKeys, scopeSchema, upsertKeyword, type Market } from "@/app/tl-k9x4m-control-7v2p/hunter/market-model";
import { extensionResearchImportTables, researchImportKeywords, researchImportTables } from "@/app/tl-k9x4m-control-7v2p/hunter/market-research-import";

const keyword = z.string().trim().min(1).max(250);
const revision = z.number().int().min(0).max(2147483646);
const scope = scopeSchema.extend({
  topic: scopeSchema.shape.topic.default("teflook"),
  research_details: researchImportTables.optional(),
  keywords: researchImportKeywords.optional(),
  revision: revision.optional(),
});
const batch = <T extends z.ZodTypeAny>(item: T) => z.array(item).min(1).max(100);
const evidence = z.object({ text: z.string().max(700), landingUrl: z.string().max(4096).optional() }).optional();
const tiktok = tiktokAd.omit({ id: true, discovery: true, source: true, likes: true }).extend({ keyword, evidence });
const facebook = facebookAd.omit({ id: true, discovery: true, source: true, productVerified: true }).extend({ keyword, evidence });
const adScope = scope.extend({ filterEcommerceOnly: z.boolean().optional() });

export const payloadSchema = z.discriminatedUnion("target", [
  adScope.extend({
    target: z.literal("tiktok_ads"),
    items: batch(tiktok.refine((item) => Boolean(adDetailUrl("tiktok", item.adLink)), "Lien Top Ads invalide.")),
  }),
  adScope.extend({
    target: z.literal("facebook_library"), enrich: z.boolean().optional(),
    items: batch(facebook.refine((item) => Boolean(adDetailUrl("facebook", item.adLink)) &&
      (!item.productLink || Boolean(webUrl(item.productLink))), "Lien Meta ou produit invalide.")),
  }),
  scope.extend({
    target: z.literal("semrush"),
    items: batch(z.object({ keyword, metrics: metricsSchema.refine(
      (metrics) => Object.values(metrics).some((value) => value.trim()), "Aucune métrique Semrush.",
    ) })),
  }),
  scope.extend({ target: z.literal("competitor"), items: batch(competitorProduct) }),
  scope.extend({
    target: z.literal("research_details"),
    items: batch(z.object({ keyword, research_details: extensionResearchImportTables }).strict()).optional(),
  }),
]).superRefine((payload, context) => {
  if (payload.target !== "research_details") return;
  if (Boolean(payload.items) === Boolean(payload.research_details)) {
    context.addIssue({ code: "custom", path: ["research_details"], message: payload.items
      ? "Utilisez un seul format : research_details ou items[].research_details."
      : "Ajoutez research_details ou items[].research_details." });
    return;
  }
  if (!payload.items) return;
  for (const section of researchSectionKeys) {
    const count = payload.items.reduce((total, item) => total + (item.research_details[section]?.length ?? 0), 0);
    if (count > 100) {
      context.addIssue({ code: "custom", path: ["items", section], message: "Maximum 100 lignes par section et par envoi." });
    }
  }
});

export type Payload = z.infer<typeof payloadSchema>;
export type AdPayload = Extract<Payload, { target: "facebook_library" | "tiktok_ads" }>;

type StoredAd = { id: string; adLink: string };
function putAd<T extends StoredAd>(rows: { keyword: string; ads: T[] }[] | undefined, keyword: string,
  ad: Omit<T, "id">, identity: (link: string) => string | null | undefined) {
  const row = rows?.find((entry) => keyOf(entry.keyword) === keyOf(keyword));
  const ads = row?.ads ?? [];
  const index = ads.findIndex((entry) => identity(entry.adLink) === identity(ad.adLink));
  const previous = ads[index];
  const fields = Object.fromEntries(Object.entries(ad).filter(([, value]) =>
    value !== undefined && value !== "" && (!Array.isArray(value) || value.length)));
  const next = (previous ? { ...previous, ...fields } : { ...ad, id: crypto.randomUUID() }) as T;
  return upsertKeyword(rows ?? [], {
    keyword: row?.keyword ?? keyword,
    ads: previous ? ads.map((entry, i) => i === index ? next : entry) : [...ads, next],
  });
}

export function mergeImport(market: Market, payload: Exclude<Payload, { target: "research_details" }>): Market {
  switch (payload.target) {
    case "tiktok_ads": {
      let tiktokAds = market.tiktokAds;
      for (const { keyword, ...ad } of payload.items) {
        delete ad.evidence;
        tiktokAds = putAd(tiktokAds, keyword, {
          ...ad, discovery: "verified", source: "extension", likes: ad.exactLikes === undefined ? undefined : likesRange(ad.exactLikes),
        }, (link) => adDetailUrl("tiktok", link)?.pathname.split("/")[4]);
      }
      return { ...market, tiktokAds };
    }
    case "facebook_library": {
      let facebookAds = market.facebookAds;
      for (const { keyword, ...ad } of payload.items) {
        delete ad.evidence;
        facebookAds = putAd(facebookAds, keyword, { ...ad, discovery: "verified", source: "extension" },
          (link) => adDetailUrl("facebook", link)?.searchParams.get("id"));
      }
      return { ...market, facebookAds };
    }
    case "semrush": {
      let semrush = market.semrush;
      for (const { keyword, metrics } of payload.items) {
        const row = semrush.find((entry) => keyOf(entry.keyword) === keyOf(keyword));
        const fields = Object.fromEntries(Object.entries(metrics).filter(([, value]) => value.trim()));
        semrush = upsertKeyword(semrush, { ...row, keyword: row?.keyword ?? keyword, metrics: { ...row?.metrics, ...fields } });
      }
      return { ...market, semrush };
    }
    case "competitor": {
      const competitors = new Map((market.competitors ?? []).map((item) => [item.websiteUrl, item]));
      for (const item of payload.items) {
        const url = webUrl(item.websiteUrl)!;
        url.hash = "";
        const websiteUrl = url.href;
        const previous = competitors.get(websiteUrl);
        competitors.set(websiteUrl, {
          ...item, websiteUrl,
          keyword: item.keyword ?? previous?.keyword,
          pricing: item.pricing || previous?.pricing || "",
          reviews: item.reviews || previous?.reviews || "",
          images: item.images.length ? item.images : previous?.images ?? [],
        });
      }
      return { ...market, competitors: [...competitors.values()] };
    }
  }
}
