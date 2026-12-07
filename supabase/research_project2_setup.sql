-- ============================================================================
-- TefLook Research Lab — Isolated Supabase Project 2 (`teflook-research-lab`)
-- Paste & Run this complete setup script in Project 2's Supabase SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ── 1. Trigger Helper for automatic `updated_at` timestamps ──────────────────
CREATE OR REPLACE FUNCTION public.set_research_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ── 2. Product Research & Market Intelligence Entries Table ──────────────────
CREATE TABLE IF NOT EXISTS public.product_research_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_name TEXT NOT NULL,
  pillar_category TEXT NOT NULL DEFAULT '',
  target_market TEXT NOT NULL DEFAULT 'MA'
    CHECK (target_market IN ('MA', 'FR', 'MA & FR')),
  age_group TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Idée'
    CHECK (status IN ('Idée', 'En analyse', 'Validé', 'Rejeté')),
  opportunity_score INTEGER NOT NULL DEFAULT 5
    CHECK (opportunity_score >= 1 AND opportunity_score <= 10),
  thumbnail_url TEXT NOT NULL DEFAULT '',
  image_urls TEXT[] NOT NULL DEFAULT '{}'::text[],
  rich_notes_html TEXT NOT NULL DEFAULT '',
  supplier_links JSONB NOT NULL DEFAULT '[]'::jsonb,
  estimated_cogs_mad NUMERIC(10, 2) NOT NULL DEFAULT 0,
  target_selling_price_mad NUMERIC(10, 2) NOT NULL DEFAULT 0,
  competitor_links JSONB NOT NULL DEFAULT '[]'::jsonb,
  ad_library_links JSONB NOT NULL DEFAULT '[]'::jsonb,
  winning_hooks TEXT NOT NULL DEFAULT '',
  customer_pain_points TEXT NOT NULL DEFAULT '',
  google_trends_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_research_entries_status_score
  ON public.product_research_entries (status, opportunity_score DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_product_research_entries_market
  ON public.product_research_entries (target_market, pillar_category);

DROP TRIGGER IF EXISTS trg_product_research_entries_updated_at
  ON public.product_research_entries;
CREATE TRIGGER trg_product_research_entries_updated_at
  BEFORE UPDATE ON public.product_research_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_research_updated_at();

ALTER TABLE public.product_research_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role and authenticated full access on product_research_entries"
  ON public.product_research_entries;
CREATE POLICY "Service role and authenticated full access on product_research_entries"
  ON public.product_research_entries
  FOR ALL
  TO service_role, authenticated
  USING (true)
  WITH CHECK (true);

-- ── 3. Research Scanner & Trends Automation Settings Table ───────────────────
CREATE TABLE IF NOT EXISTS public.research_scanner_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  auto_scrape_enabled BOOLEAN NOT NULL DEFAULT false,
  watchlist_keywords TEXT[] NOT NULL DEFAULT '{}'::text[],
  default_geo TEXT NOT NULL DEFAULT 'MA',
  default_timeframe TEXT NOT NULL DEFAULT 'today 3-m',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_research_scanner_settings_updated_at
  ON public.research_scanner_settings;
CREATE TRIGGER trg_research_scanner_settings_updated_at
  BEFORE UPDATE ON public.research_scanner_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_research_updated_at();

INSERT INTO public.research_scanner_settings (
  id,
  auto_scrape_enabled,
  watchlist_keywords,
  default_geo,
  default_timeframe
)
VALUES (
  'default',
  false,
  ARRAY['jouet montessori maroc', 'jeu educatif enfant', 'routine enfant'],
  'MA',
  'today 3-m'
)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.research_scanner_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role and authenticated full access on research_scanner_settings"
  ON public.research_scanner_settings;
CREATE POLICY "Service role and authenticated full access on research_scanner_settings"
  ON public.research_scanner_settings
  FOR ALL
  TO service_role, authenticated
  USING (true)
  WITH CHECK (true);

-- ── 4. Public Supabase Storage Bucket ("research-assets") & Policies ─────────
INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'research-assets',
  'research-assets',
  true,
  5242880, -- 5 MB max per object (client compresses WebP < 200 KB)
  ARRAY[
    'image/webp',
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/gif',
    'image/svg+xml',
    'image/avif'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Public read access for embedded research document images & thumbnails
DROP POLICY IF EXISTS "Public read access for research-assets" ON storage.objects;
CREATE POLICY "Public read access for research-assets"
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'research-assets');

-- Allow WebP & raster image uploads (service_role & authenticated)
DROP POLICY IF EXISTS "Research Lab upload access for research-assets" ON storage.objects;
CREATE POLICY "Research Lab upload access for research-assets"
  ON storage.objects
  FOR INSERT
  TO service_role, authenticated
  WITH CHECK (bucket_id = 'research-assets');

-- Allow updates on research-assets
DROP POLICY IF EXISTS "Research Lab update access for research-assets" ON storage.objects;
CREATE POLICY "Research Lab update access for research-assets"
  ON storage.objects
  FOR UPDATE
  TO service_role, authenticated
  USING (bucket_id = 'research-assets')
  WITH CHECK (bucket_id = 'research-assets');

-- Allow automatic deletion of files when images or research entries are removed
DROP POLICY IF EXISTS "Research Lab delete access for research-assets" ON storage.objects;
CREATE POLICY "Research Lab delete access for research-assets"
  ON storage.objects
  FOR DELETE
  TO service_role, authenticated
  USING (bucket_id = 'research-assets');

-- Optional DB-level cleanup trigger when a row or image URLs are deleted/removed
CREATE OR REPLACE FUNCTION public.cleanup_research_assets_on_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  removed_url TEXT;
  object_name TEXT;
  marker CONSTANT TEXT := '/storage/v1/object/public/research-assets/';
  old_urls TEXT[];
  new_urls TEXT[];
BEGIN
  IF TG_OP = 'DELETE' THEN
    old_urls := ARRAY(
      SELECT DISTINCT u
      FROM unnest(
        coalesce(OLD.image_urls, '{}'::text[]) ||
        CASE WHEN coalesce(OLD.thumbnail_url, '') <> '' THEN ARRAY[OLD.thumbnail_url] ELSE '{}'::text[] END
      ) AS u
      WHERE coalesce(u, '') <> ''
    );
    FOREACH removed_url IN ARRAY old_urls LOOP
      IF position(marker IN removed_url) > 0 THEN
        object_name := split_part(split_part(removed_url, marker, 2), '?', 1);
        DELETE FROM storage.objects
        WHERE bucket_id = 'research-assets'
          AND name = object_name;
      END IF;
    END LOOP;
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    old_urls := ARRAY(
      SELECT DISTINCT u
      FROM unnest(
        coalesce(OLD.image_urls, '{}'::text[]) ||
        CASE WHEN coalesce(OLD.thumbnail_url, '') <> '' THEN ARRAY[OLD.thumbnail_url] ELSE '{}'::text[] END
      ) AS u
      WHERE coalesce(u, '') <> ''
    );
    new_urls := ARRAY(
      SELECT DISTINCT u
      FROM unnest(
        coalesce(NEW.image_urls, '{}'::text[]) ||
        CASE WHEN coalesce(NEW.thumbnail_url, '') <> '' THEN ARRAY[NEW.thumbnail_url] ELSE '{}'::text[] END
      ) AS u
      WHERE coalesce(u, '') <> ''
    );
    FOREACH removed_url IN ARRAY old_urls LOOP
      IF NOT (removed_url = ANY(new_urls)) AND position(marker IN removed_url) > 0 THEN
        object_name := split_part(split_part(removed_url, marker, 2), '?', 1);
        DELETE FROM storage.objects
        WHERE bucket_id = 'research-assets'
          AND name = object_name;
      END IF;
    END LOOP;
    RETURN NEW;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_cleanup_research_assets_delete
  ON public.product_research_entries;
CREATE TRIGGER trg_cleanup_research_assets_delete
  AFTER DELETE ON public.product_research_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.cleanup_research_assets_on_change();

DROP TRIGGER IF EXISTS trg_cleanup_research_assets_update
  ON public.product_research_entries;
CREATE TRIGGER trg_cleanup_research_assets_update
  AFTER UPDATE OF image_urls, thumbnail_url ON public.product_research_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.cleanup_research_assets_on_change();
