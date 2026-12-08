import type { CsvColumnDef } from "@/lib/data-transfer";

export type HunterTimeframe = "24h" | "7j" | "1m";

export type HunterAdPlatform =
  | "TikTok Ads"
  | "TikTok Product"
  | "TikTok Keyword"
  | "Facebook Library"
  | "4 Win Countries";

export type HunterElMahdiValidation = "Pending" | "Approved" | "Rejected";

export type HunterTableKey =
  | "keywords"
  | "ads"
  | "competitors"
  | "sourcing"
  | "filtrage";

export type HunterTabId =
  | "trends"
  | "cities"
  | "semrush"
  | "tiktok"
  | "facebook"
  | "competitors"
  | "sourcing"
  | "filtrage";

export type HunterNicheMode = "teflook" | "winning_ecom" | "mixed";

export type HunterNicheCategory = "TefLook" | "Autres Niches E-commerce";

export const HUNTER_NICHE_CATEGORIES: HunterNicheCategory[] = [
  "TefLook",
  "Autres Niches E-commerce",
];

const TEFLOOK_DETECTION_RE =
  /teflook|montessori|enfant|kids|éveil|eveil|jouet|éducatif|educatif|routine|sans écran|sans ecran|scolaire|parent|baby|bébé|bebe|toddler/i;

export function normalizeHunterNicheCategory(
  raw: unknown,
  fallbackText = ""
): HunterNicheCategory {
  const s = String(raw || "").trim();
  if (s === "TefLook") return "TefLook";
  if (s === "Autres Niches E-commerce") return "Autres Niches E-commerce";
  if (/teflook/i.test(s)) return "TefLook";
  if (s && /autres|ecom|general/i.test(s)) return "Autres Niches E-commerce";
  return TEFLOOK_DETECTION_RE.test(fallbackText)
    ? "TefLook"
    : "Autres Niches E-commerce";
}

export function inferHunterNicheCategory(
  row: Record<string, any> | null | undefined
): HunterNicheCategory {
  if (!row) return "Autres Niches E-commerce";
  if (row.niche_category === "TefLook") return "TefLook";
  if (row.niche_category === "Autres Niches E-commerce") {
    return "Autres Niches E-commerce";
  }
  const combined = [
    row.product_categories,
    row.niche_validation,
    row.source_of_product,
    row.product_name,
    row.noted_product,
    row.primary_keywords,
    row.hashtags,
  ]
    .map((v) => String(v || ""))
    .join(" ");
  if (/\[teflook\]/i.test(combined)) return "TefLook";
  if (/\[autres\s+niches/i.test(combined)) return "Autres Niches E-commerce";
  return TEFLOOK_DETECTION_RE.test(combined)
    ? "TefLook"
    : "Autres Niches E-commerce";
}

export interface HunterKeywordRow {
  id: string;
  timeframe: HunterTimeframe;
  country: string;
  city: string;
  keyword_official: string;
  keyword_city: string;
  keyword_after_research: string;
  search_volume: number;
  global_volume: number;
  keyword_difficulty: number;
  keyword_variations: string[];
  questions: string[];
  keyword_strategy: string;
  noted_product: string;
  filter_status: string;
  created_at: string;
}

export interface HunterAdRow {
  id: string;
  platform: HunterAdPlatform;
  timeframe: "24h" | "7j";
  keyword: string;
  region: string;
  objective: string;
  days_running: number;
  ad_format: string;
  likes: number;
  shares: number;
  impressions: string;
  six_sec_view_rate: string;
  ctr: string;
  cpc_cost: string;
  rank_percent: string;
  ad_text: string;
  brand_name: string;
  store_name: string;
  fb_page: string;
  product_niche: string;
  product_name: string;
  product_image_url: string;
  product_page_link: string;
  ad_link: string;
  duplication_count: number;
  created_at: string;
}

export interface HunterCompetitorRow {
  id: string;
  competitor_name: string;
  website_url: string;
  product_categories: string;
  product_name: string;
  pricing: string;
  customer_reviews: string;
  ratings: number;
  social_media_presence: string;
  shipping_policies: string;
  promotional_strategies: string;
  hashtags: string;
  primary_keywords: string;
  official_keywords: string;
  creative_approach: string;
  sales_countries: string;
  campaign_goal: string;
  product_picture_url: string;
  similar_product_a: string;
  similar_product_b: string;
  similar_product_c: string;
  similar_product_d: string;
  reviews_for_usp: string;
  niche_category?: HunterNicheCategory;
  created_at: string;
}

export interface HunterFinalSourcingRow {
  id: string;
  noted_product: string;
  source_of_product: string;
  old_product_name: string;
  old_product_picture_url: string;
  similar_product_a: string;
  similar_product_b: string;
  similar_product_c: string;
  similar_product_d: string;
  cost_a: number;
  cost_b: number;
  cost_c: number;
  cost_d: number;
  price_selling_a: number;
  price_selling_b: number;
  price_selling_c: number;
  price_selling_d: number;
  supplier_a: string;
  supplier_b: string;
  supplier_c: string;
  supplier_d: string;
  niche_category?: HunterNicheCategory;
  created_at: string;
}

export interface HunterFiltrageRow {
  id: string;
  product_name: string;
  product_image_url: string;
  alibaba_link: string;
  product_cost_estimation: number;
  four_angles_validation: string;
  niche_validation: string;
  elmahdi_validation: HunterElMahdiValidation;
  benefit_of_product: string;
  market_analysis: string;
  occasion: string;
  time_before_occasion: string;
  marketplace_rating: string;
  logistics_notes: string;
  buying_power: string;
  competition_saturation: string;
  competitors_links: string;
  product_audience_volume: string;
  final_result: string;
  test_case_notes: string;
  niche_category?: HunterNicheCategory;
  created_at: string;
}

export interface HunterPipelineDataset {
  keywords: HunterKeywordRow[];
  ads: HunterAdRow[];
  competitors: HunterCompetitorRow[];
  sourcing: HunterFinalSourcingRow[];
  filtrage: HunterFiltrageRow[];
}

export const HUNTER_TABS: Array<{
  id: HunterTabId;
  stageNumber: number;
  label: string;
  shortLabel: string;
  table: HunterTableKey;
}> = [
  {
    id: "trends",
    stageNumber: 1,
    label: "1. Google Trends (24h / 7j)",
    shortLabel: "Google Trends",
    table: "keywords",
  },
  {
    id: "cities",
    stageNumber: 2,
    label: "2. Cities Trends & Filtre",
    shortLabel: "Cities Trends",
    table: "keywords",
  },
  {
    id: "semrush",
    stageNumber: 3,
    label: "3. Semrush Keywords",
    shortLabel: "Semrush",
    table: "keywords",
  },
  {
    id: "tiktok",
    stageNumber: 4,
    label: "4. TikTok Top Ads & Products",
    shortLabel: "TikTok Ads",
    table: "ads",
  },
  {
    id: "facebook",
    stageNumber: 5,
    label: "5. Facebook Library & 4 Win Countries",
    shortLabel: "FB Library",
    table: "ads",
  },
  {
    id: "competitors",
    stageNumber: 6,
    label: "6. Competitors",
    shortLabel: "Competitors",
    table: "competitors",
  },
  {
    id: "sourcing",
    stageNumber: 7,
    label: "7. Finaly (Sourcing A/B/C/D)",
    shortLabel: "Sourcing A/B/C/D",
    table: "sourcing",
  },
  {
    id: "filtrage",
    stageNumber: 8,
    label: "8. Filtrage Système",
    shortLabel: "Filtrage Système",
    table: "filtrage",
  },
];

export const HUNTER_QUICK_COUNTRIES = [
  { code: "MA", label: "Maroc (MA)" },
  { code: "FR", label: "France (FR)" },
];

export const HUNTER_CUSTOM_COUNTRY_SUGGESTIONS = [
  { code: "SA", label: "Arabie Saoudite (SA)" },
  { code: "AE", label: "Émirats Arabes Unis (AE)" },
  { code: "US", label: "États-Unis (US)" },
  { code: "ES", label: "Espagne (ES)" },
  { code: "BE", label: "Belgique (BE)" },
  { code: "GB", label: "Royaume-Uni (GB)" },
  { code: "CA", label: "Canada (CA)" },
];

export function normalizeCountryCode(raw: string | undefined | null): string {
  const cleaned = String(raw || "MA")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 4);
  return cleaned || "MA";
}

export function getDefaultCitiesForCountry(country: string): string[] {
  const code = normalizeCountryCode(country);
  switch (code) {
    case "MA":
      return ["Casablanca", "Rabat", "Marrakech", "Tanger", "Fès"];
    case "FR":
      return ["Paris", "Lyon", "Marseille", "Bordeaux", "Toulouse"];
    case "SA":
      return ["Riyadh", "Jeddah", "Dammam", "Mecca"];
    case "AE":
      return ["Dubai", "Abu Dhabi", "Sharjah"];
    case "US":
      return ["New York", "Los Angeles", "Miami", "Austin"];
    case "ES":
      return ["Madrid", "Barcelona", "Valencia", "Sevilla"];
    case "BE":
      return ["Bruxelles", "Anvers", "Liège"];
    case "GB":
    case "UK":
      return ["London", "Manchester", "Birmingham"];
    default:
      return ["Capital / Metro 1", "Metro 2", "Metro 3"];
  }
}

export function buildFbAdLibraryUrl(keyword: string, country = "MA"): string {
  const q = keyword.trim() || "montessori";
  const c = normalizeCountryCode(country);
  return `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${encodeURIComponent(
    c === "ALL" ? "ALL" : c
  )}&q=${encodeURIComponent(q)}&search_type=keyword_unordered`;
}

export function buildTikTokCreativeCenterUrl(keyword: string, country = "MA"): string {
  const q = keyword.trim() || "kids educational toy";
  const c = normalizeCountryCode(country);
  return `https://ads.tiktok.com/business/creativecenter/inspiration/topads/pc/en?region=${encodeURIComponent(
    c
  )}&keyword=${encodeURIComponent(q)}`;
}

export function buildSemrushKeywordOverviewUrl(keyword: string, country = "MA"): string {
  const q = keyword.trim() || "jouet montessori";
  const c = normalizeCountryCode(country).toLowerCase();
  const db = c === "uk" ? "uk" : c || "ma";
  return `https://www.semrush.com/analytics/keywordoverview/?q=${encodeURIComponent(
    q
  )}&db=${encodeURIComponent(db)}`;
}

export function buildGoogleTrendsUrl(
  keyword: string,
  country = "MA",
  timeframe: HunterTimeframe = "7j"
): string {
  const q = keyword.trim() || "jouet enfant";
  const c = normalizeCountryCode(country);
  const dateParam =
    timeframe === "24h" ? "now 1-d" : timeframe === "7j" ? "now 7-d" : "today 1-m";
  return `https://trends.google.com/trends/explore?date=${encodeURIComponent(
    dateParam
  )}&geo=${encodeURIComponent(c)}&q=${encodeURIComponent(q)}`;
}

export function buildAlibabaSearchUrl(keyword: string): string {
  const q = keyword.trim() || "montessori wooden toy";
  return `https://www.alibaba.com/trade/search?SearchText=${encodeURIComponent(q)}`;
}

export function computeSourcingMargin(cost: number, selling: number): {
  profit: number;
  marginPct: number;
} {
  const c = Number(cost) || 0;
  const s = Number(selling) || 0;
  const profit = Number((s - c).toFixed(2));
  const marginPct = s > 0 ? Number((((s - c) / s) * 100).toFixed(1)) : 0;
  return { profit, marginPct };
}

export function splitListInput(raw: string): string[] {
  return raw
    .split(/[;\n,|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function getCsvColumnsForTab(tab: HunterTabId): CsvColumnDef<any>[] {
  switch (tab) {
    case "trends":
      return [
        { key: "timeframe", header: "Timeframe (24h/7j/1m)", accessor: (r: HunterKeywordRow) => r.timeframe },
        { key: "country", header: "Country", accessor: (r: HunterKeywordRow) => r.country },
        { key: "keyword_official", header: "Keyword 24h/7j", accessor: (r: HunterKeywordRow) => r.keyword_official },
        { key: "keyword_city", header: "Keyword 1m Research", accessor: (r: HunterKeywordRow) => r.keyword_city },
        { key: "keyword_after_research", header: "Keyword After Research", accessor: (r: HunterKeywordRow) => r.keyword_after_research },
        { key: "questions", header: "Questions", accessor: (r: HunterKeywordRow) => (r.questions || []).join("; ") },
      ];
    case "cities":
      return [
        { key: "country", header: "Country", accessor: (r: HunterKeywordRow) => r.country },
        { key: "keyword_official", header: "Keyword Officiel", accessor: (r: HunterKeywordRow) => r.keyword_official },
        { key: "city", header: "Cities", accessor: (r: HunterKeywordRow) => r.city },
        { key: "keyword_city", header: "Keyword Cities", accessor: (r: HunterKeywordRow) => r.keyword_city },
        { key: "keyword_variations", header: "Keyword Cities KEY", accessor: (r: HunterKeywordRow) => (r.keyword_variations || []).join("; ") },
        { key: "keyword_after_research", header: "Finaly Keyword Cities Key", accessor: (r: HunterKeywordRow) => r.keyword_after_research },
        { key: "noted_product", header: "Noted Product", accessor: (r: HunterKeywordRow) => r.noted_product },
        { key: "filter_status", header: "Filter Keyword", accessor: (r: HunterKeywordRow) => r.filter_status },
      ];
    case "semrush":
      return [
        { key: "keyword_official", header: "Keyword Overview", accessor: (r: HunterKeywordRow) => r.keyword_official },
        { key: "country", header: "Country", accessor: (r: HunterKeywordRow) => r.country },
        { key: "search_volume", header: "Volume", accessor: (r: HunterKeywordRow) => r.search_volume },
        { key: "global_volume", header: "Global Volume", accessor: (r: HunterKeywordRow) => r.global_volume },
        { key: "keyword_difficulty", header: "Keyword Difficulty", accessor: (r: HunterKeywordRow) => r.keyword_difficulty },
        { key: "keyword_variations", header: "Keyword Variations", accessor: (r: HunterKeywordRow) => (r.keyword_variations || []).join("; ") },
        { key: "questions", header: "Questions", accessor: (r: HunterKeywordRow) => (r.questions || []).join("; ") },
        { key: "keyword_strategy", header: "Keyword Strategy", accessor: (r: HunterKeywordRow) => r.keyword_strategy },
      ];
    case "tiktok":
      return [
        { key: "platform", header: "Platform", accessor: (r: HunterAdRow) => r.platform },
        { key: "timeframe", header: "Timeframe", accessor: (r: HunterAdRow) => r.timeframe },
        { key: "region", header: "Region", accessor: (r: HunterAdRow) => r.region },
        { key: "keyword", header: "Keyword", accessor: (r: HunterAdRow) => r.keyword },
        { key: "objective", header: "Objective", accessor: (r: HunterAdRow) => r.objective },
        { key: "days_running", header: "Days", accessor: (r: HunterAdRow) => r.days_running },
        { key: "ad_format", header: "Ad Format", accessor: (r: HunterAdRow) => r.ad_format },
        { key: "likes", header: "Likes", accessor: (r: HunterAdRow) => r.likes },
        { key: "shares", header: "Shares", accessor: (r: HunterAdRow) => r.shares },
        { key: "impressions", header: "Impressions", accessor: (r: HunterAdRow) => r.impressions },
        { key: "six_sec_view_rate", header: "6s View Rate", accessor: (r: HunterAdRow) => r.six_sec_view_rate },
        { key: "rank_percent", header: "Rank %", accessor: (r: HunterAdRow) => r.rank_percent },
        { key: "ctr", header: "CTR", accessor: (r: HunterAdRow) => r.ctr },
        { key: "cpc_cost", header: "Cost", accessor: (r: HunterAdRow) => r.cpc_cost },
        { key: "ad_text", header: "AD Text", accessor: (r: HunterAdRow) => r.ad_text },
        { key: "brand_name", header: "Brand/Store Name", accessor: (r: HunterAdRow) => r.brand_name },
        { key: "product_name", header: "Product Name", accessor: (r: HunterAdRow) => r.product_name },
        { key: "ad_link", header: "Link AD", accessor: (r: HunterAdRow) => r.ad_link },
      ];
    case "facebook":
      return [
        { key: "platform", header: "Platform", accessor: (r: HunterAdRow) => r.platform },
        { key: "keyword", header: "Keyword", accessor: (r: HunterAdRow) => r.keyword },
        { key: "region", header: "Region", accessor: (r: HunterAdRow) => r.region },
        { key: "store_name", header: "Store Name", accessor: (r: HunterAdRow) => r.store_name },
        { key: "fb_page", header: "FB Page", accessor: (r: HunterAdRow) => r.fb_page },
        { key: "product_page_link", header: "LP Link", accessor: (r: HunterAdRow) => r.product_page_link },
        { key: "product_name", header: "Product Name", accessor: (r: HunterAdRow) => r.product_name },
        { key: "product_image_url", header: "Product Image", accessor: (r: HunterAdRow) => r.product_image_url },
        { key: "ad_link", header: "Link AD", accessor: (r: HunterAdRow) => r.ad_link },
        { key: "duplication_count", header: "Duplication N°", accessor: (r: HunterAdRow) => r.duplication_count },
      ];
    case "competitors":
      return [
        { key: "competitor_name", header: "Competitor", accessor: (r: HunterCompetitorRow) => r.competitor_name },
        { key: "website_url", header: "Website URL", accessor: (r: HunterCompetitorRow) => r.website_url },
        { key: "product_categories", header: "Product Categories", accessor: (r: HunterCompetitorRow) => r.product_categories },
        { key: "product_name", header: "Product Name", accessor: (r: HunterCompetitorRow) => r.product_name },
        { key: "pricing", header: "Pricing", accessor: (r: HunterCompetitorRow) => r.pricing },
        { key: "customer_reviews", header: "Customer Reviews", accessor: (r: HunterCompetitorRow) => r.customer_reviews },
        { key: "ratings", header: "Ratings", accessor: (r: HunterCompetitorRow) => r.ratings },
        { key: "social_media_presence", header: "Social Media Presence", accessor: (r: HunterCompetitorRow) => r.social_media_presence },
        { key: "shipping_policies", header: "Shipping Policies", accessor: (r: HunterCompetitorRow) => r.shipping_policies },
        { key: "promotional_strategies", header: "Promotional Strategies", accessor: (r: HunterCompetitorRow) => r.promotional_strategies },
        { key: "hashtags", header: "Hashtag", accessor: (r: HunterCompetitorRow) => r.hashtags },
        { key: "primary_keywords", header: "Primary Keywords", accessor: (r: HunterCompetitorRow) => r.primary_keywords },
        { key: "official_keywords", header: "Official Keywords", accessor: (r: HunterCompetitorRow) => r.official_keywords },
        { key: "creative_approach", header: "Creative Approach", accessor: (r: HunterCompetitorRow) => r.creative_approach },
        { key: "sales_countries", header: "Sales Countries", accessor: (r: HunterCompetitorRow) => r.sales_countries },
        { key: "campaign_goal", header: "Campaign Goal", accessor: (r: HunterCompetitorRow) => r.campaign_goal },
        { key: "similar_product_a", header: "Similar Product A", accessor: (r: HunterCompetitorRow) => r.similar_product_a },
        { key: "similar_product_b", header: "Similar Product B", accessor: (r: HunterCompetitorRow) => r.similar_product_b },
        { key: "similar_product_c", header: "Similar Product C", accessor: (r: HunterCompetitorRow) => r.similar_product_c },
        { key: "similar_product_d", header: "Similar Product D", accessor: (r: HunterCompetitorRow) => r.similar_product_d },
        { key: "reviews_for_usp", header: "Reviews for USP", accessor: (r: HunterCompetitorRow) => r.reviews_for_usp },
      ];
    case "sourcing":
      return [
        { key: "noted_product", header: "Noted Product", accessor: (r: HunterFinalSourcingRow) => r.noted_product },
        { key: "source_of_product", header: "Source of Product", accessor: (r: HunterFinalSourcingRow) => r.source_of_product },
        { key: "old_product_name", header: "Old Product Name", accessor: (r: HunterFinalSourcingRow) => r.old_product_name },
        { key: "old_product_picture_url", header: "Old Product Picture", accessor: (r: HunterFinalSourcingRow) => r.old_product_picture_url },
        { key: "similar_product_a", header: "Similar Product A", accessor: (r: HunterFinalSourcingRow) => r.similar_product_a },
        { key: "cost_a", header: "Product Cost A", accessor: (r: HunterFinalSourcingRow) => r.cost_a },
        { key: "price_selling_a", header: "Price Selling A", accessor: (r: HunterFinalSourcingRow) => r.price_selling_a },
        { key: "supplier_a", header: "Supplier A", accessor: (r: HunterFinalSourcingRow) => r.supplier_a },
        { key: "similar_product_b", header: "Similar Product B", accessor: (r: HunterFinalSourcingRow) => r.similar_product_b },
        { key: "cost_b", header: "Product Cost B", accessor: (r: HunterFinalSourcingRow) => r.cost_b },
        { key: "price_selling_b", header: "Price Selling B", accessor: (r: HunterFinalSourcingRow) => r.price_selling_b },
        { key: "supplier_b", header: "Supplier B", accessor: (r: HunterFinalSourcingRow) => r.supplier_b },
        { key: "similar_product_c", header: "Similar Product C", accessor: (r: HunterFinalSourcingRow) => r.similar_product_c },
        { key: "cost_c", header: "Product Cost C", accessor: (r: HunterFinalSourcingRow) => r.cost_c },
        { key: "price_selling_c", header: "Price Selling C", accessor: (r: HunterFinalSourcingRow) => r.price_selling_c },
        { key: "supplier_c", header: "Supplier C", accessor: (r: HunterFinalSourcingRow) => r.supplier_c },
        { key: "similar_product_d", header: "Similar Product D", accessor: (r: HunterFinalSourcingRow) => r.similar_product_d },
        { key: "cost_d", header: "Product Cost D", accessor: (r: HunterFinalSourcingRow) => r.cost_d },
        { key: "price_selling_d", header: "Price Selling D", accessor: (r: HunterFinalSourcingRow) => r.price_selling_d },
        { key: "supplier_d", header: "Supplier D", accessor: (r: HunterFinalSourcingRow) => r.supplier_d },
      ];
    case "filtrage":
      return [
        { key: "product_name", header: "Product Name", accessor: (r: HunterFiltrageRow) => r.product_name },
        { key: "product_image_url", header: "Product Image", accessor: (r: HunterFiltrageRow) => r.product_image_url },
        { key: "alibaba_link", header: "Alibaba Link", accessor: (r: HunterFiltrageRow) => r.alibaba_link },
        { key: "product_cost_estimation", header: "Product Cost Estimation", accessor: (r: HunterFiltrageRow) => r.product_cost_estimation },
        { key: "four_angles_validation", header: "At least 4 Angles Validation", accessor: (r: HunterFiltrageRow) => r.four_angles_validation },
        { key: "niche_validation", header: "Niches Validation", accessor: (r: HunterFiltrageRow) => r.niche_validation },
        { key: "elmahdi_validation", header: "ElMahdi Validation", accessor: (r: HunterFiltrageRow) => r.elmahdi_validation },
        { key: "benefit_of_product", header: "Benefit of Product", accessor: (r: HunterFiltrageRow) => r.benefit_of_product },
        { key: "market_analysis", header: "Market Analysis", accessor: (r: HunterFiltrageRow) => r.market_analysis },
        { key: "occasion", header: "Occasion", accessor: (r: HunterFiltrageRow) => r.occasion },
        { key: "time_before_occasion", header: "Still Time Before Occasion", accessor: (r: HunterFiltrageRow) => r.time_before_occasion },
        { key: "marketplace_rating", header: "Amazon/Noon/Jumia Rate", accessor: (r: HunterFiltrageRow) => r.marketplace_rating },
        { key: "logistics_notes", header: "Logistics", accessor: (r: HunterFiltrageRow) => r.logistics_notes },
        { key: "buying_power", header: "Buying Power", accessor: (r: HunterFiltrageRow) => r.buying_power },
        { key: "competition_saturation", header: "Competition Saturation", accessor: (r: HunterFiltrageRow) => r.competition_saturation },
        { key: "competitors_links", header: "Competitors Links", accessor: (r: HunterFiltrageRow) => r.competitors_links },
        { key: "product_audience_volume", header: "Product Audience Volume", accessor: (r: HunterFiltrageRow) => r.product_audience_volume },
        { key: "final_result", header: "Result", accessor: (r: HunterFiltrageRow) => r.final_result },
        { key: "test_case_notes", header: "Test Case", accessor: (r: HunterFiltrageRow) => r.test_case_notes },
      ];
  }
}

function getHeaderField(raw: Record<string, any>, aliases: string[]): string {
  const entries = Object.entries(raw);
  for (const alias of aliases) {
    const lowerAlias = alias.toLowerCase().trim();
    const matched = entries.find(
      ([k]) => k.toLowerCase().trim() === lowerAlias
    );
    if (matched && matched[1] !== undefined && matched[1] !== null) {
      return String(matched[1]).trim();
    }
  }
  return "";
}

export function mapImportedRecordForTab(
  tab: HunterTabId,
  raw: Record<string, any>,
  defaultCountry = "MA"
): { table: HunterTableKey; row: Record<string, any> } {
  const pick = (...aliases: string[]) => getHeaderField(raw, aliases);
  const pickNum = (...aliases: string[]) => {
    const val = Number(pick(...aliases).replace(/[^0-9.-]/g, ""));
    return Number.isFinite(val) ? val : 0;
  };

  switch (tab) {
    case "trends": {
      const tfRaw = pick("timeframe", "Timeframe (24h/7j/1m)", "Timeframe");
      const timeframe: HunterTimeframe =
        tfRaw === "24h" || tfRaw === "1m" ? tfRaw : "7j";
      return {
        table: "keywords",
        row: {
          timeframe,
          country: normalizeCountryCode(pick("country", "Country") || defaultCountry),
          city: "",
          keyword_official: pick("keyword_official", "Keyword 24h/7j", "Keyword"),
          keyword_city: pick("keyword_city", "Keyword 1m Research"),
          keyword_after_research: pick(
            "keyword_after_research",
            "Keyword After Research"
          ),
          questions: splitListInput(pick("questions", "Questions")),
          filter_status: pick("filter_status") || "Pending",
        },
      };
    }
    case "cities": {
      const country = normalizeCountryCode(pick("country", "Country") || defaultCountry);
      return {
        table: "keywords",
        row: {
          timeframe: "7j",
          country,
          city: pick("city", "Cities", "City") || getDefaultCitiesForCountry(country)[0],
          keyword_official: pick("keyword_official", "Keyword Officiel", "Keyword"),
          keyword_city: pick("keyword_city", "Keyword Cities"),
          keyword_variations: splitListInput(
            pick("keyword_variations", "Keyword Cities KEY")
          ),
          keyword_after_research: pick(
            "keyword_after_research",
            "Finaly Keyword Cities Key"
          ),
          noted_product: pick("noted_product", "Noted Product"),
          filter_status: pick("filter_status", "Filter Keyword") || "Keep",
        },
      };
    }
    case "semrush":
      return {
        table: "keywords",
        row: {
          timeframe: "1m",
          country: normalizeCountryCode(pick("country", "Country") || defaultCountry),
          city: "",
          keyword_official: pick("keyword_official", "Keyword Overview", "Keyword"),
          search_volume: Math.max(0, Math.round(pickNum("search_volume", "Volume"))),
          global_volume: Math.max(0, Math.round(pickNum("global_volume", "Global Volume"))),
          keyword_difficulty: Math.min(
            100,
            Math.max(0, Math.round(pickNum("keyword_difficulty", "Keyword Difficulty")))
          ),
          keyword_variations: splitListInput(
            pick("keyword_variations", "Keyword Variations")
          ),
          questions: splitListInput(pick("questions", "Questions")),
          keyword_strategy: pick("keyword_strategy", "Keyword Strategy"),
          filter_status: "Semrush",
        },
      };
    case "tiktok": {
      const pRaw = pick("platform", "Platform");
      const platform: HunterAdPlatform =
        pRaw === "TikTok Product" || pRaw === "TikTok Keyword"
          ? pRaw
          : "TikTok Ads";
      return {
        table: "ads",
        row: {
          platform,
          timeframe: pick("timeframe", "Timeframe") === "24h" ? "24h" : "7j",
          region: normalizeCountryCode(pick("region", "Region") || defaultCountry),
          keyword: pick("keyword", "Keyword"),
          objective: pick("objective", "Objective"),
          days_running: Math.max(0, Math.round(pickNum("days_running", "Days"))),
          ad_format: pick("ad_format", "Ad Format") || "Video 9:16",
          likes: Math.max(0, Math.round(pickNum("likes", "Likes"))),
          shares: Math.max(0, Math.round(pickNum("shares", "Shares"))),
          impressions: pick("impressions", "Impressions"),
          six_sec_view_rate: pick("six_sec_view_rate", "6s View Rate"),
          rank_percent: pick("rank_percent", "Rank %"),
          ctr: pick("ctr", "CTR"),
          cpc_cost: pick("cpc_cost", "Cost"),
          ad_text: pick("ad_text", "AD Text"),
          brand_name: pick("brand_name", "Brand/Store Name"),
          store_name: pick("store_name", "Brand/Store Name"),
          product_name: pick("product_name", "Product Name"),
          ad_link: pick("ad_link", "Link AD"),
          duplication_count: 1,
        },
      };
    }
    case "facebook": {
      const pRaw = pick("platform", "Platform");
      const platform: HunterAdPlatform =
        pRaw === "4 Win Countries" ? "4 Win Countries" : "Facebook Library";
      return {
        table: "ads",
        row: {
          platform,
          timeframe: "7j",
          keyword: pick("keyword", "Keyword"),
          region: normalizeCountryCode(pick("region", "Region") || defaultCountry),
          store_name: pick("store_name", "Store Name"),
          fb_page: pick("fb_page", "FB Page"),
          product_page_link: pick("product_page_link", "LP Link"),
          product_name: pick("product_name", "Product Name"),
          product_image_url: pick("product_image_url", "Product Image"),
          ad_link: pick("ad_link", "Link AD"),
          duplication_count: Math.max(
            1,
            Math.round(pickNum("duplication_count", "Duplication N°") || 1)
          ),
        },
      };
    }
    case "competitors":
      return {
        table: "competitors",
        row: {
          competitor_name: pick("competitor_name", "Competitor"),
          website_url: pick("website_url", "Website URL"),
          product_categories: pick("product_categories", "Product Categories"),
          product_name: pick("product_name", "Product Name"),
          pricing: pick("pricing", "Pricing"),
          customer_reviews: pick("customer_reviews", "Customer Reviews"),
          ratings: Math.min(5, Math.max(0, pickNum("ratings", "Ratings"))),
          social_media_presence: pick(
            "social_media_presence",
            "Social Media Presence"
          ),
          shipping_policies: pick("shipping_policies", "Shipping Policies"),
          promotional_strategies: pick(
            "promotional_strategies",
            "Promotional Strategies"
          ),
          hashtags: pick("hashtags", "Hashtag"),
          primary_keywords: pick("primary_keywords", "Primary Keywords"),
          official_keywords: pick("official_keywords", "Official Keywords"),
          creative_approach: pick("creative_approach", "Creative Approach"),
          sales_countries: pick("sales_countries", "Sales Countries") || defaultCountry,
          campaign_goal: pick("campaign_goal", "Campaign Goal"),
          similar_product_a: pick("similar_product_a", "Similar Product A"),
          similar_product_b: pick("similar_product_b", "Similar Product B"),
          similar_product_c: pick("similar_product_c", "Similar Product C"),
          similar_product_d: pick("similar_product_d", "Similar Product D"),
          reviews_for_usp: pick("reviews_for_usp", "Reviews for USP"),
          niche_category: normalizeHunterNicheCategory(
            pick("niche_category", "Niche Category"),
            `${pick("product_categories", "Product Categories")} ${pick("product_name", "Product Name")}`
          ),
        },
      };
    case "sourcing":
      return {
        table: "sourcing",
        row: {
          noted_product: pick("noted_product", "Noted Product"),
          source_of_product: pick("source_of_product", "Source of Product"),
          old_product_name: pick("old_product_name", "Old Product Name"),
          old_product_picture_url: pick(
            "old_product_picture_url",
            "Old Product Picture"
          ),
          similar_product_a: pick("similar_product_a", "Similar Product A"),
          cost_a: pickNum("cost_a", "Product Cost A"),
          price_selling_a: pickNum("price_selling_a", "Price Selling A"),
          supplier_a: pick("supplier_a", "Supplier A"),
          similar_product_b: pick("similar_product_b", "Similar Product B"),
          cost_b: pickNum("cost_b", "Product Cost B"),
          price_selling_b: pickNum("price_selling_b", "Price Selling B"),
          supplier_b: pick("supplier_b", "Supplier B"),
          similar_product_c: pick("similar_product_c", "Similar Product C"),
          cost_c: pickNum("cost_c", "Product Cost C"),
          price_selling_c: pickNum("price_selling_c", "Price Selling C"),
          supplier_c: pick("supplier_c", "Supplier C"),
          similar_product_d: pick("similar_product_d", "Similar Product D"),
          cost_d: pickNum("cost_d", "Product Cost D"),
          price_selling_d: pickNum("price_selling_d", "Price Selling D"),
          supplier_d: pick("supplier_d", "Supplier D"),
          niche_category: normalizeHunterNicheCategory(
            pick("niche_category", "Niche Category"),
            `${pick("noted_product", "Noted Product")} ${pick("source_of_product", "Source of Product")}`
          ),
        },
      };
    case "filtrage": {
      const valRaw = pick("elmahdi_validation", "ElMahdi Validation");
      const elmahdi_validation: HunterElMahdiValidation =
        valRaw === "Approved" || valRaw === "Rejected" ? valRaw : "Pending";
      return {
        table: "filtrage",
        row: {
          product_name: pick("product_name", "Product Name"),
          product_image_url: pick("product_image_url", "Product Image"),
          alibaba_link: pick("alibaba_link", "Alibaba Link"),
          product_cost_estimation: pickNum(
            "product_cost_estimation",
            "Product Cost Estimation"
          ),
          four_angles_validation: pick(
            "four_angles_validation",
            "At least 4 Angles Validation"
          ),
          niche_validation: pick("niche_validation", "Niches Validation"),
          elmahdi_validation,
          benefit_of_product: pick("benefit_of_product", "Benefit of Product"),
          market_analysis: pick("market_analysis", "Market Analysis"),
          occasion: pick("occasion", "Occasion"),
          time_before_occasion: pick(
            "time_before_occasion",
            "Still Time Before Occasion"
          ),
          marketplace_rating: pick(
            "marketplace_rating",
            "Amazon/Noon/Jumia Rate"
          ),
          logistics_notes: pick("logistics_notes", "Logistics"),
          buying_power: pick("buying_power", "Buying Power"),
          competition_saturation: pick(
            "competition_saturation",
            "Competition Saturation"
          ),
          competitors_links: pick("competitors_links", "Competitors Links"),
          product_audience_volume: pick(
            "product_audience_volume",
            "Product Audience Volume"
          ),
          final_result: pick("final_result", "Result"),
          test_case_notes: pick("test_case_notes", "Test Case"),
          niche_category: normalizeHunterNicheCategory(
            pick("niche_category", "Niche Category"),
            `${pick("product_name", "Product Name")} ${pick("niche_validation", "Niches Validation")}`
          ),
        },
      };
    }
  }
}
