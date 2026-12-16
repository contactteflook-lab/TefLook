-- Apply to teflook-research-lab (Project 2).
begin;

create table if not exists public.hunter_market_workspaces (
  track text not null check (track in ('24h', '7j')),
  country text not null check (country ~ '^[A-Z]{2}$'),
  topic text not null check (topic in ('teflook', 'mixed')),
  market jsonb not null check (jsonb_typeof(market) = 'object'),
  revision integer not null check (revision > 0),
  receipt uuid not null,
  updated_at timestamptz not null default now(),
  primary key (track, country, topic)
);

create table if not exists public.hunter_market_preferences (
  user_id uuid primary key,
  track text not null check (track in ('24h', '7j')),
  country text not null check (country ~ '^[A-Z]{2}$'),
  topic text not null check (topic in ('teflook', 'mixed'))
);

alter table public.hunter_market_workspaces enable row level security;
alter table public.hunter_market_preferences enable row level security;
revoke all on public.hunter_market_workspaces, public.hunter_market_preferences from public, anon, authenticated;
grant select, insert, update on public.hunter_market_workspaces, public.hunter_market_preferences to service_role;

commit;
