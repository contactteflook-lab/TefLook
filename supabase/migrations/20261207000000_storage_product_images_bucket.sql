-- ============================================================================
-- TefLook Supabase Storage Bucket ("product-images") & Policies
-- Safe & Idempotent: Run once in Supabase Dashboard > SQL Editor
-- ============================================================================

-- 1. Create or update the public "product-images" Storage bucket
INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'product-images',
  'product-images',
  true,
  5242880, -- 5 MB max per object (client compresses to < 180 KB WebP)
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

-- 2. Public read policy on product-images
DROP POLICY IF EXISTS "Public read access for product-images" ON storage.objects;
CREATE POLICY "Public read access for product-images"
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'product-images');

-- 3. Authenticated Admin / Service Role upload, update & delete policies
DROP POLICY IF EXISTS "Admin upload access for product-images" ON storage.objects;
CREATE POLICY "Admin upload access for product-images"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'product-images'
    AND (
      EXISTS (
        SELECT 1 FROM public.admin_staff_roles r
        WHERE r.user_id = auth.uid() AND r.is_active = true
      )
      OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
      OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
    )
  );

DROP POLICY IF EXISTS "Admin update access for product-images" ON storage.objects;
CREATE POLICY "Admin update access for product-images"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'product-images')
  WITH CHECK (bucket_id = 'product-images');

DROP POLICY IF EXISTS "Admin delete access for product-images" ON storage.objects;
CREATE POLICY "Admin delete access for product-images"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'product-images');
