ALTER TABLE public.whatsapp_messages
  ADD COLUMN IF NOT EXISTS audio_metadata jsonb;
