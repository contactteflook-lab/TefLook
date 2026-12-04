-- ============================================================================
-- TefLook Unified Schema & Admin CRUD RLS Setup
-- Safe & Idempotent: Run once in Supabase Dashboard > SQL Editor
-- Ordering: Extensions -> admin_staff_roles -> Base Tables -> RLS Policies -> Seeds
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. ADMIN STAFF ROLES (Created FIRST because other RLS policies reference it)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.admin_staff_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'viewer',
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_staff_roles
  DROP CONSTRAINT IF EXISTS admin_staff_roles_role_check;

ALTER TABLE public.admin_staff_roles
  ADD CONSTRAINT admin_staff_roles_role_check
  CHECK (role IN ('admin', 'manager', 'viewer'));

CREATE INDEX IF NOT EXISTS idx_admin_staff_roles_user_id ON public.admin_staff_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_admin_staff_roles_email ON public.admin_staff_roles(email);

-- ============================================================================
-- 2. SITE SETTINGS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.site_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  whatsapp_phone TEXT NOT NULL DEFAULT '+212 600-000000',
  whatsapp_enabled BOOLEAN NOT NULL DEFAULT true,
  whatsapp_position TEXT NOT NULL DEFAULT 'right',
  instagram_url TEXT NOT NULL DEFAULT 'https://www.instagram.com/teflook',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 3. CATEGORIES
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  name_ar TEXT,
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT DEFAULT '',
  item_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.categories ALTER COLUMN image_url DROP NOT NULL;

-- ============================================================================
-- 4. PRODUCTS (with inventory, variants & visibility)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.products (
  id TEXT PRIMARY KEY,
  handle TEXT,
  title TEXT NOT NULL,
  name TEXT,
  title_ar TEXT,
  price NUMERIC NOT NULL DEFAULT 0,
  price_mad NUMERIC NOT NULL DEFAULT 0,
  old_price NUMERIC,
  old_price_mad NUMERIC,
  compare_at_price_mad NUMERIC,
  category TEXT NOT NULL,
  category_slug TEXT,
  category_name TEXT,
  category_name_ar TEXT,
  image TEXT NOT NULL DEFAULT '',
  images TEXT[] NOT NULL DEFAULT '{}'::text[],
  description TEXT NOT NULL DEFAULT '',
  description_ar TEXT,
  material TEXT DEFAULT '',
  origin TEXT DEFAULT 'Maroc',
  in_stock BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true,
  stock_quantity INTEGER NOT NULL DEFAULT 25,
  variants JSONB NOT NULL DEFAULT '[]'::jsonb,
  age_bracket TEXT DEFAULT '7 - 10 ans',
  age_ranges TEXT[] DEFAULT '{7 - 10 ans}'::text[],
  age_range TEXT DEFAULT '7 - 10 ans',
  skills TEXT[] DEFAULT '{}'::text[],
  features TEXT[] DEFAULT '{}'::text[],
  sku TEXT,
  reference TEXT,
  rating NUMERIC(2,1) DEFAULT 5.0,
  reviews_count INT DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS stock_quantity INTEGER NOT NULL DEFAULT 25,
  ADD COLUMN IF NOT EXISTS variants JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS compare_at_price_mad NUMERIC;

CREATE INDEX IF NOT EXISTS idx_products_category_slug ON public.products(category_slug);
CREATE INDEX IF NOT EXISTS idx_products_handle ON public.products(handle);
CREATE INDEX IF NOT EXISTS idx_products_is_active ON public.products(is_active);
CREATE INDEX IF NOT EXISTS idx_products_created_at ON public.products(created_at DESC);

-- ============================================================================
-- 5. ORDERS (Cash on Delivery + Coupon tracking)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.orders (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  customer_name TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  customer_city TEXT NOT NULL DEFAULT '',
  customer_address TEXT NOT NULL DEFAULT '',
  notes TEXT,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_mad NUMERIC NOT NULL DEFAULT 0,
  coupon_code TEXT,
  discount_mad NUMERIC NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled')),
  payment_method TEXT NOT NULL DEFAULT 'COD',
  custom_fields JSONB DEFAULT '{}'::jsonb,
  custom_fields_summary JSONB DEFAULT '[]'::jsonb
);

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS coupon_code TEXT,
  ADD COLUMN IF NOT EXISTS discount_mad NUMERIC NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(status);

-- ============================================================================
-- 6. ADMIN PUSH SUBSCRIPTIONS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.admin_push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  notify_orders BOOLEAN NOT NULL DEFAULT true,
  notify_messages BOOLEAN NOT NULL DEFAULT true,
  notify_reviews BOOLEAN NOT NULL DEFAULT true,
  notify_stock BOOLEAN NOT NULL DEFAULT true,
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_push_subscriptions_user_id ON public.admin_push_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_admin_push_subscriptions_enabled ON public.admin_push_subscriptions(is_enabled);

-- ============================================================================
-- 7. ENABLE ROW LEVEL SECURITY & APPLY POLICIES
-- ============================================================================
ALTER TABLE public.admin_staff_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_push_subscriptions ENABLE ROW LEVEL SECURITY;

-- admin_staff_roles policies
DROP POLICY IF EXISTS "Staff read own role" ON public.admin_staff_roles;
CREATE POLICY "Staff read own role"
  ON public.admin_staff_roles FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- site_settings policies
DROP POLICY IF EXISTS "Allow public read site_settings" ON public.site_settings;
CREATE POLICY "Allow public read site_settings"
  ON public.site_settings FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow authenticated manage site_settings" ON public.site_settings;
DROP POLICY IF EXISTS "Admin full CRUD on site_settings" ON public.site_settings;
CREATE POLICY "Admin full CRUD on site_settings"
  ON public.site_settings FOR ALL TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.admin_staff_roles r WHERE r.user_id = auth.uid() AND r.is_active = true)
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.admin_staff_roles r WHERE r.user_id = auth.uid() AND r.is_active = true)
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
  );

-- categories policies
DROP POLICY IF EXISTS "Allow public read categories" ON public.categories;
CREATE POLICY "Allow public read categories"
  ON public.categories FOR SELECT USING (true);

DROP POLICY IF EXISTS "Admin full CRUD on categories" ON public.categories;
CREATE POLICY "Admin full CRUD on categories"
  ON public.categories FOR ALL TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.admin_staff_roles r WHERE r.user_id = auth.uid() AND r.is_active = true)
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.admin_staff_roles r WHERE r.user_id = auth.uid() AND r.is_active = true)
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
  );

-- products policies
DROP POLICY IF EXISTS "Allow public read products" ON public.products;
CREATE POLICY "Allow public read products"
  ON public.products FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow authenticated manage products" ON public.products;
DROP POLICY IF EXISTS "Admin full CRUD on products" ON public.products;
CREATE POLICY "Admin full CRUD on products"
  ON public.products FOR ALL TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.admin_staff_roles r WHERE r.user_id = auth.uid() AND r.is_active = true)
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.admin_staff_roles r WHERE r.user_id = auth.uid() AND r.is_active = true)
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
  );

-- orders policies
DROP POLICY IF EXISTS "Allow public insert orders" ON public.orders;
CREATE POLICY "Allow public insert orders"
  ON public.orders FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "Allow authenticated manage orders" ON public.orders;
DROP POLICY IF EXISTS "Admin full CRUD on orders" ON public.orders;
CREATE POLICY "Admin full CRUD on orders"
  ON public.orders FOR ALL TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.admin_staff_roles r WHERE r.user_id = auth.uid() AND r.is_active = true)
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.admin_staff_roles r WHERE r.user_id = auth.uid() AND r.is_active = true)
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
  );

-- admin_push_subscriptions policies
DROP POLICY IF EXISTS "Staff manage own push subscriptions" ON public.admin_push_subscriptions;
CREATE POLICY "Staff manage own push subscriptions"
  ON public.admin_push_subscriptions FOR ALL TO authenticated
  USING (auth.uid()::text = user_id)
  WITH CHECK (auth.uid()::text = user_id);

-- ============================================================================
-- 8. DEFAULT SETTINGS SEED
-- ============================================================================
INSERT INTO public.site_settings (id, whatsapp_phone, whatsapp_enabled, whatsapp_position, instagram_url)
VALUES ('default', '+212600000000', true, 'right', 'https://instagram.com/teflook')
ON CONFLICT (id) DO NOTHING;
