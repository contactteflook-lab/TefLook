-- ============================================================================
-- TefLook Admin Authentication, RBAC & Site Settings Fix Script
-- Target Supabase Project: https://ivyavsllykqiimnkteon.supabase.co
-- Super Admin: akmahdi085@gmail.com (d5a064b5-cb3d-46dd-a7cf-500bdb325524)
-- Safe & Idempotent: run directly in Supabase Dashboard > SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Ensure site_settings exists (fixes 500 on GET /api/settings)
CREATE TABLE IF NOT EXISTS public.site_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  whatsapp_phone TEXT NOT NULL DEFAULT '+212 600-000000',
  whatsapp_enabled BOOLEAN NOT NULL DEFAULT true,
  whatsapp_position TEXT NOT NULL DEFAULT 'right',
  instagram_url TEXT NOT NULL DEFAULT 'https://www.instagram.com/teflook',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read site_settings" ON public.site_settings;
CREATE POLICY "Allow public read site_settings"
  ON public.site_settings FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow authenticated manage site_settings" ON public.site_settings;
CREATE POLICY "Allow authenticated manage site_settings"
  ON public.site_settings FOR ALL TO authenticated USING (true) WITH CHECK (true);

INSERT INTO public.site_settings (id, whatsapp_phone, whatsapp_enabled, whatsapp_position, instagram_url)
VALUES ('default', '+212600000000', true, 'right', 'https://instagram.com/teflook')
ON CONFLICT (id) DO NOTHING;

-- 2. Fix/Create admin_staff_roles with ('admin', 'manager', 'viewer') constraint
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

ALTER TABLE public.admin_staff_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff read own role" ON public.admin_staff_roles;
CREATE POLICY "Staff read own role"
  ON public.admin_staff_roles FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- 3. Register akmahdi085@gmail.com as active Super Admin
INSERT INTO public.admin_staff_roles (
  user_id,
  email,
  full_name,
  role,
  permissions,
  is_active,
  updated_at
)
VALUES (
  'd5a064b5-cb3d-46dd-a7cf-500bdb325524'::uuid,
  'akmahdi085@gmail.com',
  'Admin TefLook',
  'admin',
  '{
    "overview": { "view": true },
    "orders": { "view": true, "edit": true, "delete": true },
    "checkout_builder": { "view": true, "edit": true },
    "products": { "view": true, "edit": true, "delete": true },
    "categories": { "view": true, "edit": true, "delete": true },
    "reviews": { "view": true, "edit": true, "delete": true },
    "newsletter": { "view": true, "edit": true, "delete": true },
    "contact_messages": { "view": true, "edit": true, "delete": true },
    "whatsapp_support": { "view": true, "edit": true },
    "instagram_preview": { "view": true, "edit": true, "delete": true },
    "team_management": { "view": true, "edit": true },
    "funnel_analytics": { "view": true, "edit": true }
  }'::jsonb,
  true,
  now()
)
ON CONFLICT (email) DO UPDATE SET
  user_id = EXCLUDED.user_id,
  full_name = EXCLUDED.full_name,
  role = 'admin',
  permissions = EXCLUDED.permissions,
  is_active = true,
  updated_at = now();

-- 4. Ensure the auth.users record is confirmed & tagged as admin
UPDATE auth.users
SET
  email_confirmed_at = COALESCE(email_confirmed_at, now()),
  raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin","is_super_admin":true}'::jsonb,
  raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || '{"full_name":"Admin TefLook"}'::jsonb
WHERE id = 'd5a064b5-cb3d-46dd-a7cf-500bdb325524'::uuid
   OR lower(email) = 'akmahdi085@gmail.com';
