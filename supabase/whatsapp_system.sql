begin;

alter table public.orders
  add column if not exists checkout_locale text default 'fr' check (checkout_locale in ('fr', 'ar')),
  add column if not exists whatsapp_status text default 'pending' check (whatsapp_status in (
    'pending', 'sent_fr', 'sent_ar', 'reminder_sent', 'awaiting_modification',
    'awaiting_reconfirm', 'confirmed_wa', 'cancelled_wa', 'no_whatsapp', 'needs_call', 'failed'
  )),
  add column if not exists whatsapp_first_sent_at timestamptz,
  add column if not exists whatsapp_reminder_sent_at timestamptz,
  add column if not exists whatsapp_responded_at timestamptz,
  add column if not exists needs_call_notified_at timestamptz,
  add column if not exists was_modified_by_customer boolean not null default false,
  add column if not exists original_checkout_json jsonb,
  add column if not exists modified_fields_json jsonb,
  add column if not exists whatsapp_reconfirm_token uuid,
  add column if not exists whatsapp_reconfirm_message_id text,
  add column if not exists whatsapp_shipment_number integer not null default 0,
  add column if not exists whatsapp_queued_at timestamptz;

create table if not exists public.whatsapp_conversations (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique,
  order_id text references public.orders(id) on delete set null,
  locale text not null default 'fr' check (locale in ('fr', 'ar')),
  mode text not null default 'bot' check (mode in ('bot', 'human')),
  pending_action text not null default 'none' check (pending_action in ('none', 'modifying_order')),
  pending_order_id text references public.orders(id) on delete set null,
  last_message_at timestamptz not null default now(),
  last_inbound_at timestamptz,
  inbound_revision bigint not null default 0,
  unread_count integer not null default 0 check (unread_count >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.whatsapp_conversations(id) on delete cascade,
  direction text not null check (direction in ('inbound', 'outbound')),
  sender_type text not null check (sender_type in ('customer', 'bot', 'admin', 'template')),
  body text not null,
  created_at timestamptz not null default now(),
  meta_message_id text unique,
  event_key text unique,
  processed_at timestamptz,
  processing_until timestamptz,
  delivery_state text check (delivery_state in ('sending', 'accepted', 'failed'))
);

create table if not exists public.admin_notifications (
  id uuid primary key default gen_random_uuid(),
  type text not null,
  order_id text references public.orders(id) on delete set null,
  phone text,
  title text not null,
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  conversation_id uuid references public.whatsapp_conversations(id) on delete set null
);

alter table public.admin_notifications add column if not exists read_at timestamptz;

alter table public.whatsapp_messages
  add column if not exists persona_source text check (persona_source in ('text', 'audio', 'audio_unavailable', 'other')),
  add column if not exists persona_analyzed_at timestamptz;

create index if not exists orders_whatsapp_due_idx on public.orders(whatsapp_status, whatsapp_first_sent_at)
  where status = 'pending' and whatsapp_responded_at is null;
create index if not exists orders_whatsapp_queue_idx on public.orders(whatsapp_queued_at)
  where status = 'pending' and whatsapp_status = 'pending' and whatsapp_queued_at is not null;
create index if not exists whatsapp_conversations_recent_idx on public.whatsapp_conversations(last_message_at desc);
create index if not exists whatsapp_messages_thread_idx on public.whatsapp_messages(conversation_id, created_at desc);
create index if not exists admin_notifications_whatsapp_idx on public.admin_notifications(is_read, created_at desc);

alter table public.whatsapp_conversations enable row level security;
alter table public.whatsapp_messages enable row level security;
alter table public.admin_notifications enable row level security;
revoke all on public.whatsapp_conversations, public.whatsapp_messages, public.admin_notifications from anon, authenticated, public;
grant select, insert, update, delete on public.whatsapp_conversations, public.whatsapp_messages, public.admin_notifications to service_role;

-- Keep the public storefront's checkout insert policy while protecting workflow metadata.
drop policy if exists "TefLook public WhatsApp workflow defaults" on public.orders;
create policy "TefLook public WhatsApp workflow defaults" on public.orders as restrictive for insert to anon
  with check (
    whatsapp_status = 'pending' and whatsapp_first_sent_at is null and whatsapp_reminder_sent_at is null
    and whatsapp_responded_at is null and needs_call_notified_at is null and not was_modified_by_customer
    and original_checkout_json is null and modified_fields_json is null
    and whatsapp_reconfirm_token is null and whatsapp_reconfirm_message_id is null
    and whatsapp_shipment_number = 0 and whatsapp_queued_at is null
  );

create or replace function public.teflook_whatsapp_due(dispatch_kind text, earliest timestamptz, latest timestamptz)
returns setof public.orders language sql stable set search_path = '' as $$
  select o.* from public.orders o
  where o.status = 'pending' and o.whatsapp_responded_at is null
    and (
      (dispatch_kind = 'confirmation' and o.whatsapp_status = 'pending'
        and o.whatsapp_queued_at > earliest and o.whatsapp_queued_at <= latest)
      or
      (dispatch_kind = 'reminder' and o.whatsapp_status in ('sent_fr', 'sent_ar') and o.whatsapp_reminder_sent_at is null
        and o.whatsapp_first_sent_at > earliest and o.whatsapp_first_sent_at <= latest)
    )
    and not exists (
      select 1 from public.whatsapp_messages m where m.event_key = dispatch_kind || ':' || o.id
    )
  order by case when dispatch_kind = 'confirmation' then o.whatsapp_queued_at else o.whatsapp_first_sent_at end
  limit 25;
$$;
revoke all on function public.teflook_whatsapp_due(text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.teflook_whatsapp_due(text, timestamptz, timestamptz) to service_role;

create or replace function public.teflook_whatsapp_handoff(thread_id uuid)
returns boolean language plpgsql set search_path = '' as $$
declare
  thread public.whatsapp_conversations%rowtype;
begin
  update public.whatsapp_conversations set mode = 'human'
  where id = thread_id and mode = 'bot' returning * into thread;
  if not found then return false; end if;
  insert into public.admin_notifications(type, order_id, phone, title, message, conversation_id)
  values ('whatsapp_handoff', coalesce(thread.pending_order_id, thread.order_id), thread.phone,
    'Un client WhatsApp attend un conseiller', 'Ouvrez la conversation pour prendre le relais.', thread.id);
  return true;
end;
$$;
revoke all on function public.teflook_whatsapp_handoff(uuid) from public, anon, authenticated;
grant execute on function public.teflook_whatsapp_handoff(uuid) to service_role;

create or replace function public.teflook_whatsapp_message_activity()
returns trigger language plpgsql set search_path = '' as $$
begin
  update public.whatsapp_conversations
  set last_message_at = greatest(last_message_at, new.created_at),
      last_inbound_at = case when new.direction = 'inbound'
        then greatest(last_inbound_at, new.created_at) else last_inbound_at end,
      inbound_revision = inbound_revision + case when new.direction = 'inbound' then 1 else 0 end,
      unread_count = unread_count + case when new.direction = 'inbound' then 1 else 0 end
  where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists teflook_whatsapp_message_activity on public.whatsapp_messages;
create trigger teflook_whatsapp_message_activity after insert on public.whatsapp_messages
  for each row execute function public.teflook_whatsapp_message_activity();

-- Inventory changes and call/cancellation alerts commit with the order transition.
create or replace function public.teflook_whatsapp_order_transition()
returns trigger language plpgsql set search_path = '' as $$
declare
  item_delta record;
  prior_items jsonb := old.items;
  next_items jsonb := new.items;
  alert_title text;
  alert_message text;
begin
  if new.status = 'shipped' and old.status is distinct from new.status then
    new.whatsapp_shipment_number := old.whatsapp_shipment_number + 1;
  end if;
  if old.whatsapp_status in ('awaiting_modification', 'awaiting_reconfirm')
      and old.status = 'pending' and new.status in ('confirmed', 'preparing', 'shipped', 'delivered')
      and new.whatsapp_status is distinct from 'confirmed_wa' then
    raise exception 'La commande attend la confirmation du client sur WhatsApp.';
  end if;
  if new.whatsapp_status is not distinct from old.whatsapp_status then return new; end if;

  if new.whatsapp_status = 'cancelled_wa' then
    next_items := '[]'::jsonb;
    alert_title := 'Commande annulée sur WhatsApp';
    alert_message := 'Le client a annulé la commande.';
  elsif new.whatsapp_status = 'no_whatsapp' then
    alert_title := 'Pas de WhatsApp — Appeler immédiatement';
    alert_message := 'Le message de confirmation WhatsApp est non distribuable.';
  elsif new.whatsapp_status = 'needs_call' then
    alert_title := 'Commande à appeler — 2h30 sans réponse';
    alert_message := 'Aucune réponse à la demande de confirmation WhatsApp.';
  elsif new.whatsapp_status = 'failed' then
    alert_title := 'Échec WhatsApp — Vérifier la commande';
    alert_message := 'L’envoi du message de confirmation a échoué.';
  end if;

  if new.whatsapp_status in ('cancelled_wa', 'awaiting_reconfirm')
      and old.custom_fields->>'__stock_deducted' = 'true'
      and next_items is distinct from prior_items then
    for item_delta in
      with lines as (
        select value as line, 1 as direction from jsonb_array_elements(prior_items)
        union all
        select value, -1 from jsonb_array_elements(next_items)
      ), inventory as (
        select coalesce(line->>'productId', line->>'id') as product_id,
               (line->>'quantity')::integer * direction as quantity
        from lines
        where coalesce(line->>'isBundle', 'false') <> 'true' and coalesce(line->>'bundleId', '') = ''
          and coalesce(line->>'productId', line->>'id', '') not like 'bundle:%'
        union all
        select coalesce(component->>'productId', component->>'product_id'),
               (line->>'quantity')::integer * (component->>'quantity')::integer * direction
        from lines
        cross join lateral jsonb_array_elements(coalesce(line->'bundleComponents', '[]'::jsonb)) as component
        where line->>'isBundle' = 'true' or coalesce(line->>'bundleId', '') <> ''
          or coalesce(line->>'productId', line->>'id', '') like 'bundle:%'
      )
      select product_id, sum(quantity)::integer as quantity
      from inventory group by product_id having sum(quantity) <> 0
      order by 1
    loop
      update public.products
      set stock_quantity = stock_quantity + item_delta.quantity,
          in_stock = stock_quantity + item_delta.quantity > 0
      where id::text = item_delta.product_id and stock_quantity + item_delta.quantity >= 0;
      if not found and item_delta.quantity < 0 then
        raise exception 'Insufficient stock for WhatsApp order change' using errcode = '23514';
      end if;
    end loop;
    if new.whatsapp_status = 'cancelled_wa' then
      new.custom_fields := new.custom_fields || '{"__stock_deducted":false}'::jsonb;
    end if;
  end if;

  if alert_title is not null then
    insert into public.admin_notifications(type, order_id, phone, title, message)
    values (new.whatsapp_status, new.id, new.customer_phone, alert_title, alert_message);
  end if;
  return new;
end;
$$;

drop trigger if exists teflook_whatsapp_order_transition on public.orders;
create trigger teflook_whatsapp_order_transition before update of whatsapp_status, status on public.orders
  for each row execute function public.teflook_whatsapp_order_transition();

commit;
