-- Apply on Supabase Research only.
begin;

do $$
begin
  if to_regclass('public.orders') is not null and to_regclass('public.products') is not null then
    raise exception 'Apply Market Lab Module 2 on Supabase Research only';
  end if;
end;
$$;

create table public.market_lab_runs (
  id uuid primary key default gen_random_uuid(),
  section text not null check (section in ('china','spy','temu','traffic','verifier','persona','sourcing')),
  query text not null,
  trigger text not null check (trigger in ('manual','scheduled','instagram')),
  schedule_slot timestamptz,
  status text not null default 'running' check (status in ('running','completed','partial','failed')),
  inserted integer not null default 0,
  details jsonb not null default '[]',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (section, schedule_slot)
);
create unique index market_lab_running_section on public.market_lab_runs(section)
  where status = 'running' and trigger <> 'instagram';
create index market_lab_runs_history on public.market_lab_runs(section, started_at desc);

create table public.market_lab_records (
  id uuid primary key default gen_random_uuid(),
  section text not null check (section in ('china','spy','temu','traffic','verifier','persona','sourcing')),
  fingerprint text not null,
  record jsonb not null check (jsonb_typeof(record) = 'object'),
  analysis jsonb,
  run_id uuid references public.market_lab_runs(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (section, fingerprint)
);
create index market_lab_records_section on public.market_lab_records(section, id);
create index market_lab_pending_analysis on public.market_lab_records(updated_at desc) where analysis is null;
create index market_lab_ig_subject on public.market_lab_records ((record->'signals'->>'subject'))
  where section = 'persona';

create table public.market_lab_connectors (
  id text primary key,
  endpoint text not null,
  enabled boolean not null default true
);
create table public.market_lab_cache (
  key text primary key,
  records jsonb not null,
  expires_at timestamptz not null
);
create index market_lab_cache_expiry on public.market_lab_cache(expires_at);
create table public.market_lab_rate_limits (
  key text primary key,
  next_at timestamptz not null
);
create index market_lab_rate_limits_expiry on public.market_lab_rate_limits(next_at);
create table public.market_lab_ingestion_tokens (
  digest text primary key,
  created_by uuid not null unique,
  expires_at timestamptz not null
);

alter table public.market_lab_runs enable row level security;
alter table public.market_lab_records enable row level security;
alter table public.market_lab_connectors enable row level security;
alter table public.market_lab_cache enable row level security;
alter table public.market_lab_rate_limits enable row level security;
alter table public.market_lab_ingestion_tokens enable row level security;
revoke all on public.market_lab_runs, public.market_lab_records, public.market_lab_connectors,
  public.market_lab_cache, public.market_lab_rate_limits, public.market_lab_ingestion_tokens from public, anon, authenticated;
grant select, insert, update, delete on public.market_lab_runs, public.market_lab_records, public.market_lab_connectors,
  public.market_lab_cache, public.market_lab_rate_limits, public.market_lab_ingestion_tokens to service_role;

create function public.market_lab_begin_run(
  p_section text, p_query text, p_trigger text, p_slot timestamptz
) returns uuid language plpgsql set search_path = '' as $$
declare new_id uuid;
begin
  update public.market_lab_runs
    set status = 'failed', finished_at = now(),
        details = '[{"source":"Scan","state":"error","code":"expired"}]'::jsonb
    where section = p_section and status = 'running' and started_at < now() - interval '5 minutes';

  insert into public.market_lab_runs(section, query, trigger, schedule_slot)
    values (p_section, p_query, p_trigger, p_slot)
    on conflict do nothing returning id into new_id;
  return new_id;
end;
$$;

create function public.market_lab_claim(p_key text, p_seconds integer)
returns boolean language plpgsql set search_path = '' as $$
declare claimed text;
begin
  insert into public.market_lab_rate_limits(key, next_at)
    values (p_key, now() + make_interval(secs => p_seconds))
    on conflict (key) do update set next_at = excluded.next_at
    where public.market_lab_rate_limits.next_at <= now()
    returning key into claimed;
  return claimed is not null;
end;
$$;

create function public.market_lab_finish_run(
  p_id uuid, p_status text, p_details jsonb, p_records jsonb
) returns integer language plpgsql set search_path = '' as $$
declare saved_count integer;
declare run_section text;
begin
  select section into run_section from public.market_lab_runs
    where id = p_id and status = 'running' for update;
  if not found then raise sqlstate 'PT409'; end if;

  insert into public.market_lab_records(section, fingerprint, record, run_id)
    select run_section, entry.fingerprint, entry.record, p_id
    from jsonb_to_recordset(p_records) as entry(fingerprint text, record jsonb)
    on conflict (section, fingerprint) do nothing;
  get diagnostics saved_count = row_count;

  update public.market_lab_runs
    set status = p_status, details = p_details, inserted = saved_count, finished_at = now()
    where id = p_id;
  return saved_count;
end;
$$;

revoke execute on function public.market_lab_begin_run(text,text,text,timestamptz),
  public.market_lab_claim(text,integer), public.market_lab_finish_run(uuid,text,jsonb,jsonb)
  from public, anon, authenticated;
grant execute on function public.market_lab_begin_run(text,text,text,timestamptz),
  public.market_lab_claim(text,integer), public.market_lab_finish_run(uuid,text,jsonb,jsonb) to service_role;

commit;
