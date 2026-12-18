CREATE INDEX IF NOT EXISTS whatsapp_messages_history_idx
  ON public.whatsapp_messages (conversation_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS whatsapp_messages_inbound_audio_media_idx
  ON public.whatsapp_messages ((audio_metadata ->> 'media_id'))
  WHERE direction = 'inbound' AND (audio_metadata ->> 'media_id') IS NOT NULL;
