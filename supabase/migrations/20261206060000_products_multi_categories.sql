-- ============================================================================
-- TefLook Multi-Select Product Categories / Pillars Support
-- Safe & Idempotent: Run once in Supabase Dashboard > SQL Editor
-- ============================================================================

-- 1. Add multi-category array columns on public.products
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS category_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS category_slugs TEXT[] NOT NULL DEFAULT '{}'::text[];

-- 2. Backfill existing single category_id & category_slug into array columns without data loss
UPDATE public.products p
SET
  category_ids = CASE
    WHEN coalesce(array_length(p.category_ids, 1), 0) > 0 THEN p.category_ids
    WHEN p.category_id IS NOT NULL THEN ARRAY[p.category_id::text]
    WHEN c.id IS NOT NULL THEN ARRAY[c.id::text]
    ELSE '{}'::text[]
  END,
  category_slugs = CASE
    WHEN coalesce(array_length(p.category_slugs, 1), 0) > 0 THEN p.category_slugs
    WHEN coalesce(nullif(trim(p.category_slug), ''), nullif(trim(p.category), '')) IS NOT NULL
      THEN ARRAY[coalesce(nullif(trim(p.category_slug), ''), trim(p.category))]
    WHEN c.slug IS NOT NULL THEN ARRAY[c.slug]
    ELSE ARRAY['discipline-gestion-de-soi']::text[]
  END
FROM public.categories c
WHERE
  (
    p.category_id IS NOT NULL AND c.id::text = p.category_id::text
  )
  OR (
    p.category_id IS NULL
    AND lower(coalesce(nullif(trim(p.category_slug), ''), trim(p.category))) = lower(c.slug)
  );

-- Catch any remaining rows with legacy alias slugs or unlinked category_id
UPDATE public.products
SET
  category_slugs = CASE
    WHEN coalesce(array_length(category_slugs, 1), 0) > 0 THEN category_slugs
    WHEN coalesce(nullif(trim(category_slug), ''), nullif(trim(category), '')) IS NOT NULL
      THEN ARRAY[coalesce(nullif(trim(category_slug), ''), trim(category))]
    ELSE ARRAY['discipline-gestion-de-soi']::text[]
  END,
  category_ids = CASE
    WHEN coalesce(array_length(category_ids, 1), 0) > 0 THEN category_ids
    WHEN category_id IS NOT NULL THEN ARRAY[category_id::text]
    ELSE '{}'::text[]
  END
WHERE coalesce(array_length(category_slugs, 1), 0) = 0
   OR (category_id IS NOT NULL AND coalesce(array_length(category_ids, 1), 0) = 0);

-- 3. GIN indexes for fast multi-category overlap queries
CREATE INDEX IF NOT EXISTS idx_products_category_ids_gin
  ON public.products USING GIN (category_ids);

CREATE INDEX IF NOT EXISTS idx_products_category_slugs_gin
  ON public.products USING GIN (category_slugs);
