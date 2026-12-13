begin;

-- WhatsApp is provisioned separately by supabase/whatsapp_system.sql.
-- For new installations, reapply this migration after provisioning WhatsApp.
do $$
begin
  if to_regclass('public.whatsapp_conversations') is null then
    return;
  end if;

  alter table public.whatsapp_conversations
    add column if not exists ai_contact_name text check (char_length(ai_contact_name) between 1 and 120),
    add column if not exists ai_name_confidence numeric(3,2) check (ai_name_confidence between 0 and 1),
    add column if not exists manual_contact_name text check (char_length(manual_contact_name) between 1 and 120),
    add column if not exists situation text check (situation in (
      'Nouvelle demande', 'En attente client', 'Intervention humaine', 'Objection / Hésitation',
      'Confirmé', 'Annulé / Problème', 'SAV'
    )),
    add column if not exists funnel_stage text check (funnel_stage in (
      'Découverte', 'Qualification', 'Décision / Objection', 'Commande Confirmée', 'Expédiée / Livrée', 'Rétention'
    )),
    add column if not exists matched_persona_id uuid references public.customer_personas(id) on delete set null,
    add column if not exists matched_persona_type text check (char_length(matched_persona_type) between 1 and 100),
    add column if not exists matched_priority_tier smallint check (matched_priority_tier between 1 and 4),
    add column if not exists inbox_analysis_revision bigint not null default 0;

  alter table public.whatsapp_conversations enable row level security;
  revoke all on public.whatsapp_conversations from public, anon, authenticated;
  grant select, insert, update, delete on public.whatsapp_conversations to service_role;

  create index if not exists whatsapp_conversations_situation_idx
    on public.whatsapp_conversations (situation, last_message_at desc);
  create index if not exists whatsapp_conversations_funnel_idx
    on public.whatsapp_conversations (funnel_stage, last_message_at desc);
  create index if not exists whatsapp_conversations_persona_type_idx
    on public.whatsapp_conversations (matched_persona_type, last_message_at desc);
  create index if not exists whatsapp_conversations_persona_id_idx
    on public.whatsapp_conversations (matched_persona_id) where matched_persona_id is not null;
end;
$$;

create or replace function public.teflook_whatsapp_persona_types()
returns text[] language plpgsql stable security invoker set search_path = '' as $$
begin
  return array(
    select distinct matched_persona_type
    from public.whatsapp_conversations
    where matched_persona_type is not null
    order by matched_persona_type
  );
end;
$$;
revoke all on function public.teflook_whatsapp_persona_types() from public, anon, authenticated;
grant execute on function public.teflook_whatsapp_persona_types() to service_role;

commit;
