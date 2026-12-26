ALTER TABLE public.products ADD COLUMN IF NOT EXISTS page_layout_published jsonb;

CREATE TABLE IF NOT EXISTS public.product_page_drafts (
  product_id text PRIMARY KEY,
  draft jsonb NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_revision integer
);

ALTER TABLE public.product_page_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_page_drafts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_page_drafts TO service_role;

CREATE OR REPLACE FUNCTION public.save_product_page_layout(
  product_key text, expected_revision integer, next_draft jsonb, publish boolean
)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  target_id public.products.id%TYPE := product_key;
  current_state public.product_page_drafts%ROWTYPE;
  fields jsonb := next_draft->'product';
  next_slug text := fields->>'slug';
  compare_price numeric := (fields->>'comparePrice')::numeric;
  stock integer := (fields->>'stock')::integer;
BEGIN
  PERFORM id FROM public.products WHERE id = target_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'product_not_found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO current_state FROM public.product_page_drafts WHERE product_id = target_id::text;
  IF coalesce(current_state.revision, 0) <> expected_revision THEN
    RAISE EXCEPTION 'product_layout_revision_conflict' USING ERRCODE = '40001';
  END IF;

  IF publish THEN
    IF next_slug IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('product-page-slug:' || next_slug, 0));
      IF EXISTS (
        SELECT 1 FROM public.products
        WHERE id <> target_id AND (lower(handle) = next_slug OR lower(slug) = next_slug OR lower(id::text) = next_slug)
      ) THEN
        RAISE EXCEPTION 'product_slug_taken' USING ERRCODE = '23505';
      END IF;
    END IF;

    UPDATE public.products SET
      page_layout_published = next_draft->'layout',
      handle = coalesce(next_slug, handle),
      slug = coalesce(next_slug, slug),
      sku = CASE WHEN fields ? 'sku' THEN nullif(fields->>'sku', '') ELSE sku END,
      stock_quantity = coalesce(stock, stock_quantity),
      in_stock = CASE WHEN stock IS NULL THEN in_stock ELSE stock > 0 END,
      old_price = CASE WHEN fields ? 'comparePrice' THEN compare_price ELSE old_price END,
      old_price_mad = CASE WHEN fields ? 'comparePrice' THEN compare_price ELSE old_price_mad END,
      compare_at_price = CASE WHEN fields ? 'comparePrice' THEN compare_price ELSE compare_at_price END,
      compare_at_price_mad = CASE WHEN fields ? 'comparePrice' THEN compare_price ELSE compare_at_price_mad END
    WHERE id = target_id;

    next_draft := jsonb_set(next_draft, '{product}', '{}'::jsonb);
  END IF;

  INSERT INTO public.product_page_drafts (product_id, draft, revision, published_revision)
    VALUES (target_id::text, next_draft, expected_revision + 1,
      CASE WHEN publish THEN expected_revision + 1 ELSE current_state.published_revision END)
  ON CONFLICT (product_id) DO UPDATE SET
    draft = EXCLUDED.draft, revision = EXCLUDED.revision,
    published_revision = EXCLUDED.published_revision, updated_at = now()
  RETURNING * INTO current_state;

  RETURN to_jsonb(current_state);
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_deleted_product_page_draft()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.product_page_drafts WHERE product_id = OLD.id::text;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS remove_deleted_product_page_draft ON public.products;
CREATE TRIGGER remove_deleted_product_page_draft AFTER DELETE ON public.products
FOR EACH ROW EXECUTE FUNCTION public.remove_deleted_product_page_draft();

REVOKE ALL ON FUNCTION public.save_product_page_layout(text, integer, jsonb, boolean),
  public.remove_deleted_product_page_draft() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_product_page_layout(text, integer, jsonb, boolean) TO service_role;
