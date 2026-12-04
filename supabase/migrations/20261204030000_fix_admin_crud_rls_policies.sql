-- ============================================================================
-- TefLook Admin CRUD RLS Policies for products, categories, orders, site_settings
-- Allows authenticated admins/staff (or super-admin JWT) full INSERT/UPDATE/DELETE
-- Safe & Idempotent: ready for Supabase Dashboard > SQL Editor
-- ============================================================================

-- Helper check expression used in policies:
--   Authenticated user is either:
--   1. Active member in public.admin_staff_roles (role IN ('admin','manager','viewer') / 'admin')
--   2. Tagged with app_metadata.role = 'admin'
--   3. Primary super-admin email

-- 1. PUBLIC.PRODUCTS
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read products" ON public.products;
CREATE POLICY "Allow public read products"
  ON public.products FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow authenticated manage products" ON public.products;
DROP POLICY IF EXISTS "Admin full CRUD on products" ON public.products;
CREATE POLICY "Admin full CRUD on products"
  ON public.products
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

-- 2. PUBLIC.CATEGORIES
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read categories" ON public.categories;
CREATE POLICY "Allow public read categories"
  ON public.categories FOR SELECT USING (true);

DROP POLICY IF EXISTS "Admin full CRUD on categories" ON public.categories;
CREATE POLICY "Admin full CRUD on categories"
  ON public.categories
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

-- 3. PUBLIC.ORDERS
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public insert orders" ON public.orders;
CREATE POLICY "Allow public insert orders"
  ON public.orders FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "Allow authenticated manage orders" ON public.orders;
DROP POLICY IF EXISTS "Admin full CRUD on orders" ON public.orders;
CREATE POLICY "Admin full CRUD on orders"
  ON public.orders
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

-- 4. PUBLIC.SITE_SETTINGS
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read site_settings" ON public.site_settings;
CREATE POLICY "Allow public read site_settings"
  ON public.site_settings FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow authenticated manage site_settings" ON public.site_settings;
DROP POLICY IF EXISTS "Admin full CRUD on site_settings" ON public.site_settings;
CREATE POLICY "Admin full CRUD on site_settings"
  ON public.site_settings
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
