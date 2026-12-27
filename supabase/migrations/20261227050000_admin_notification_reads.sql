BEGIN;

ALTER TABLE IF EXISTS public.admin_notifications ADD COLUMN IF NOT EXISTS read_at timestamptz;

-- Orders and reviews are projected from source records and have per-admin read state.
CREATE TABLE IF NOT EXISTS public.admin_notification_reads (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  notification_id text NOT NULL,
  is_read boolean NOT NULL DEFAULT true CHECK (is_read),
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, notification_id)
);

ALTER TABLE public.admin_notification_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_notification_reads FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.admin_notification_reads TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
