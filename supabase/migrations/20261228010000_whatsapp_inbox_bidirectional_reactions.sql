begin;

ALTER TABLE public.whatsapp_reaction_events
  ADD COLUMN actor text NOT NULL DEFAULT 'contact' CHECK (actor IN ('contact', 'admin')),
  ADD COLUMN delivery_state text NOT NULL DEFAULT 'accepted' CHECK (delivery_state IN ('pending', 'accepted', 'failed')),
  ADD COLUMN delivery_error text,
  ADD COLUMN meta_message_id text;

CREATE UNIQUE INDEX idx_wa_reaction_meta_id ON public.whatsapp_reaction_events (meta_message_id)
  WHERE meta_message_id IS NOT NULL;
CREATE INDEX idx_wa_reaction_actor_latest ON public.whatsapp_reaction_events
  (conversation_id, target_wamid, actor, reacted_at DESC, id DESC) WHERE delivery_state = 'accepted';
CREATE INDEX idx_wa_conversations_reacted ON public.whatsapp_conversations (last_message_at DESC, id DESC)
  WHERE last_reaction_at IS NOT NULL;

ALTER TABLE public.whatsapp_inbox_filter_colors DROP CONSTRAINT whatsapp_inbox_filter_colors_chip_key_check;
ALTER TABLE public.whatsapp_inbox_filter_colors ADD CHECK (chip_key IN ('all', 'unread', 'to_confirm', 'confirmed', 'reacted'));

-- Import older message-based reactions while retaining their original rows.
INSERT INTO public.whatsapp_reaction_events (conversation_id, event_wamid, target_wamid, emoji, reacted_at, actor)
SELECT m.conversation_id, coalesce(m.meta_message_id, 'legacy:' || m.id), m.reaction_target_wamid,
  nullif(m.reaction_emoji, ''), m.created_at, CASE WHEN m.direction = 'outbound' THEN 'admin' ELSE 'contact' END
FROM public.whatsapp_messages m
WHERE btrim(m.body) = '[reaction]' AND nullif(m.reaction_target_wamid, '') IS NOT NULL
ON CONFLICT (event_wamid) DO NOTHING;

CREATE VIEW public.whatsapp_active_reactions AS
WITH latest AS NOT MATERIALIZED (
  SELECT DISTINCT ON (conversation_id, target_wamid, actor)
    conversation_id, target_wamid, actor, emoji, reacted_at, id
  FROM public.whatsapp_reaction_events
  WHERE delivery_state = 'accepted'
  ORDER BY conversation_id, target_wamid, actor, reacted_at DESC, id DESC
)
SELECT l.conversation_id, l.target_wamid, l.actor, l.emoji, l.reacted_at, l.id
FROM latest l WHERE l.emoji IS NOT NULL
UNION ALL
SELECT m.conversation_id, m.meta_message_id, legacy.actor, r.value->>'emoji', legacy.reacted_at, 0::bigint
FROM public.whatsapp_messages m
CROSS JOIN LATERAL jsonb_array_elements(m.reactions) r(value)
CROSS JOIN LATERAL (
  SELECT CASE WHEN r.value->>'actor' = 'admin' THEN 'admin' ELSE 'contact' END AS actor,
         coalesce(nullif(r.value->>'reacted_at', '')::timestamptz, m.created_at) AS reacted_at
) legacy
WHERE m.meta_message_id IS NOT NULL AND nullif(r.value->>'emoji', '') IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM latest l WHERE l.conversation_id = m.conversation_id
      AND l.target_wamid = m.meta_message_id AND l.actor = legacy.actor
  );

CREATE FUNCTION public.teflook_whatsapp_refresh_reactions(thread_id uuid)
RETURNS void LANGUAGE sql SET search_path = '' AS $$
  WITH preview AS (
    SELECT r.emoji, r.reacted_at FROM public.whatsapp_active_reactions r
    WHERE r.conversation_id = thread_id ORDER BY r.reacted_at DESC, r.id DESC LIMIT 1
  )
  UPDATE public.whatsapp_conversations c
  SET last_reaction_preview = (SELECT 'A réagi ' || emoji FROM preview),
      last_reaction_at = (SELECT reacted_at FROM preview),
      reaction_revision = c.reaction_revision + 1,
      last_message_at = CASE WHEN c.last_message_at = c.last_reaction_at THEN greatest(
        c.created_at, (SELECT reacted_at FROM preview),
        (SELECT max(m.created_at) FROM public.whatsapp_messages m WHERE m.conversation_id = thread_id)
      ) ELSE greatest(c.last_message_at, (SELECT reacted_at FROM preview)) END
  WHERE c.id = thread_id;
$$;

CREATE OR REPLACE FUNCTION public.teflook_whatsapp_apply_reaction(
  thread_id uuid, event_wamid text, target_wamid text, reaction_emoji text, received_at timestamptz
) RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.whatsapp_conversations WHERE id = thread_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  INSERT INTO public.whatsapp_reaction_events (conversation_id, event_wamid, target_wamid, emoji, reacted_at)
  VALUES (thread_id, event_wamid, target_wamid, nullif(reaction_emoji, ''), received_at)
  ON CONFLICT DO NOTHING;
  IF FOUND THEN PERFORM public.teflook_whatsapp_refresh_reactions(thread_id); END IF;
END;
$$;

CREATE FUNCTION public.teflook_whatsapp_begin_admin_reaction(
  thread_id uuid, operation_id text, message_wamid text, reaction_emoji text
) RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.whatsapp_conversations WHERE id = thread_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  -- A timeout can leave an in-flight send waiting for a status callback.
  -- Retain the event and allow another attempt after its lease expires.
  IF EXISTS (
    SELECT 1 FROM public.whatsapp_reaction_events r
    WHERE r.conversation_id = thread_id AND r.target_wamid = message_wamid
      AND r.actor = 'admin' AND r.delivery_state = 'pending'
      AND r.reacted_at > clock_timestamp() - interval '90 seconds'
  ) THEN RETURN false; END IF;

  INSERT INTO public.whatsapp_reaction_events (
    conversation_id, event_wamid, target_wamid, emoji, actor, delivery_state, reacted_at
  ) VALUES (thread_id, operation_id, message_wamid, nullif(reaction_emoji, ''), 'admin', 'pending', clock_timestamp());
  RETURN true;
END;
$$;

CREATE FUNCTION public.teflook_whatsapp_finish_admin_reaction(
  operation_id text, provider_id text, failure text, recipient_phone text
) RETURNS text LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  reaction public.whatsapp_reaction_events%ROWTYPE;
BEGIN
  SELECT r.* INTO reaction FROM public.whatsapp_reaction_events r
  JOIN public.whatsapp_conversations c ON c.id = r.conversation_id
  WHERE r.actor = 'admin' AND c.phone = recipient_phone
    AND (r.event_wamid = operation_id OR (operation_id IS NULL AND r.meta_message_id = provider_id));
  IF NOT FOUND THEN RETURN NULL; END IF;

  PERFORM 1 FROM public.whatsapp_conversations WHERE id = reaction.conversation_id FOR UPDATE;
  UPDATE public.whatsapp_reaction_events r
  SET delivery_state = CASE WHEN failure IS NULL THEN 'accepted' ELSE 'failed' END,
      delivery_error = failure,
      meta_message_id = coalesce(r.meta_message_id, provider_id)
  WHERE r.id = reaction.id AND r.delivery_state <> 'failed'
    AND (r.delivery_state = 'pending' OR failure IS NOT NULL)
    AND (r.meta_message_id IS NULL OR provider_id IS NULL OR r.meta_message_id = provider_id);
  IF FOUND THEN PERFORM public.teflook_whatsapp_refresh_reactions(reaction.conversation_id); END IF;
  RETURN (SELECT r.delivery_state FROM public.whatsapp_reaction_events r WHERE r.id = reaction.id);
END;
$$;

CREATE FUNCTION public.teflook_whatsapp_message_reactions_v2(thread_id uuid, message_ids uuid[])
RETURNS TABLE (message_id uuid, reactions jsonb, reaction_error text) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT m.id, coalesce(active.reactions, '[]'::jsonb), outgoing.delivery_error
  FROM public.whatsapp_messages m
  JOIN public.whatsapp_conversations c ON c.id = m.conversation_id
  LEFT JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object(
      'emoji', r.emoji, 'actor', r.actor, 'reacted_at', r.reacted_at,
      'reactor_phone', CASE WHEN r.actor = 'contact' THEN c.phone ELSE '' END
    ) ORDER BY r.actor, r.reacted_at) AS reactions
    FROM public.whatsapp_active_reactions r
    WHERE r.conversation_id = thread_id AND r.target_wamid = m.meta_message_id
  ) active ON true
  LEFT JOIN LATERAL (
    SELECT r.delivery_error FROM public.whatsapp_reaction_events r
    WHERE r.conversation_id = thread_id AND r.target_wamid = m.meta_message_id
      AND r.actor = 'admin' AND r.delivery_state <> 'pending'
    ORDER BY r.reacted_at DESC, r.id DESC LIMIT 1
  ) outgoing ON true
  WHERE m.conversation_id = thread_id AND m.id = ANY(message_ids);
$$;

REVOKE ALL ON public.whatsapp_active_reactions FROM public, anon, authenticated;
GRANT SELECT ON public.whatsapp_active_reactions TO service_role;
GRANT UPDATE ON public.whatsapp_reaction_events TO service_role;
REVOKE ALL ON FUNCTION public.teflook_whatsapp_refresh_reactions(uuid),
  public.teflook_whatsapp_begin_admin_reaction(uuid, text, text, text),
  public.teflook_whatsapp_finish_admin_reaction(text, text, text, text),
  public.teflook_whatsapp_message_reactions_v2(uuid, uuid[]) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teflook_whatsapp_refresh_reactions(uuid),
  public.teflook_whatsapp_begin_admin_reaction(uuid, text, text, text),
  public.teflook_whatsapp_finish_admin_reaction(text, text, text, text),
  public.teflook_whatsapp_message_reactions_v2(uuid, uuid[]) TO service_role;

SELECT public.teflook_whatsapp_refresh_reactions(id)
FROM (
  SELECT conversation_id AS id FROM public.whatsapp_reaction_events
  UNION SELECT conversation_id FROM public.whatsapp_active_reactions
  UNION SELECT id FROM public.whatsapp_conversations WHERE last_reaction_at IS NOT NULL
) affected;

commit;
