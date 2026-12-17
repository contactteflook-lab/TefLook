begin;

CREATE TABLE IF NOT EXISTS public.whatsapp_inbox_filter_colors (
  chip_key text PRIMARY KEY CHECK (chip_key IN ('all', 'unread', 'to_confirm', 'confirmed')),
  color text NOT NULL CHECK (color ~ '^#[0-9A-Fa-f]{6}$')
);

ALTER TABLE public.whatsapp_inbox_filter_colors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_inbox_filter_colors FROM public, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.whatsapp_inbox_filter_colors TO service_role;

commit;
