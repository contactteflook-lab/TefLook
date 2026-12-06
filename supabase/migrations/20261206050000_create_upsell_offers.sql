-- ============================================================================
-- TefLook Upsell & Cross-Sell Offers Migration
-- Safe & Idempotent: Run once in Supabase Dashboard > SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS public.upsell_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  title_ar TEXT DEFAULT '',
  subtitle TEXT NOT NULL DEFAULT '',
  subtitle_ar TEXT DEFAULT '',
  offer_type TEXT NOT NULL DEFAULT 'cart_cross_sell'
    CHECK (offer_type IN ('product_bundle', 'cart_cross_sell', 'post_purchase_cod')),
  trigger_mode TEXT NOT NULL DEFAULT 'all_products'
    CHECK (trigger_mode IN ('all_products', 'specific_products', 'min_cart_amount')),
  trigger_product_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
  min_cart_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  offered_product_id TEXT NOT NULL,
  discount_type TEXT NOT NULL DEFAULT 'none'
    CHECK (discount_type IN ('none', 'percentage', 'fixed_mad')),
  discount_value NUMERIC(10, 2) NOT NULL DEFAULT 0,
  badge_text TEXT NOT NULL DEFAULT '',
  priority INTEGER NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT true,
  conversions_count INTEGER NOT NULL DEFAULT 0,
  revenue_generated_mad NUMERIC(12, 2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ensure columns exist if table was partially created earlier
ALTER TABLE public.upsell_offers
  ADD COLUMN IF NOT EXISTS title_ar TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS subtitle_ar TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS trigger_product_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS min_cart_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_type TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS discount_value NUMERIC(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS badge_text TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS priority INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS conversions_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS revenue_generated_mad NUMERIC(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_upsell_offers_active_type
  ON public.upsell_offers (is_active, offer_type, priority ASC, created_at DESC);

ALTER TABLE public.upsell_offers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read active upsell_offers" ON public.upsell_offers;
CREATE POLICY "Allow public read active upsell_offers"
  ON public.upsell_offers FOR SELECT
  USING (is_active = true);

DROP POLICY IF EXISTS "Admin full CRUD on upsell_offers" ON public.upsell_offers;
CREATE POLICY "Admin full CRUD on upsell_offers"
  ON public.upsell_offers FOR ALL TO authenticated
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
