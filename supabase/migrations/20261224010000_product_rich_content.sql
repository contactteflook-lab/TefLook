CREATE TABLE IF NOT EXISTS public.product_content_publications (
  product_id text PRIMARY KEY,
  revision integer NOT NULL CHECK (revision > 0),
  blocks jsonb NOT NULL CHECK (jsonb_typeof(blocks) = 'array')
);

CREATE TABLE IF NOT EXISTS public.product_content_media (
  id uuid PRIMARY KEY,
  product_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('image', 'gif')),
  backend text NOT NULL CHECK (backend IN ('r2', 'supabase')),
  object_key text NOT NULL UNIQUE,
  url text,
  state text NOT NULL CHECK (state IN ('uploading', 'ready', 'active', 'retired')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS product_content_media_product ON public.product_content_media (product_id, state);
CREATE INDEX IF NOT EXISTS product_content_media_cleanup ON public.product_content_media (state, created_at);

ALTER TABLE public.product_content_publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_content_media ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_content_publications, public.product_content_media FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_content_publications, public.product_content_media TO service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('product-content', 'product-content', true, 4194304, ARRAY['image/webp', 'image/gif'])
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.publish_product_content(product_key text, expected_revision integer, draft jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  target_id public.products.id%TYPE := product_key;
  current_revision integer;
  block jsonb;
  published jsonb := '[]'::jsonb;
  media public.product_content_media%ROWTYPE;
  selected_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  -- Lock the catalog row, including the first publication and concurrent product deletion.
  PERFORM id FROM public.products WHERE id = target_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'product_not_found' USING ERRCODE = 'P0002';
  END IF;
  SELECT revision INTO current_revision FROM public.product_content_publications WHERE product_id = product_key;
  IF coalesce(current_revision, 0) <> expected_revision THEN
    RAISE EXCEPTION 'product_content_revision_conflict' USING ERRCODE = '40001';
  END IF;
  FOR block IN SELECT value FROM jsonb_array_elements(draft) LOOP
    IF block->>'mediaId' IS NOT NULL THEN
      SELECT * INTO media FROM public.product_content_media
      WHERE id = (block->>'mediaId')::uuid AND product_id = product_key
      FOR UPDATE;
      IF NOT FOUND OR media.kind <> block->>'type' OR media.state NOT IN ('ready', 'active') OR media.url IS NULL THEN
        RAISE EXCEPTION 'product_content_invalid_media' USING ERRCODE = '22023';
      END IF;
      selected_ids := array_append(selected_ids, media.id);
      block := jsonb_set(block, '{src}', to_jsonb(media.url));
    END IF;
    published := published || jsonb_build_array(block);
  END LOOP;
  UPDATE public.product_content_media SET state = 'active'
    WHERE product_id = product_key AND id = ANY(selected_ids);
  UPDATE public.product_content_media SET state = 'retired'
    WHERE product_id = product_key AND state = 'active' AND NOT (id = ANY(selected_ids));
  INSERT INTO public.product_content_publications (product_id, revision, blocks)
    VALUES (product_key, expected_revision + 1, published)
    ON CONFLICT (product_id) DO UPDATE SET revision = EXCLUDED.revision, blocks = EXCLUDED.blocks;
  RETURN jsonb_build_object('revision', expected_revision + 1, 'blocks', published);
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_deleted_product_content()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.product_content_publications WHERE product_id = OLD.id::text;
  UPDATE public.product_content_media SET state = 'retired'
    WHERE product_id = OLD.id::text AND state IN ('ready', 'active');
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS remove_deleted_product_content ON public.products;
CREATE TRIGGER remove_deleted_product_content AFTER DELETE ON public.products
FOR EACH ROW EXECUTE FUNCTION public.remove_deleted_product_content();

REVOKE ALL ON FUNCTION public.publish_product_content(text, integer, jsonb),
  public.remove_deleted_product_content() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_product_content(text, integer, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.read_public_product_content(product_key text)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE
  target_id public.products.id%TYPE := product_key;
BEGIN
  RETURN (
    SELECT content.blocks FROM public.products product
    JOIN public.product_content_publications content ON content.product_id = product.id::text
    WHERE product.id = target_id AND product.is_active IS DISTINCT FROM false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.read_public_product_content(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_public_product_content(text) TO service_role;
