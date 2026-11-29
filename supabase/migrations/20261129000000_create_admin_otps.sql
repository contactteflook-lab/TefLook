-- ====================================================================
-- TefLook Admin 6-Digit OTP Verification Table
-- ====================================================================

CREATE TABLE IF NOT EXISTS public.admin_otps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  code text NOT NULL,
  expires_at timestamptz NOT NULL,
  used boolean NOT NULL DEFAULT false,
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_otps_email_active
  ON public.admin_otps (email, used, expires_at DESC);

ALTER TABLE public.admin_otps ENABLE ROW LEVEL SECURITY;

-- Strict lock-down: no anon/authenticated policies.
-- Only server-side requests using SUPABASE_SERVICE_ROLE_KEY can read/write OTP codes.
