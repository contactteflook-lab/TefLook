begin;

create table public.finance_center_categories (
  id text primary key,
  name text not null check (length(trim(name)) between 1 and 80),
  name_ar text check (length(trim(name_ar)) between 1 and 80),
  archived boolean not null default false
);

insert into public.finance_center_categories (id, name, name_ar) values
  ('ads', 'Marketing', 'التسويق'),
  ('software', 'Plateforme / hébergement', 'المنصة والاستضافة'),
  ('packaging', 'Emballages', 'التغليف'),
  ('shipping', 'Livraison COD', 'التوصيل والدفع عند الاستلام'),
  ('other', 'Autres charges', 'مصاريف أخرى'),
  ('sales', 'Ventes', 'المبيعات'),
  ('uncategorized', 'Sans catégorie', 'دون فئة');

alter table public.business_expenses
  add column finance_category_id text references public.finance_center_categories(id),
  add column charge_type text not null default 'variable' check (charge_type in ('fixed', 'variable')),
  add column frequency jsonb,
  add constraint business_expenses_frequency_check check (
    (charge_type = 'variable' and frequency is null)
    or (
      charge_type = 'fixed' and frequency is not null and
      coalesce(
        jsonb_typeof(frequency) = 'object'
        and jsonb_typeof(frequency->'value') = 'number'
        and frequency->>'value' ~ '^[1-9][0-9]{0,3}$'
        and frequency->>'unit' in ('day', 'week', 'month', 'year', 'custom')
        and jsonb_typeof(frequency->'description') = 'string'
        and length(trim(frequency->>'description')) between 1 and 500,
        false
      )
    )
  );

create table public.finance_center_revenues (
  id uuid primary key,
  order_id text unique,
  title text not null check (length(trim(title)) between 1 and 180),
  category text not null references public.finance_center_categories(id),
  amount numeric(10, 2) not null check (amount >= 0),
  revenue_date date not null,
  notes text not null default '' check (length(notes) <= 2000)
);

create index finance_center_revenues_date_idx on public.finance_center_revenues (revenue_date);

alter table public.finance_center_categories enable row level security;
alter table public.finance_center_revenues enable row level security;

revoke all on public.finance_center_categories, public.finance_center_revenues from public, anon, authenticated;
grant select, insert, update on public.finance_center_categories to authenticated, service_role;
grant select, insert, update, delete on public.finance_center_revenues to authenticated, service_role;

-- Use the same view/edit permission checks as business_expenses.
do $$
declare
  table_name text;
  can_view text := '(select public.teflook_admin_can(array[''orders'', ''funnel_analytics''], ''view''))';
  can_edit text := can_view || ' and (select public.teflook_admin_can(array[''orders'', ''funnel_analytics''], ''edit''))';
begin
  foreach table_name in array array['finance_center_categories', 'finance_center_revenues']
  loop
    execute format('create policy "Finance read" on public.%I for select to authenticated using (%s)', table_name, can_view);
    execute format('create policy "Finance insert" on public.%I for insert to authenticated with check (%s)', table_name, can_edit);
    execute format('create policy "Finance update" on public.%I for update to authenticated using (%s) with check (%s)',
      table_name, can_edit, can_edit);
  end loop;
  execute format('create policy "Finance delete" on public.finance_center_revenues for delete to authenticated using (%s)', can_edit);
end $$;

-- Read both types in one snapshot using the invoking role's table permissions.
create view public.finance_center_transactions with (security_invoker = true) as
  select id, 'expense'::text as type, title, coalesce(finance_category_id, category) as category,
    amount, expense_date as day, coalesce(notes, '') as notes, charge_type, frequency, null::text as order_id
  from public.business_expenses
  union all
  select id, 'revenue', title, category, amount, revenue_date, notes, null::text, null::jsonb, order_id
  from public.finance_center_revenues;

revoke all on public.finance_center_transactions from public, anon;
grant select on public.finance_center_transactions to authenticated, service_role;

-- Keep category assignments coherent when the legacy expense form changes its category.
create function public.finance_center_sync_legacy_category() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.category <> old.category and new.finance_category_id is not distinct from old.finance_category_id then
    new.finance_category_id := null;
  end if;
  return new;
end;
$$;

create trigger finance_center_sync_legacy_category before update on public.business_expenses
for each row execute function public.finance_center_sync_legacy_category();

-- Save and convert a manual transaction atomically across the existing expense table
-- and the revenue ledger. An order override is unique and leaves orders untouched.
create function public.save_finance_center_transaction(entry jsonb, editing boolean) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  entry_id uuid := (entry->>'id')::uuid;
  linked_order text := entry->>'order_id';
  current_order text;
  current_category text;
  category_archived boolean;
  existing_expense boolean;
  existing_revenue boolean;
  category_id text := entry->>'category';
  legacy_category text := case when category_id in ('ads', 'software', 'packaging', 'shipping', 'other')
    then category_id else 'other' end;
begin
  perform pg_advisory_xact_lock(hashtextextended(entry_id::text, 0));
  select coalesce(finance_category_id, category) into current_category
    from public.business_expenses where id = entry_id for update;
  existing_expense := found;
  if not existing_expense then
    select order_id, category into current_order, current_category from public.finance_center_revenues
      where id = entry_id for update;
    existing_revenue := found;
  else
    existing_revenue := false;
  end if;
  select archived into category_archived from public.finance_center_categories where id = category_id for share;
  if not found or (category_archived and current_category is distinct from category_id) then
    raise exception using errcode = '23514', message = 'Category is unavailable';
  end if;
  if (existing_expense or existing_revenue) and not editing then
    raise exception using errcode = '23505', message = 'Transaction already exists';
  end if;
  if editing and linked_order is null and not (existing_expense or existing_revenue) then
    raise exception using errcode = 'P0002', message = 'Transaction not found';
  end if;
  if ((existing_expense or existing_revenue) and current_order is distinct from linked_order)
    or (linked_order is not null and entry->>'type' <> 'revenue') then
    raise exception using errcode = '23514', message = 'Invalid order link';
  end if;

  if entry->>'type' = 'expense' then
    insert into public.business_expenses
      (id, title, category, finance_category_id, amount, expense_date, notes, charge_type, frequency)
    values
      (entry_id, entry->>'title', legacy_category, category_id, (entry->>'amount')::numeric,
       (entry->>'day')::date, entry->>'notes', entry->>'charge_type', nullif(entry->'frequency', 'null'::jsonb))
    on conflict (id) do update set
      title = excluded.title, category = excluded.category, finance_category_id = excluded.finance_category_id,
      amount = excluded.amount, expense_date = excluded.expense_date, notes = excluded.notes,
      charge_type = excluded.charge_type, frequency = excluded.frequency, updated_at = now();
    delete from public.finance_center_revenues where id = entry_id and order_id is null;
  else
    if linked_order is not null then
      perform 1 from public.orders where id = linked_order and translate(lower(trim(status)), 'é', 'e') in ('delivered', 'livree', 'livre')
        for share;
      if not found then raise exception using errcode = '23514', message = 'Order is not delivered'; end if;
      insert into public.finance_center_revenues (id, order_id, title, category, amount, revenue_date, notes)
      values (entry_id, linked_order, entry->>'title', category_id,
        (entry->>'amount')::numeric, (entry->>'day')::date, entry->>'notes')
      on conflict (order_id) do update set title = excluded.title, category = excluded.category,
        amount = excluded.amount, revenue_date = excluded.revenue_date, notes = excluded.notes;
    else
      insert into public.finance_center_revenues (id, title, category, amount, revenue_date, notes)
      values (entry_id, entry->>'title', category_id, (entry->>'amount')::numeric, (entry->>'day')::date, entry->>'notes')
      on conflict (id) do update set title = excluded.title, category = excluded.category,
        amount = excluded.amount, revenue_date = excluded.revenue_date, notes = excluded.notes;
      delete from public.business_expenses where id = entry_id;
    end if;
  end if;
end;
$$;

revoke all on function public.save_finance_center_transaction(jsonb, boolean) from public, anon;
grant execute on function public.save_finance_center_transaction(jsonb, boolean) to authenticated, service_role;

commit;
