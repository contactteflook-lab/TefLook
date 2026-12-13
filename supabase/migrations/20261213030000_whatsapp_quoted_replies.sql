begin;

-- Reapply after provisioning WhatsApp with supabase/whatsapp_system.sql.
alter table if exists public.whatsapp_messages
  add column if not exists reply_to_message_id uuid references public.whatsapp_messages(id) on delete set null,
  add column if not exists reply_to_wamid text,
  add column if not exists reply_to_preview text;

do $$
begin
  if to_regclass('public.whatsapp_messages') is not null then
    create index if not exists whatsapp_messages_reply_to_idx
      on public.whatsapp_messages (reply_to_message_id) where reply_to_message_id is not null;
  end if;
end;
$$;

commit;
