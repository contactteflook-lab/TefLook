BEGIN;

CREATE TABLE IF NOT EXISTS public.admin_ai_chat_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  title text NOT NULL,
  preview text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS admin_ai_chat_sessions_owner_updated_idx
  ON public.admin_ai_chat_sessions (owner_id, updated_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS public.admin_ai_chat_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES public.admin_ai_chat_sessions (id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL CHECK (btrim(content) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, request_id, role)
);

CREATE INDEX IF NOT EXISTS admin_ai_chat_messages_session_order_idx
  ON public.admin_ai_chat_messages (session_id, id);

-- Chat history is accessed through the server, which verifies the admin and
-- scopes every request to their auth user ID. RLS defaults to denying client access.
ALTER TABLE public.admin_ai_chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_ai_chat_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.admin_ai_chat_sessions, public.admin_ai_chat_messages
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.admin_ai_chat_messages_id_seq
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_ai_chat_sessions TO service_role;
GRANT SELECT, INSERT ON public.admin_ai_chat_messages TO service_role;
GRANT USAGE ON SEQUENCE public.admin_ai_chat_messages_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.save_admin_ai_chat_turn(
  p_owner_id uuid,
  p_session_id uuid,
  p_request_id uuid,
  p_last_message_id bigint,
  p_question text,
  p_reply text
)
RETURNS SETOF public.admin_ai_chat_messages
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  chat_id uuid := coalesce(p_session_id, p_request_id);
  last_message_id bigint;
BEGIN
  IF p_session_id IS NULL THEN
    INSERT INTO public.admin_ai_chat_sessions (id, owner_id, title, preview)
    VALUES (chat_id, p_owner_id, left(p_question, 80), left(p_reply, 160))
    ON CONFLICT (id) DO NOTHING;
  END IF;

  -- Serialize writes for the same conversation and prevent a concurrent delete
  -- from removing the session midway through a save.
  PERFORM id FROM public.admin_ai_chat_sessions
    WHERE id = chat_id AND owner_id = p_owner_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE SQLSTATE 'PT404' USING MESSAGE = 'Conversation introuvable.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.admin_ai_chat_messages
    WHERE session_id = chat_id AND request_id = p_request_id
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.admin_ai_chat_messages
      WHERE session_id = chat_id AND request_id = p_request_id
        AND role = 'user' AND content = p_question
    ) THEN
      RAISE SQLSTATE 'PT409' USING MESSAGE = 'Cette requête a déjà été utilisée.';
    END IF;
  ELSE
    SELECT id INTO last_message_id FROM public.admin_ai_chat_messages
      WHERE session_id = chat_id ORDER BY id DESC LIMIT 1;
    IF last_message_id IS DISTINCT FROM p_last_message_id THEN
      RAISE SQLSTATE 'PT409' USING MESSAGE = 'La conversation a changé. Rouvrez-la puis réessayez.';
    END IF;

    INSERT INTO public.admin_ai_chat_messages (session_id, request_id, role, content)
    VALUES (chat_id, p_request_id, 'user', p_question),
           (chat_id, p_request_id, 'assistant', p_reply);

    UPDATE public.admin_ai_chat_sessions SET
      preview = left(p_reply, 160),
      updated_at = clock_timestamp()
    WHERE id = chat_id AND owner_id = p_owner_id;
  END IF;

  RETURN QUERY SELECT *
    FROM public.admin_ai_chat_messages
    WHERE session_id = chat_id AND request_id = p_request_id
    ORDER BY id;
END;
$$;

REVOKE ALL ON FUNCTION public.save_admin_ai_chat_turn(uuid, uuid, uuid, bigint, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_admin_ai_chat_turn(uuid, uuid, uuid, bigint, text, text)
  TO service_role;

COMMIT;
