BEGIN;

ALTER TABLE public.seo_guides
  ADD COLUMN IF NOT EXISTS cover_image_alt text CHECK (char_length(cover_image_alt) <= 250),
  ADD COLUMN IF NOT EXISTS seo_title text CHECK (char_length(seo_title) <= 70),
  ADD COLUMN IF NOT EXISTS seo_description text CHECK (char_length(seo_description) <= 160);

COMMIT;
