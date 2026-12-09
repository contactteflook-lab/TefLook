-- Apply to the storefront Supabase project after the existing migrations.
begin;

create table if not exists public.ai_bridge_permissions (
  key text primary key check (key in ('orders_cod', 'products_margins', 'traffic_analytics')),
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.ai_bridge_permissions enable row level security;
revoke all on public.ai_bridge_permissions from public, anon, authenticated, service_role;
grant select, insert, update on public.ai_bridge_permissions to service_role;

-- Sharing requires an explicit opt-in. Reapplying the migration preserves saved choices.
insert into public.ai_bridge_permissions (key, enabled)
values ('orders_cod', false), ('products_margins', false), ('traffic_analytics', false)
on conflict (key) do nothing;

-- One database snapshot for permission checks and metrics. Only fixed aggregates leave the database.
create or replace function public.ai_bridge_snapshot()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  snapshot jsonb := '{}'::jsonb;
  metrics jsonb;
  as_of timestamptz := statement_timestamp();
  since_7d timestamptz := as_of - interval '168 hours';
  since_30d timestamptz := as_of - interval '720 hours';
  enabled_keys text[];
begin
  select array(select key from public.ai_bridge_permissions where enabled) into enabled_keys;

  if 'orders_cod' = any(enabled_keys) then
    -- Match the finance dashboard's status groups and delivered-order AOV.
    with counts as (
      select
        case when grouping(created_at >= since_7d) = 1 then 'last_30d' else 'last_7d' end as period,
        count(*) as orders,
        count(*) filter (where status in ('confirmed', 'preparing', 'shipped', 'delivered')) as confirmed,
        count(*) filter (where status in ('shipped', 'delivered', 'returned')) as dispatched,
        count(*) filter (where status = 'delivered') as delivered,
        avg(coalesce(total_amount, total_mad)) filter (where status = 'delivered') as aov
      from public.orders
      where created_at >= since_30d and created_at < as_of and upper(payment_method) = 'COD'
      group by grouping sets ((), (created_at >= since_7d))
      having grouping(created_at >= since_7d) = 1 or created_at >= since_7d
    ), periods(period) as (values ('last_7d'), ('last_30d'))
    select jsonb_object_agg(period, jsonb_build_object(
      'order_count', coalesce(orders, 0),
      'confirmation_pct', coalesce(round(100.0 * confirmed / nullif(orders, 0), 2), 0),
      'delivery_pct', coalesce(round(100.0 * delivered / nullif(dispatched, 0), 2), 0),
      'aov_mad', coalesce(round(aov, 2), 0)
    )) into metrics
    from periods left join counts using (period);

    snapshot := snapshot || jsonb_build_object('orders_cod', metrics);
  end if;

  if 'products_margins' = any(enabled_keys) then
    -- Join to the catalog so checkout-supplied titles and identifiers never enter the output.
    with lines as (
      select
        item->>'productId' as product_id,
        case when item->>'quantity' ~ '^[0-9]{1,9}$' then (item->>'quantity')::numeric end as quantity,
        case when item->>'price' ~ '^[0-9]{1,12}(\.[0-9]{1,6})?$' then (item->>'price')::numeric end as price
      from public.orders o
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(o.items) = 'array' then o.items else '[]'::jsonb end
      ) as items(item)
      where o.created_at >= since_30d and o.created_at < as_of and o.status = 'delivered'
    ), top_products as (
      select
        p.id as product_id,
        p.title,
        p.stock_quantity,
        sum(l.quantity) as units_sold,
        sum(l.price * l.quantity) as revenue,
        sum(p.cost_price * l.quantity) as cogs
      from lines l
      join public.products p on p.id = l.product_id
      where l.quantity > 0 and l.price is not null
      group by p.id, p.title, p.stock_quantity
      order by revenue desc, p.id
      limit 10
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'product_id', product_id,
      'title', title,
      'stock_quantity', stock_quantity,
      'units_sold', units_sold,
      'revenue_mad', round(revenue, 2),
      'gross_margin_mad', round(revenue - cogs, 2),
      'gross_margin_pct', coalesce(round(100.0 * (revenue - cogs) / nullif(revenue, 0), 2), 0)
    ) order by revenue desc, product_id), '[]'::jsonb) into metrics
    from top_products;

    snapshot := snapshot || jsonb_build_object('products_margins', jsonb_build_object(
      'last_30d', jsonb_build_object('top_products', metrics)
    ));
  end if;

  if 'traffic_analytics' = any(enabled_keys) then
    select jsonb_build_object(
      'last_7d', jsonb_build_object(
        'sessions', count(distinct session_id) filter (where created_at >= since_7d),
        'page_views', count(*) filter (where created_at >= since_7d and event_type = 'page_view'),
        'checkout_opens', count(*) filter (where created_at >= since_7d and event_type = 'checkout_open')
      ),
      'last_30d', jsonb_build_object(
        'sessions', count(distinct session_id),
        'page_views', count(*) filter (where event_type = 'page_view'),
        'checkout_opens', count(*) filter (where event_type = 'checkout_open')
      )
    ) into metrics
    from public.analytics_events
    where created_at >= since_30d and created_at < as_of;

    snapshot := snapshot || jsonb_build_object('traffic_analytics', metrics);
  end if;

  return snapshot;
end;
$$;

revoke all on function public.ai_bridge_snapshot() from public, anon, authenticated;
grant execute on function public.ai_bridge_snapshot() to service_role;

commit;
