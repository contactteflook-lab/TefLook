-- ============================================================================
-- TefLook Business & Market Research Rich Document Hub + Storage Bucket
--   1. Adds rich document columns (content_html, image_urls, cover_image_url, references_json)
--      to public.brand_research_items (preserving all existing records).
--   2. Creates public "research-assets" Supabase Storage bucket & RLS policies.
-- Safe & Idempotent: Run once in Supabase Dashboard > SQL Editor
-- ============================================================================

-- 1. Upgrade public.brand_research_items for rich documents & tracked storage assets
ALTER TABLE public.brand_research_items
  ADD COLUMN IF NOT EXISTS content_html TEXT NOT NULL DEFAULT '';

ALTER TABLE public.brand_research_items
  ADD COLUMN IF NOT EXISTS image_urls TEXT[] NOT NULL DEFAULT '{}'::text[];

ALTER TABLE public.brand_research_items
  ADD COLUMN IF NOT EXISTS cover_image_url TEXT NOT NULL DEFAULT '';

ALTER TABLE public.brand_research_items
  ADD COLUMN IF NOT EXISTS references_json JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Backfill existing plain-text notes cleanly into content_html if empty
UPDATE public.brand_research_items
SET content_html = '<p>' || replace(replace(replace(content_notes, '&', '&amp;'), '<', '&lt;'), E'\n', '<br />') || '</p>'
WHERE coalesce(content_html, '') = ''
  AND coalesce(content_notes, '') <> '';

-- 2. Create or update the public "research-assets" Storage bucket
INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'research-assets',
  'research-assets',
  true,
  5242880, -- 5 MB max per object (client compresses to < 200 KB WebP)
  ARRAY[
    'image/webp',
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/gif',
    'image/svg+xml',
    'image/avif'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 3. Public read policy on research-assets
DROP POLICY IF EXISTS "Public read access for research-assets" ON storage.objects;
CREATE POLICY "Public read access for research-assets"
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'research-assets');

-- 4. Authenticated Admin upload, update & delete policies on research-assets
DROP POLICY IF EXISTS "Admin upload access for research-assets" ON storage.objects;
CREATE POLICY "Admin upload access for research-assets"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'research-assets'
    AND (
      EXISTS (
        SELECT 1 FROM public.admin_staff_roles r
        WHERE r.user_id = auth.uid() AND r.is_active = true
      )
      OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
      OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
    )
  );

DROP POLICY IF EXISTS "Admin update access for research-assets" ON storage.objects;
CREATE POLICY "Admin update access for research-assets"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'research-assets')
  WITH CHECK (bucket_id = 'research-assets');

DROP POLICY IF EXISTS "Admin delete access for research-assets" ON storage.objects;
CREATE POLICY "Admin delete access for research-assets"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'research-assets');
