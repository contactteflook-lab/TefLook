-- Apply to teflook-research-lab (Project 2).
begin;

create table public.hunter_market_folders (
  id uuid primary key,
  name text not null check (char_length(btrim(name)) between 1 and 160)
);

create table public.hunter_market_sessions (
  id uuid primary key,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  track text not null check (track in ('24h', '7j')),
  country text not null check (country ~ '^[A-Z]{2}$'),
  topic text not null check (topic in ('teflook', 'mixed')),
  folder_id uuid references public.hunter_market_folders(id) on delete set null,
  market jsonb not null check (jsonb_typeof(market) = 'object'),
  research_details jsonb check (research_details is null or jsonb_typeof(research_details) = 'object'),
  revision integer not null default 1 check (revision > 0),
  receipt uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create index hunter_market_sessions_folder_idx on public.hunter_market_sessions(folder_id);

create function public.hunter_market_session_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger hunter_market_session_touch before update on public.hunter_market_sessions
for each row execute function public.hunter_market_session_touch();

alter table public.hunter_market_folders enable row level security;
alter table public.hunter_market_sessions enable row level security;
revoke all on public.hunter_market_folders, public.hunter_market_sessions from public, anon, authenticated;
grant select, insert, update, delete on public.hunter_market_folders, public.hunter_market_sessions to service_role;

commit;
