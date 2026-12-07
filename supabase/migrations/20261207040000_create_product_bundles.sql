-- ============================================================================
-- TefLook Product Bundles (Packs & Coffrets Éducatifs) Schema & RLS Policies
-- Safe & Idempotent: Run once in Supabase Dashboard > SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS public.product_bundles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title_fr TEXT NOT NULL,
  title_ar TEXT NOT NULL DEFAULT '',
  slug TEXT NOT NULL UNIQUE,
  description_fr TEXT NOT NULL DEFAULT '',
  description_ar TEXT NOT NULL DEFAULT '',
  badge_text TEXT NOT NULL DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  pricing_mode TEXT NOT NULL DEFAULT 'fixed_price'
    CHECK (pricing_mode IN ('fixed_price', 'percentage_discount', 'fixed_discount')),
  discount_value NUMERIC(10, 2) NOT NULL DEFAULT 0,
  bundle_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  compare_at_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  cover_image TEXT NOT NULL DEFAULT '',
  category_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  is_active BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_bundles_active_order
  ON public.product_bundles (is_active, display_order ASC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_product_bundles_slug
  ON public.product_bundles (slug);

ALTER TABLE public.product_bundles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active product_bundles" ON public.product_bundles;
CREATE POLICY "Public read active product_bundles"
  ON public.product_bundles
  FOR SELECT
  USING (is_active = true);

DROP POLICY IF EXISTS "Admin full CRUD on product_bundles" ON public.product_bundles;
CREATE POLICY "Admin full CRUD on product_bundles"
  ON public.product_bundles
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.admin_staff_roles r
      WHERE r.user_id = auth.uid() AND r.is_active = true
    )
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.admin_staff_roles r
      WHERE r.user_id = auth.uid() AND r.is_active = true
    )
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
  );
