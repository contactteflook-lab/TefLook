BEGIN;

CREATE TABLE IF NOT EXISTS public.customer_persona_raw_data (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  source_channel text NOT NULL CHECK (source_channel IN ('WhatsApp', 'Instagram', 'TikTok', 'Commandes', 'Terrain', 'Sondage', 'Autre')),
  content text NOT NULL CHECK (length(btrim(content)) BETWEEN 1 AND 8000),
  linked_persona_id uuid REFERENCES public.customer_personas (id) ON DELETE SET NULL,
  tags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 20),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_persona_raw_data_linked_idx
  ON public.customer_persona_raw_data (linked_persona_id, id);

ALTER TABLE public.customer_persona_predictions ADD COLUMN IF NOT EXISTS reaction text;
ALTER TABLE public.customer_persona_remarks DROP CONSTRAINT IF EXISTS customer_persona_remarks_verdict_check;
ALTER TABLE public.customer_persona_remarks ADD CONSTRAINT customer_persona_remarks_verdict_check
  CHECK (verdict IN ('s7i7a', 'ghalta', 'unknown'));

CREATE TABLE IF NOT EXISTS public.customer_persona_enrichments (
  id uuid PRIMARY KEY,
  requested_persona_id uuid,
  persona_id uuid NOT NULL REFERENCES public.customer_personas (id),
  raw_data_ids uuid[] NOT NULL,
  source text NOT NULL CHECK (source IN ('gemini', 'fallback'))
);

-- The admin API checks staff permissions before using the service role.
ALTER TABLE public.customer_persona_raw_data ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_persona_enrichments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_persona_raw_data, public.customer_persona_enrichments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_persona_raw_data TO service_role;
GRANT SELECT, INSERT ON public.customer_persona_enrichments TO service_role;

CREATE OR REPLACE FUNCTION public.apply_customer_persona_enrichment(
  operation_id uuid, target_id uuid, entry_ids uuid[], profile jsonb, engine text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  receipt public.customer_persona_enrichments;
  final_id uuid := coalesce(target_id, operation_id);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(operation_id::text, 0));
  SELECT * INTO receipt FROM public.customer_persona_enrichments WHERE id = operation_id;
  IF FOUND THEN
    IF receipt.requested_persona_id IS DISTINCT FROM target_id OR receipt.raw_data_ids <> entry_ids THEN
      RAISE SQLSTATE 'PT409';
    END IF;
    RETURN to_jsonb(receipt);
  END IF;

  PERFORM id FROM public.customer_persona_raw_data WHERE id = ANY(entry_ids) ORDER BY id FOR UPDATE;
  IF (SELECT count(*) FROM public.customer_persona_raw_data
      WHERE id = ANY(entry_ids) AND (linked_persona_id IS NULL OR linked_persona_id = target_id))
      <> cardinality(entry_ids) THEN
    RAISE SQLSTATE 'PT409';
  END IF;

  IF target_id IS NULL THEN
    INSERT INTO public.customer_personas (id, name, avatar, who, goals, barriers, inclusive, lifestyle, x, y)
    SELECT final_id, profile->>'name', 0, profile->>'who', profile->>'goals', profile->>'barriers',
      profile->'inclusive', profile->'lifestyle', 60, greatest(
        coalesce((SELECT max(y) + 360 FROM public.customer_personas), 82),
        coalesce((SELECT max(y + height) + 40 FROM public.customer_persona_board_items), 82)
      );
  ELSE
    UPDATE public.customer_personas AS persona SET
      who = CASE WHEN btrim(persona.who) = '' THEN profile->>'who' ELSE persona.who END,
      goals = CASE WHEN btrim(persona.goals) = '' THEN profile->>'goals' ELSE persona.goals END,
      barriers = CASE WHEN btrim(persona.barriers) = '' THEN profile->>'barriers' ELSE persona.barriers END,
      inclusive = persona.inclusive || coalesce(
        (SELECT jsonb_object_agg(key, value) FROM jsonb_each_text(profile->'inclusive')
          WHERE btrim(value) <> '' AND coalesce(btrim(persona.inclusive->>key), '') = ''), '{}'::jsonb),
      lifestyle = persona.lifestyle || coalesce(
        (SELECT jsonb_object_agg(key, value) FROM jsonb_each_text(profile->'lifestyle')
          WHERE btrim(value) <> '' AND coalesce(btrim(persona.lifestyle->>key), '') = ''), '{}'::jsonb)
      WHERE persona.id = target_id;
    IF NOT FOUND THEN RAISE SQLSTATE 'PT404'; END IF;
  END IF;

  INSERT INTO public.customer_persona_routines (persona_id, period, time_of_day, title, bullets)
  SELECT DISTINCT ON (activity.period, activity.time_of_day, lower(activity.title))
    final_id, activity.period, activity.time_of_day, activity.title, activity.bullets
  FROM jsonb_to_recordset(profile->'routines') AS activity(period text, time_of_day text, title text, bullets text[])
  WHERE NOT EXISTS (
    SELECT 1 FROM public.customer_persona_routines AS existing
    WHERE existing.persona_id = final_id AND existing.period = activity.period
      AND existing.time_of_day = activity.time_of_day AND lower(existing.title) = lower(activity.title)
  )
  ORDER BY activity.period, activity.time_of_day, lower(activity.title), activity.title, activity.bullets;

  UPDATE public.customer_persona_raw_data SET linked_persona_id = final_id
    WHERE id = ANY(entry_ids) AND linked_persona_id IS NULL;

  INSERT INTO public.customer_persona_enrichments (id, requested_persona_id, persona_id, raw_data_ids, source)
    VALUES (operation_id, target_id, final_id, entry_ids, engine) RETURNING * INTO receipt;
  RETURN to_jsonb(receipt);
END;
$$;

REVOKE ALL ON FUNCTION public.apply_customer_persona_enrichment(uuid, uuid, uuid[], jsonb, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_customer_persona_enrichment(uuid, uuid, uuid[], jsonb, text) TO service_role;

COMMIT;
