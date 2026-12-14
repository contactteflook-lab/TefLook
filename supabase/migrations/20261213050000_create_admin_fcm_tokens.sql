CREATE TABLE IF NOT EXISTS public.admin_fcm_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token TEXT UNIQUE NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_email TEXT,
  platform TEXT NOT NULL DEFAULT 'android',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_fcm_tokens_user_id
  ON public.admin_fcm_tokens(user_id);

ALTER TABLE public.admin_fcm_tokens ENABLE ROW LEVEL SECURITY;

-- The admin API verifies the session before using the service role.
REVOKE ALL ON TABLE public.admin_fcm_tokens FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.admin_fcm_tokens TO service_role;
