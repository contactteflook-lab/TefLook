begin;

create function public.teflook_cod_mobile(value text)
returns text language sql immutable strict set search_path = '' as $$
  with cleaned as (
    select regexp_replace(translate(btrim(value), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
                          '[[:space:]().-]', '', 'g') as phone
  ), national as (
    select substring(phone from '(?:^0|^\+212|^00212|^212)([67][0-9]{8})$') as phone from cleaned
  )
  select case when phone !~ '([0-9])\1{7}$' then '212' || phone end from national;
$$;

alter table public.orders
  add column risk_level text not null default 'medium' check (risk_level in ('low', 'medium', 'high')),
  add column confirmation_status text not null default 'needs_review'
    check (confirmation_status in ('pending', 'confirmed', 'needs_review')),
  add column cod_confirmation_message_id text;

update public.orders set confirmation_status = 'confirmed'
where status in ('confirmed', 'preparing', 'shipped', 'delivered', 'returned');

create index orders_cod_mobile_created_idx on public.orders
  (public.teflook_cod_mobile(customer_phone), created_at desc, id desc);
create unique index orders_cod_confirmation_message_idx on public.orders (cod_confirmation_message_id)
  where cod_confirmation_message_id is not null;

create function public.teflook_score_cod_order()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  mobile text := public.teflook_cod_mobile(new.customer_phone);
  address text := lower(btrim(new.customer_address));
  city text := lower(btrim(new.customer_city));
  recent boolean := false;
begin
  if mobile is not null then
    -- Serialize check and insert for concurrent checkouts using the same phone.
    perform pg_advisory_xact_lock(hashtextextended(mobile, 0));
    select exists (
      select 1 from public.orders o
      where public.teflook_cod_mobile(o.customer_phone) = mobile
        and o.created_at >= clock_timestamp() - interval '10 minutes'
    ) into recent;
  end if;

  new.risk_level := case
    when mobile is null or recent then 'high'
    when city !~ '[[:alpha:]]' or city in ('test', 'n/a', 'aucune', 'inconnue')
      or char_length(regexp_replace(address, '[^[:alnum:]]', '', 'g')) < 6
      or address !~ '[[:alpha:]]' or address ~ '^(test|adresse|address|n/?a|aucune|inconnue|xxx+)[[:space:]0-9.-]*$'
      then 'medium'
    else 'low'
  end;
  new.cod_confirmation_message_id := null;
  new.confirmation_status := case
    when new.status in ('confirmed', 'preparing', 'shipped', 'delivered', 'returned') then 'confirmed'
    when new.risk_level = 'low' then 'pending'
    else 'needs_review'
  end;
  return new;
end;
$$;

create trigger teflook_score_cod_order before insert on public.orders
for each row execute function public.teflook_score_cod_order();

create function public.teflook_sync_cod_confirmation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status in ('confirmed', 'preparing', 'shipped', 'delivered') then
    new.confirmation_status := 'confirmed';
  elsif new.status = 'pending' and old.status is distinct from new.status then
    new.confirmation_status := case when new.risk_level = 'low' then 'pending' else 'needs_review' end;
  end if;
  return new;
end;
$$;

create trigger teflook_sync_cod_confirmation before update of status on public.orders
for each row execute function public.teflook_sync_cod_confirmation();

create function public.teflook_confirm_cod_whatsapp(
  sender_phone text, order_ref text, inbound_id text, received_at timestamptz
)
returns text language plpgsql set search_path = '' as $$
declare
  target public.orders%rowtype;
  confirmed_ref text;
begin
  if public.teflook_cod_mobile(sender_phone) is distinct from sender_phone then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(sender_phone, 0));

  -- A delivery retry must acknowledge the same order, even if another is pending.
  select o.id into confirmed_ref from public.orders o
  where o.cod_confirmation_message_id = inbound_id;
  if found then return confirmed_ref; end if;

  select o.* into target from public.orders o
  where public.teflook_cod_mobile(o.customer_phone) = sender_phone
    and o.created_at < date_trunc('second', received_at) + interval '1 second'
    and (order_ref is null or o.id = order_ref)
    and ((o.status = 'pending' and o.confirmation_status in ('pending', 'needs_review'))
      or (order_ref is not null and o.status in ('confirmed', 'preparing', 'shipped', 'delivered')))
  order by o.created_at desc, o.id desc limit 1 for update;

  if not found then return null; end if;
  if target.status <> 'pending' then return target.id; end if;
  if target.whatsapp_status in ('awaiting_modification', 'awaiting_reconfirm') then return null; end if;

  update public.orders set status = 'confirmed', confirmation_status = 'confirmed',
    whatsapp_status = 'confirmed_wa', whatsapp_responded_at = received_at,
    cod_confirmation_message_id = inbound_id
  where id = target.id returning id into confirmed_ref;
  return confirmed_ref;
end;
$$;

revoke all on function public.teflook_confirm_cod_whatsapp(text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.teflook_confirm_cod_whatsapp(text, text, text, timestamptz) to service_role;

commit;
