-- ============================================================================
-- TefLook Product Hunter & 8-Stage Scraping Pipeline Schema
-- Target: Isolated Supabase Project 2 (`teflook-research-lab` / supabaseResearch)
-- Safe & Idempotent: Paste and run once in Project 2's Supabase SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ── Stage 1 & 2: Keywords, Google Trends (24h/7j), Cities Trends & Semrush ───
CREATE TABLE IF NOT EXISTS public.hunter_keywords (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  timeframe TEXT NOT NULL DEFAULT '7j'
    CHECK (timeframe IN ('24h', '7j', '1m')),
  country TEXT NOT NULL DEFAULT 'MA',
  city TEXT NOT NULL DEFAULT '',
  keyword_official TEXT NOT NULL DEFAULT '',
  keyword_city TEXT NOT NULL DEFAULT '',
  keyword_after_research TEXT NOT NULL DEFAULT '',
  search_volume INTEGER NOT NULL DEFAULT 0,
  global_volume INTEGER NOT NULL DEFAULT 0,
  keyword_difficulty INTEGER NOT NULL DEFAULT 0,
  keyword_variations TEXT[] NOT NULL DEFAULT '{}'::text[],
  questions TEXT[] NOT NULL DEFAULT '{}'::text[],
  keyword_strategy TEXT NOT NULL DEFAULT '',
  noted_product TEXT NOT NULL DEFAULT '',
  filter_status TEXT NOT NULL DEFAULT 'Pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hunter_keywords_country_timeframe
  ON public.hunter_keywords (country, timeframe, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_hunter_keywords_status
  ON public.hunter_keywords (filter_status, created_at DESC);

ALTER TABLE public.hunter_keywords ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role and authenticated full access on hunter_keywords"
  ON public.hunter_keywords;
CREATE POLICY "Service role and authenticated full access on hunter_keywords"
  ON public.hunter_keywords
  FOR ALL
  TO service_role, authenticated
  USING (true)
  WITH CHECK (true);

-- ── Stage 3, 4 & 5: TikTok Top Ads, TikTok Product/Keyword, FB Ad Library & 4 Win Countries ──
CREATE TABLE IF NOT EXISTS public.hunter_ads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  platform TEXT NOT NULL DEFAULT 'TikTok Ads'
    CHECK (platform IN ('TikTok Ads', 'TikTok Product', 'TikTok Keyword', 'Facebook Library', '4 Win Countries')),
  timeframe TEXT NOT NULL DEFAULT '7j'
    CHECK (timeframe IN ('24h', '7j')),
  keyword TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT 'MA',
  objective TEXT NOT NULL DEFAULT '',
  days_running INTEGER NOT NULL DEFAULT 0,
  ad_format TEXT NOT NULL DEFAULT '',
  likes INTEGER NOT NULL DEFAULT 0,
  shares INTEGER NOT NULL DEFAULT 0,
  impressions TEXT NOT NULL DEFAULT '',
  six_sec_view_rate TEXT NOT NULL DEFAULT '',
  ctr TEXT NOT NULL DEFAULT '',
  cpc_cost TEXT NOT NULL DEFAULT '',
  rank_percent TEXT NOT NULL DEFAULT '',
  ad_text TEXT NOT NULL DEFAULT '',
  brand_name TEXT NOT NULL DEFAULT '',
  store_name TEXT NOT NULL DEFAULT '',
  fb_page TEXT NOT NULL DEFAULT '',
  product_niche TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL DEFAULT '',
  product_image_url TEXT NOT NULL DEFAULT '',
  product_page_link TEXT NOT NULL DEFAULT '',
  ad_link TEXT NOT NULL DEFAULT '',
  duplication_count INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hunter_ads_platform_region
  ON public.hunter_ads (platform, region, timeframe, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_hunter_ads_duplications
  ON public.hunter_ads (duplication_count DESC, likes DESC);

ALTER TABLE public.hunter_ads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role and authenticated full access on hunter_ads"
  ON public.hunter_ads;
CREATE POLICY "Service role and authenticated full access on hunter_ads"
  ON public.hunter_ads
  FOR ALL
  TO service_role, authenticated
  USING (true)
  WITH CHECK (true);

-- ── Stage 6: Competitor Analysis ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.hunter_competitors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  competitor_name TEXT NOT NULL DEFAULT '',
  website_url TEXT NOT NULL DEFAULT '',
  product_categories TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL DEFAULT '',
  pricing TEXT NOT NULL DEFAULT '',
  customer_reviews TEXT NOT NULL DEFAULT '',
  ratings NUMERIC(4, 2) NOT NULL DEFAULT 0,
  social_media_presence TEXT NOT NULL DEFAULT '',
  shipping_policies TEXT NOT NULL DEFAULT '',
  promotional_strategies TEXT NOT NULL DEFAULT '',
  hashtags TEXT NOT NULL DEFAULT '',
  primary_keywords TEXT NOT NULL DEFAULT '',
  official_keywords TEXT NOT NULL DEFAULT '',
  creative_approach TEXT NOT NULL DEFAULT '',
  sales_countries TEXT NOT NULL DEFAULT '',
  campaign_goal TEXT NOT NULL DEFAULT '',
  product_picture_url TEXT NOT NULL DEFAULT '',
  similar_product_a TEXT NOT NULL DEFAULT '',
  similar_product_b TEXT NOT NULL DEFAULT '',
  similar_product_c TEXT NOT NULL DEFAULT '',
  similar_product_d TEXT NOT NULL DEFAULT '',
  reviews_for_usp TEXT NOT NULL DEFAULT '',
  niche_category TEXT NOT NULL DEFAULT 'Autres Niches E-commerce'
    CHECK (niche_category IN ('TefLook', 'Autres Niches E-commerce')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hunter_competitors_created
  ON public.hunter_competitors (created_at DESC);

ALTER TABLE public.hunter_competitors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role and authenticated full access on hunter_competitors"
  ON public.hunter_competitors;
CREATE POLICY "Service role and authenticated full access on hunter_competitors"
  ON public.hunter_competitors
  FOR ALL
  TO service_role, authenticated
  USING (true)
  WITH CHECK (true);

-- ── Stage 7: Finaly Multi-Supplier Sourcing (A/B/C/D) ────────────────────────
CREATE TABLE IF NOT EXISTS public.hunter_final_sourcing (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  noted_product TEXT NOT NULL DEFAULT '',
  source_of_product TEXT NOT NULL DEFAULT '',
  old_product_name TEXT NOT NULL DEFAULT '',
  old_product_picture_url TEXT NOT NULL DEFAULT '',
  similar_product_a TEXT NOT NULL DEFAULT '',
  similar_product_b TEXT NOT NULL DEFAULT '',
  similar_product_c TEXT NOT NULL DEFAULT '',
  similar_product_d TEXT NOT NULL DEFAULT '',
  cost_a NUMERIC(10, 2) NOT NULL DEFAULT 0,
  cost_b NUMERIC(10, 2) NOT NULL DEFAULT 0,
  cost_c NUMERIC(10, 2) NOT NULL DEFAULT 0,
  cost_d NUMERIC(10, 2) NOT NULL DEFAULT 0,
  price_selling_a NUMERIC(10, 2) NOT NULL DEFAULT 0,
  price_selling_b NUMERIC(10, 2) NOT NULL DEFAULT 0,
  price_selling_c NUMERIC(10, 2) NOT NULL DEFAULT 0,
  price_selling_d NUMERIC(10, 2) NOT NULL DEFAULT 0,
  supplier_a TEXT NOT NULL DEFAULT '',
  supplier_b TEXT NOT NULL DEFAULT '',
  supplier_c TEXT NOT NULL DEFAULT '',
  supplier_d TEXT NOT NULL DEFAULT '',
  niche_category TEXT NOT NULL DEFAULT 'Autres Niches E-commerce'
    CHECK (niche_category IN ('TefLook', 'Autres Niches E-commerce')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hunter_final_sourcing_created
  ON public.hunter_final_sourcing (created_at DESC);

ALTER TABLE public.hunter_final_sourcing ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role and authenticated full access on hunter_final_sourcing"
  ON public.hunter_final_sourcing;
CREATE POLICY "Service role and authenticated full access on hunter_final_sourcing"
  ON public.hunter_final_sourcing
  FOR ALL
  TO service_role, authenticated
  USING (true)
  WITH CHECK (true);

-- ── Stage 8: Filtrage Système & ElMahdi Validation ───────────────────────────
CREATE TABLE IF NOT EXISTS public.hunter_filtrage_system (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_name TEXT NOT NULL DEFAULT '',
  product_image_url TEXT NOT NULL DEFAULT '',
  alibaba_link TEXT NOT NULL DEFAULT '',
  product_cost_estimation NUMERIC(10, 2) NOT NULL DEFAULT 0,
  four_angles_validation TEXT NOT NULL DEFAULT '',
  niche_validation TEXT NOT NULL DEFAULT '',
  elmahdi_validation TEXT NOT NULL DEFAULT 'Pending'
    CHECK (elmahdi_validation IN ('Pending', 'Approved', 'Rejected')),
  benefit_of_product TEXT NOT NULL DEFAULT '',
  market_analysis TEXT NOT NULL DEFAULT '',
  occasion TEXT NOT NULL DEFAULT '',
  time_before_occasion TEXT NOT NULL DEFAULT '',
  marketplace_rating TEXT NOT NULL DEFAULT '',
  logistics_notes TEXT NOT NULL DEFAULT '',
  buying_power TEXT NOT NULL DEFAULT '',
  competition_saturation TEXT NOT NULL DEFAULT '',
  competitors_links TEXT NOT NULL DEFAULT '',
  product_audience_volume TEXT NOT NULL DEFAULT '',
  final_result TEXT NOT NULL DEFAULT '',
  test_case_notes TEXT NOT NULL DEFAULT '',
  niche_category TEXT NOT NULL DEFAULT 'Autres Niches E-commerce'
    CHECK (niche_category IN ('TefLook', 'Autres Niches E-commerce')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hunter_filtrage_validation
  ON public.hunter_filtrage_system (elmahdi_validation, created_at DESC);

ALTER TABLE public.hunter_filtrage_system ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role and authenticated full access on hunter_filtrage_system"
  ON public.hunter_filtrage_system;
CREATE POLICY "Service role and authenticated full access on hunter_filtrage_system"
  ON public.hunter_filtrage_system
  FOR ALL
  TO service_role, authenticated
  USING (true)
  WITH CHECK (true);

-- Idempotent additive migrations for existing Project 2 deployments
ALTER TABLE IF EXISTS public.hunter_competitors
  ADD COLUMN IF NOT EXISTS niche_category TEXT NOT NULL DEFAULT 'Autres Niches E-commerce';

ALTER TABLE IF EXISTS public.hunter_final_sourcing
  ADD COLUMN IF NOT EXISTS niche_category TEXT NOT NULL DEFAULT 'Autres Niches E-commerce';

ALTER TABLE IF EXISTS public.hunter_filtrage_system
  ADD COLUMN IF NOT EXISTS niche_category TEXT NOT NULL DEFAULT 'Autres Niches E-commerce';
