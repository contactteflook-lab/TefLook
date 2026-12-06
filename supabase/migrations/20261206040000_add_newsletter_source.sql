-- ============================================================================
-- TefLook Newsletter Source Tracking & Advanced Filtering Migration
-- Safe & Idempotent: Run once in Supabase Dashboard > SQL Editor
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.newsletter_subscribers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'unsubscribed')),
  source VARCHAR(50) NOT NULL DEFAULT 'footer',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Add source column if table already existed without it
ALTER TABLE IF EXISTS public.newsletter_subscribers
  ADD COLUMN IF NOT EXISTS source VARCHAR(50) NOT NULL DEFAULT 'footer';

-- Backfill existing records with default 'footer'
UPDATE public.newsletter_subscribers
SET source = 'footer'
WHERE source IS NULL OR trim(source) = '';

CREATE INDEX IF NOT EXISTS idx_newsletter_subscribers_created_at
  ON public.newsletter_subscribers (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_newsletter_subscribers_source
  ON public.newsletter_subscribers (source, created_at DESC);

-- Enable RLS & Admin CRUD + Public Signup policies
ALTER TABLE public.newsletter_subscribers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public newsletter signup" ON public.newsletter_subscribers;
CREATE POLICY "Allow public newsletter signup"
  ON public.newsletter_subscribers
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Admin full CRUD on newsletter_subscribers" ON public.newsletter_subscribers;
CREATE POLICY "Admin full CRUD on newsletter_subscribers"
  ON public.newsletter_subscribers
  FOR ALL TO authenticated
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
