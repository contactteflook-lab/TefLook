CREATE TABLE public.hero_configuration (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  revision integer NOT NULL DEFAULT 0,
  config jsonb NOT NULL DEFAULT '{"mode":"shared","intervalSeconds":5,"shared":{"type":"image","slides":[]}}'
);

INSERT INTO public.hero_configuration DEFAULT VALUES;

CREATE TABLE public.hero_media (
  id uuid PRIMARY KEY,
  batch uuid NOT NULL,
  owner_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('image', 'video')),
  backend text NOT NULL CHECK (backend IN ('r2', 'supabase')),
  object_key text NOT NULL UNIQUE,
  url text,
  state text NOT NULL DEFAULT 'uploading' CHECK (state IN ('uploading', 'ready', 'active', 'retired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (url IS NOT NULL OR state IN ('uploading', 'retired'))
);

CREATE INDEX hero_media_cleanup ON public.hero_media (state, created_at);

ALTER TABLE public.hero_configuration ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hero_media ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hero_configuration, public.hero_media FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.hero_configuration TO anon, authenticated;
GRANT SELECT, UPDATE ON public.hero_configuration TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.hero_media TO service_role;
CREATE POLICY "Read published Hero" ON public.hero_configuration FOR SELECT TO anon, authenticated USING (true);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('hero-media', 'hero-media', true, 4194304, ARRAY['image/webp', 'video/mp4']);

-- Serialize publication and retirement across workers. Retired objects can never be
-- selected again, so storage deletion is safe outside the database transaction.
CREATE FUNCTION public.publish_hero(
  expected_revision integer, draft jsonb, upload_batch uuid, editor uuid
) RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  current_revision integer;
  published jsonb := draft;
  group_name text;
  slide jsonb;
  slides jsonb;
  media public.hero_media%ROWTYPE;
  selected_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  SELECT revision INTO current_revision FROM public.hero_configuration WHERE id FOR UPDATE;
  IF current_revision <> expected_revision THEN
    RAISE EXCEPTION 'hero_revision_conflict' USING ERRCODE = '40001';
  END IF;

  FOREACH group_name IN ARRAY (CASE WHEN draft->>'mode' = 'shared'
      THEN ARRAY['shared'] ELSE ARRAY['desktop', 'mobile'] END) LOOP
    slides := '[]'::jsonb;
    FOR slide IN SELECT value FROM jsonb_array_elements(draft->group_name->'slides') LOOP
      SELECT * INTO media FROM public.hero_media WHERE id = (slide->>'id')::uuid;
      IF NOT FOUND OR media.type <> draft->group_name->>'type' OR NOT (
        media.state = 'active' OR (media.state = 'ready' AND media.batch = upload_batch AND media.owner_id = editor)
      ) THEN
        RAISE EXCEPTION 'hero_invalid_media' USING ERRCODE = '22023';
      END IF;
      selected_ids := array_append(selected_ids, media.id);
      slides := slides || jsonb_build_array(slide || jsonb_build_object('url', media.url));
    END LOOP;
    published := jsonb_set(published, ARRAY[group_name, 'slides'], slides);
  END LOOP;

  UPDATE public.hero_media SET state = 'active' WHERE id = ANY(selected_ids) AND state = 'ready';
  UPDATE public.hero_media SET state = 'retired' WHERE state = 'active' AND NOT (id = ANY(selected_ids));
  UPDATE public.hero_configuration SET config = published, revision = current_revision + 1 WHERE id;
  RETURN jsonb_build_object('config', published, 'revision', current_revision + 1);
END;
$$;

CREATE FUNCTION public.retire_hero_uploads(upload_batch uuid, editor uuid)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM id FROM public.hero_configuration WHERE id FOR UPDATE;
  UPDATE public.hero_media SET state = 'retired'
  WHERE (state = 'ready' AND batch = upload_batch AND owner_id = editor)
     OR (state IN ('ready', 'uploading') AND created_at < now() - interval '1 hour');
END;
$$;

REVOKE ALL ON FUNCTION public.publish_hero(integer, jsonb, uuid, uuid),
  public.retire_hero_uploads(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_hero(integer, jsonb, uuid, uuid),
  public.retire_hero_uploads(uuid, uuid) TO service_role;
