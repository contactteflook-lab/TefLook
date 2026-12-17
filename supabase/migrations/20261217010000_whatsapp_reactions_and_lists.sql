-- WhatsApp Reactions & Custom Colored Lists for Inbox
begin;

ALTER TABLE public.whatsapp_messages
  ADD COLUMN IF NOT EXISTS reactions jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS reaction_emoji text,
  ADD COLUMN IF NOT EXISTS reaction_target_wamid text;

ALTER TABLE public.whatsapp_conversations
  ADD COLUMN IF NOT EXISTS last_reaction_preview text,
  ADD COLUMN IF NOT EXISTS last_reaction_at timestamptz,
  ADD COLUMN IF NOT EXISTS reaction_revision bigint NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.whatsapp_custom_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  color text NOT NULL DEFAULT '#2A7B7B' CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.whatsapp_conversation_lists (
  conversation_id uuid NOT NULL REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  list_id uuid NOT NULL REFERENCES public.whatsapp_custom_lists(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, list_id)
);

CREATE INDEX IF NOT EXISTS idx_wa_conv_lists_list_id
  ON public.whatsapp_conversation_lists (list_id, conversation_id);

ALTER TABLE public.whatsapp_custom_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_conversation_lists ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Service role and authenticated full access on whatsapp_custom_lists"
  ON public.whatsapp_custom_lists;
DROP POLICY IF EXISTS "Service role and authenticated full access on whatsapp_conversation_lists"
  ON public.whatsapp_conversation_lists;

REVOKE ALL ON public.whatsapp_custom_lists, public.whatsapp_conversation_lists FROM public, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.whatsapp_custom_lists, public.whatsapp_conversation_lists TO service_role;

-- Keep the original event ID for deduplication and the target WAMID so events
-- remain attachable even when the target message's delivery status arrives late.
CREATE TABLE IF NOT EXISTS public.whatsapp_reaction_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  event_wamid text NOT NULL UNIQUE,
  target_wamid text NOT NULL,
  emoji text,
  reacted_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wa_reactions_target
  ON public.whatsapp_reaction_events (conversation_id, target_wamid, reacted_at DESC, id DESC);

ALTER TABLE public.whatsapp_reaction_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_reaction_events FROM public, anon, authenticated;
GRANT SELECT, INSERT ON public.whatsapp_reaction_events TO service_role;
GRANT USAGE ON SEQUENCE public.whatsapp_reaction_events_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.teflook_whatsapp_apply_reaction(
  thread_id uuid, event_wamid text, target_wamid text, reaction_emoji text, received_at timestamptz
) RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  preview_emoji text;
  preview_at timestamptz;
BEGIN
  -- A WhatsApp conversation has one customer. Serialize their reactions so the
  -- preview is computed from committed events, including concurrent removals.
  PERFORM 1 FROM public.whatsapp_conversations WHERE id = thread_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  INSERT INTO public.whatsapp_reaction_events (conversation_id, event_wamid, target_wamid, emoji, reacted_at)
  VALUES (thread_id, event_wamid, target_wamid, nullif(reaction_emoji, ''), received_at)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT latest.emoji, latest.reacted_at INTO preview_emoji, preview_at
  FROM (
    SELECT DISTINCT ON (r.target_wamid) r.emoji, r.reacted_at, r.id
    FROM public.whatsapp_reaction_events r
    WHERE r.conversation_id = thread_id
    ORDER BY r.target_wamid, r.reacted_at DESC, r.id DESC
  ) latest
  WHERE latest.emoji IS NOT NULL
  ORDER BY latest.reacted_at DESC, latest.id DESC
  LIMIT 1;

  UPDATE public.whatsapp_conversations c
  SET last_reaction_preview = CASE WHEN preview_emoji IS NOT NULL THEN 'A réagi ' || preview_emoji END,
      last_reaction_at = preview_at,
      reaction_revision = c.reaction_revision + 1,
      last_message_at = CASE WHEN c.last_message_at = c.last_reaction_at THEN greatest(
        c.created_at, preview_at,
        (SELECT max(m.created_at) FROM public.whatsapp_messages m WHERE m.conversation_id = thread_id)
      ) ELSE greatest(c.last_message_at, preview_at) END
  WHERE c.id = thread_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.teflook_whatsapp_message_reactions(thread_id uuid, message_ids uuid[])
RETURNS TABLE (message_id uuid, reactions jsonb) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT m.id, CASE
    WHEN latest.id IS NULL THEN m.reactions
    WHEN latest.emoji IS NULL THEN '[]'::jsonb
    ELSE jsonb_build_array(jsonb_build_object(
      'emoji', latest.emoji, 'reactor_phone', c.phone, 'reacted_at', latest.reacted_at
    ))
  END
  FROM public.whatsapp_messages m
  JOIN public.whatsapp_conversations c ON c.id = m.conversation_id
  LEFT JOIN LATERAL (
    SELECT r.id, r.emoji, r.reacted_at
    FROM public.whatsapp_reaction_events r
    WHERE r.conversation_id = m.conversation_id AND r.target_wamid = m.meta_message_id
    ORDER BY r.reacted_at DESC, r.id DESC
    LIMIT 1
  ) latest ON true
  WHERE m.conversation_id = thread_id AND m.id = ANY(message_ids);
$$;

REVOKE ALL ON FUNCTION public.teflook_whatsapp_apply_reaction(uuid, text, text, text, timestamptz),
  public.teflook_whatsapp_message_reactions(uuid, uuid[]) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.teflook_whatsapp_apply_reaction(uuid, text, text, text, timestamptz),
  public.teflook_whatsapp_message_reactions(uuid, uuid[]) TO service_role;

commit;
