ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS media jsonb,
  ADD CONSTRAINT products_media_is_array CHECK (media IS NULL OR jsonb_typeof(media) = 'array');

COMMENT ON COLUMN public.products.media IS
  'Ordered product gallery. NULL uses legacy images; an empty array represents an empty gallery.';
