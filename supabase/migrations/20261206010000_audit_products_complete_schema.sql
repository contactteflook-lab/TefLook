-- ============================================================================
-- TefLook Complete End-to-End Products & Categories Audit Migration
-- Safe & Idempotent: Run once in Supabase Dashboard > SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Add any missing columns on public.products with safe defaults
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS handle TEXT,
  ADD COLUMN IF NOT EXISTS slug TEXT,
  ADD COLUMN IF NOT EXISTS title TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS title_ar TEXT,
  ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS description_ar TEXT,
  ADD COLUMN IF NOT EXISTS price NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS price_mad NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS old_price NUMERIC,
  ADD COLUMN IF NOT EXISTS old_price_mad NUMERIC,
  ADD COLUMN IF NOT EXISTS compare_at_price NUMERIC,
  ADD COLUMN IF NOT EXISTS compare_at_price_mad NUMERIC,
  ADD COLUMN IF NOT EXISTS cost_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stock_quantity INTEGER NOT NULL DEFAULT 25,
  ADD COLUMN IF NOT EXISTS in_stock BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'discipline-maitrise-de-soi',
  ADD COLUMN IF NOT EXISTS category_slug TEXT DEFAULT 'discipline-maitrise-de-soi',
  ADD COLUMN IF NOT EXISTS category_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS category_name_ar TEXT,
  ADD COLUMN IF NOT EXISTS category_id UUID,
  ADD COLUMN IF NOT EXISTS age_bracket TEXT DEFAULT '7 - 10 ans',
  ADD COLUMN IF NOT EXISTS age_ranges TEXT[] DEFAULT '{7 - 10 ans}'::text[],
  ADD COLUMN IF NOT EXISTS age_range TEXT DEFAULT '7 - 10 ans',
  ADD COLUMN IF NOT EXISTS skills TEXT[] DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS features TEXT[] DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS images TEXT[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS image TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS image_url TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS sku TEXT,
  ADD COLUMN IF NOT EXISTS reference TEXT,
  ADD COLUMN IF NOT EXISTS material TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS origin TEXT DEFAULT 'Maroc',
  ADD COLUMN IF NOT EXISTS variants JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS rating NUMERIC(2,1) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reviews_count INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Ensure id default & relax overly strict NOT NULL constraints on optional fields
DO $$
DECLARE
  v_id_type text;
BEGIN
  SELECT data_type INTO v_id_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'id';

  IF v_id_type = 'uuid' THEN
    EXECUTE 'ALTER TABLE public.products ALTER COLUMN id SET DEFAULT gen_random_uuid()';
  ELSE
    EXECUTE 'ALTER TABLE public.products ALTER COLUMN id SET DEFAULT gen_random_uuid()::text';
  END IF;
END $$;

ALTER TABLE public.products
  ALTER COLUMN name DROP NOT NULL,
  ALTER COLUMN handle DROP NOT NULL,
  ALTER COLUMN slug DROP NOT NULL,
  ALTER COLUMN description DROP NOT NULL,
  ALTER COLUMN category_slug DROP NOT NULL,
  ALTER COLUMN category_name DROP NOT NULL,
  ALTER COLUMN category_id DROP NOT NULL,
  ALTER COLUMN image DROP NOT NULL,
  ALTER COLUMN image_url DROP NOT NULL,
  ALTER COLUMN material DROP NOT NULL,
  ALTER COLUMN origin DROP NOT NULL,
  ALTER COLUMN sku DROP NOT NULL,
  ALTER COLUMN reference DROP NOT NULL,
  ALTER COLUMN price_mad DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_is_active ON public.products(is_active);
CREATE INDEX IF NOT EXISTS idx_products_category_slug ON public.products(category_slug);
CREATE INDEX IF NOT EXISTS idx_products_handle ON public.products(handle);
CREATE INDEX IF NOT EXISTS idx_products_created_at ON public.products(created_at DESC);

-- 2. Full Admin CRUD RLS policies on public.products & public.categories
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read products" ON public.products;
CREATE POLICY "Allow public read products"
  ON public.products FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow authenticated manage products" ON public.products;
DROP POLICY IF EXISTS "Admin full CRUD on products" ON public.products;
CREATE POLICY "Admin full CRUD on products"
  ON public.products FOR ALL TO authenticated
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

DROP POLICY IF EXISTS "Allow public read categories" ON public.categories;
CREATE POLICY "Allow public read categories"
  ON public.categories FOR SELECT USING (true);

DROP POLICY IF EXISTS "Admin full CRUD on categories" ON public.categories;
CREATE POLICY "Admin full CRUD on categories"
  ON public.categories FOR ALL TO authenticated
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

-- 3. Storage bucket & policies for product images
INSERT INTO storage.buckets (id, name, public)
VALUES ('products', 'products', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Public read product images" ON storage.objects;
CREATE POLICY "Public read product images"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'products');

DROP POLICY IF EXISTS "Admin manage product images" ON storage.objects;
CREATE POLICY "Admin manage product images"
  ON storage.objects FOR ALL TO authenticated
  USING (
    bucket_id = 'products'
    AND (
      EXISTS (SELECT 1 FROM public.admin_staff_roles r WHERE r.user_id = auth.uid() AND r.is_active = true)
      OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
      OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
    )
  )
  WITH CHECK (
    bucket_id = 'products'
    AND (
      EXISTS (SELECT 1 FROM public.admin_staff_roles r WHERE r.user_id = auth.uid() AND r.is_active = true)
      OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
      OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
    )
  );
