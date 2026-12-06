-- ============================================================================
-- TefLook Reviews Visibility Toggle ("Visible" vs "Masqué") Migration
-- Safe & Idempotent: Run once in Supabase Dashboard > SQL Editor
-- ============================================================================

-- 1. Ensure is_active column exists on public.product_reviews and public.reviews
ALTER TABLE IF EXISTS public.product_reviews
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE IF EXISTS public.reviews
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

-- Backfill any existing NULL rows to true
UPDATE public.product_reviews SET is_active = true WHERE is_active IS NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'reviews'
  ) THEN
    EXECUTE 'UPDATE public.reviews SET is_active = true WHERE is_active IS NULL';
  END IF;
END $$;

-- Helpful index for filtering active storefront reviews quickly
CREATE INDEX IF NOT EXISTS idx_product_reviews_is_active
  ON public.product_reviews(is_active, created_at DESC);

-- 2. Ensure Admin CRUD & Public Read policies are active on product_reviews & reviews
ALTER TABLE IF EXISTS public.product_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read access on product_reviews" ON public.product_reviews;
CREATE POLICY "Allow public read access on product_reviews"
  ON public.product_reviews FOR SELECT
  USING (is_active = true);

DROP POLICY IF EXISTS "Admin full CRUD on product_reviews" ON public.product_reviews;
CREATE POLICY "Admin full CRUD on product_reviews"
  ON public.product_reviews FOR ALL TO authenticated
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

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'reviews'
  ) THEN
    EXECUTE 'ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS "Allow public read reviews" ON public.reviews';
    EXECUTE 'CREATE POLICY "Allow public read reviews" ON public.reviews FOR SELECT USING (is_active = true)';
    EXECUTE 'DROP POLICY IF EXISTS "Admin full CRUD on reviews" ON public.reviews';
    EXECUTE 'CREATE POLICY "Admin full CRUD on reviews" ON public.reviews FOR ALL TO authenticated USING (EXISTS (SELECT 1 FROM public.admin_staff_roles r WHERE r.user_id = auth.uid() AND r.is_active = true) OR (auth.jwt() -> ''app_metadata'' ->> ''role'') = ''admin'' OR lower(coalesce(auth.jwt() ->> ''email'', '''')) IN (''akmahdi085@gmail.com'', ''contact.teflook@gmail.com'')) WITH CHECK (EXISTS (SELECT 1 FROM public.admin_staff_roles r WHERE r.user_id = auth.uid() AND r.is_active = true) OR (auth.jwt() -> ''app_metadata'' ->> ''role'') = ''admin'' OR lower(coalesce(auth.jwt() ->> ''email'', '''')) IN (''akmahdi085@gmail.com'', ''contact.teflook@gmail.com''))';
  END IF;
END $$;
