BEGIN;

CREATE TABLE IF NOT EXISTS public.seo_guides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL CHECK (char_length(slug) <= 120 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  title_fr text NOT NULL,
  excerpt_fr text NOT NULL DEFAULT '',
  quick_answer_fr text NOT NULL DEFAULT '',
  body_fr text NOT NULL DEFAULT '',
  title_ar text,
  excerpt_ar text,
  quick_answer_ar text,
  body_ar text,
  cover_image_url text,
  target_keyword text NOT NULL DEFAULT '',
  secondary_keywords text[] NOT NULL DEFAULT '{}',
  age_stages text[] NOT NULL DEFAULT '{}' CHECK (
    age_stages <@ ARRAY['3-5', '6-8', '9-14']::text[] AND array_position(age_stages, NULL) IS NULL
  ),
  pillar_slug text CHECK (pillar_slug IN (
    'discipline-gestion-de-soi', 'intelligence-emotionnelle', 'autonomie-competences-de-vie',
    'confiance-competences-sociales', 'creativite-imagination', 'pensee-critique-resolution-de-problemes'
  )),
  faq_items jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(faq_items) = 'array'),
  related_product_handles text[] NOT NULL DEFAULT '{}',
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS seo_guides_status_published_at_idx
  ON public.seo_guides (status, published_at DESC);
CREATE INDEX IF NOT EXISTS seo_guides_pillar_slug_idx ON public.seo_guides (pillar_slug);

CREATE OR REPLACE FUNCTION public.set_seo_guide_timestamps()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  IF NEW.status = 'published' THEN
    NEW.published_at := COALESCE(NEW.published_at, NEW.updated_at);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS seo_guides_timestamps ON public.seo_guides;
CREATE TRIGGER seo_guides_timestamps BEFORE INSERT OR UPDATE ON public.seo_guides
  FOR EACH ROW EXECUTE FUNCTION public.set_seo_guide_timestamps();

ALTER TABLE public.seo_guides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seo_guides FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seo_guides TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.seo_guides TO service_role;

DROP POLICY IF EXISTS seo_guides_public_read ON public.seo_guides;
CREATE POLICY seo_guides_public_read ON public.seo_guides
  FOR SELECT TO anon, authenticated USING (status = 'published');

COMMIT;
