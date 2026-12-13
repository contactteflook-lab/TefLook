begin;

-- Reapply after provisioning WhatsApp with supabase/whatsapp_system.sql.
alter table if exists public.whatsapp_messages
  add column if not exists delivery_error text;

alter table public.orders
  add column if not exists checkout_locale text default 'fr' check (checkout_locale in ('fr', 'ar')),
  add column if not exists whatsapp_shipped_sent_at timestamptz;

drop policy if exists "TefLook public WhatsApp shipment defaults" on public.orders;
create policy "TefLook public WhatsApp shipment defaults" on public.orders as restrictive for insert to anon
  with check (whatsapp_shipped_sent_at is null);

-- Match the same Moroccan phone formats as normalizeMoroccanPhone in the application.
create or replace function public.teflook_whatsapp_national_phone(raw_phone text)
returns text language sql immutable strict set search_path = '' as $$
  select regexp_replace(
    regexp_replace(translate(raw_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^0-9]', '', 'g'),
    '^((00212|212)0?|0)', ''
  );
$$;

create index if not exists orders_whatsapp_cod_phone_idx on public.orders
  (public.teflook_whatsapp_national_phone(customer_phone), created_at desc, id desc)
  where upper(payment_method) = 'COD';

create or replace function public.teflook_whatsapp_cod_orders(thread_phone text)
returns table (id text, created_at timestamptz, checkout_locale text, customer_name text, customer_address text)
language sql stable set search_path = '' as $$
  select o.id, o.created_at, o.checkout_locale, o.customer_name, o.customer_address
  from public.orders o
  where thread_phone ~ '^212[5-8][0-9]{8}$' and upper(o.payment_method) = 'COD'
    and public.teflook_whatsapp_national_phone(o.customer_phone) = substring(thread_phone from 4)
  order by o.created_at desc, o.id desc;
$$;

revoke all on function public.teflook_whatsapp_cod_orders(text) from public, anon, authenticated;
grant execute on function public.teflook_whatsapp_cod_orders(text) to service_role;

commit;
