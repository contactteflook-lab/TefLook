-- ============================================================================
-- TefLook Shipping & Delivery Control Panel Migration
--   1. Add shipping_settings JSONB column to public.site_settings
--   2. Add shipping_fee & total_amount columns to public.orders
-- Safe & Idempotent: ready for Supabase Dashboard > SQL Editor
-- ============================================================================

-- 1. Ensure site_settings has shipping_settings JSONB
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS shipping_settings JSONB NOT NULL DEFAULT '{
    "is_shipping_enabled": true,
    "standard_shipping_fee": 35,
    "free_shipping_enabled": true,
    "free_shipping_threshold": 300,
    "estimated_delivery_text": "24h à 48h partout au Maroc",
    "city_rates": []
  }'::jsonb;

INSERT INTO public.site_settings (
  id, whatsapp_phone, whatsapp_enabled, whatsapp_position, instagram_url, shipping_settings
)
VALUES (
  'default',
  '+212600000000',
  true,
  'right',
  'https://instagram.com/teflook',
  '{
    "is_shipping_enabled": true,
    "standard_shipping_fee": 35,
    "free_shipping_enabled": true,
    "free_shipping_threshold": 300,
    "estimated_delivery_text": "24h à 48h partout au Maroc",
    "city_rates": []
  }'::jsonb
)
ON CONFLICT (id) DO NOTHING;

-- Ensure RLS allows public read + admin full CRUD on site_settings
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read site_settings" ON public.site_settings;
CREATE POLICY "Allow public read site_settings"
  ON public.site_settings FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow authenticated manage site_settings" ON public.site_settings;
DROP POLICY IF EXISTS "Admin full CRUD on site_settings" ON public.site_settings;
CREATE POLICY "Admin full CRUD on site_settings"
  ON public.site_settings FOR ALL TO authenticated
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

-- 2. Track calculated shipping_fee and total_amount on orders
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS shipping_fee NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_amount NUMERIC;
