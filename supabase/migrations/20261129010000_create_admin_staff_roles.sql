-- Create admin_staff_roles table for granular RBAC in TefLook Admin Console
CREATE TABLE IF NOT EXISTS public.admin_staff_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('manager', 'viewer')),
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_staff_roles_user_id ON public.admin_staff_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_admin_staff_roles_email ON public.admin_staff_roles(email);

ALTER TABLE public.admin_staff_roles ENABLE ROW LEVEL SECURITY;
