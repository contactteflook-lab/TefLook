-- Apply to teflook-research-lab (Project 2).
ALTER TABLE public.hunter_market_workspaces
  ADD COLUMN IF NOT EXISTS research_details jsonb NULL;
