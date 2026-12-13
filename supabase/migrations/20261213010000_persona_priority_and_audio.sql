BEGIN;

ALTER TABLE public.customer_personas
  ADD COLUMN IF NOT EXISTS priority_tier smallint CHECK (priority_tier BETWEEN 1 AND 4),
  ADD COLUMN IF NOT EXISTS persona_type text NOT NULL DEFAULT '' CHECK (length(persona_type) <= 100),
  ADD COLUMN IF NOT EXISTS conversion_difficulty_note text NOT NULL DEFAULT '' CHECK (length(conversion_difficulty_note) <= 1200);

UPDATE public.customer_personas SET priority_tier = CASE WHEN is_primary THEN 1 ELSE 3 END
WHERE priority_tier IS NULL;
ALTER TABLE public.customer_personas ALTER COLUMN priority_tier SET NOT NULL;
DROP INDEX IF EXISTS public.customer_personas_one_primary;

-- Preserve the legacy flag for the seed function and older database callers.
CREATE OR REPLACE FUNCTION public.sync_customer_persona_priority()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF new.priority_tier = old.priority_tier AND new.is_primary IS DISTINCT FROM old.is_primary THEN
      new.priority_tier := CASE WHEN new.is_primary THEN 1 ELSE 3 END;
    END IF;
  END IF;
  new.priority_tier := coalesce(new.priority_tier, CASE WHEN new.is_primary THEN 1 ELSE 3 END);
  new.is_primary := new.priority_tier = 1;
  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS sync_customer_persona_priority ON public.customer_personas;
CREATE TRIGGER sync_customer_persona_priority BEFORE INSERT OR UPDATE ON public.customer_personas
FOR EACH ROW EXECUTE FUNCTION public.sync_customer_persona_priority();

-- The standalone WhatsApp setup also adds these columns for installations that
-- apply the numbered migrations before setting up WhatsApp.
ALTER TABLE IF EXISTS public.whatsapp_messages
  ADD COLUMN IF NOT EXISTS persona_source text CHECK (persona_source IN ('text', 'audio', 'audio_unavailable', 'other')),
  ADD COLUMN IF NOT EXISTS persona_analyzed_at timestamptz;

CREATE OR REPLACE FUNCTION public.customer_persona_whatsapp_candidates()
RETURNS TABLE (id uuid, conversation_id uuid, body text, customer_name text, pending_customer_name text)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RETURN QUERY
  SELECT message.id, message.conversation_id, message.body,
    linked_order.customer_name::text, pending_order.customer_name::text
  FROM public.whatsapp_messages AS message
  JOIN public.whatsapp_conversations AS conversation ON conversation.id = message.conversation_id
  LEFT JOIN public.orders AS linked_order ON linked_order.id = conversation.order_id
  LEFT JOIN public.orders AS pending_order ON pending_order.id = conversation.pending_order_id
  WHERE message.direction = 'inbound' AND message.sender_type = 'customer'
    AND message.persona_analyzed_at IS NULL
    AND message.created_at >= now() - interval '30 days'
    AND btrim(message.body) <> ''
    AND (message.persona_source IN ('text', 'audio')
      OR (message.persona_source IS NULL AND btrim(message.body) !~ '^\[[a-z_]+\]$'))
  ORDER BY message.created_at DESC, message.id DESC
  LIMIT 50;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_customer_persona_whatsapp_batch(message_ids uuid[], insights text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  marked integer;
  observation public.customer_persona_raw_data;
BEGIN
  IF coalesce(cardinality(message_ids), 0) NOT BETWEEN 1 AND 50 THEN
    RAISE SQLSTATE 'PT400';
  END IF;
  PERFORM pg_advisory_xact_lock(894765102);
  UPDATE public.whatsapp_messages
    SET persona_analyzed_at = now()
    WHERE id = ANY(message_ids) AND direction = 'inbound' AND sender_type = 'customer'
      AND persona_analyzed_at IS NULL;
  GET DIAGNOSTICS marked = ROW_COUNT;
  IF marked <> cardinality(message_ids) THEN
    RAISE SQLSTATE 'PT409';
  END IF;

  IF coalesce(btrim(insights), '') <> '' THEN
    INSERT INTO public.customer_persona_raw_data (title, source_channel, content, tags)
    VALUES (format('WhatsApp Inbox · %s messages', marked), 'WhatsApp', insights, ARRAY['WhatsApp Inbox'])
    RETURNING * INTO observation;
    RETURN to_jsonb(observation);
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.customer_persona_whatsapp_candidates(), public.save_customer_persona_whatsapp_batch(uuid[], text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.customer_persona_whatsapp_candidates(), public.save_customer_persona_whatsapp_batch(uuid[], text)
  TO service_role;

COMMIT;
