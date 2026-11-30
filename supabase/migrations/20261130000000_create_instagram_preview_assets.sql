-- Create instagram_preview_assets table for temporary 30-day Instagram studio previews
CREATE TABLE IF NOT EXISTS public.instagram_preview_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_type TEXT NOT NULL CHECK (asset_type IN ('highlight', 'post', 'reel')),
  title TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL,
  storage_path TEXT,
  original_size INTEGER NOT NULL DEFAULT 0,
  compressed_size INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_instagram_preview_assets_expires_at
  ON public.instagram_preview_assets(expires_at);

CREATE INDEX IF NOT EXISTS idx_instagram_preview_assets_created_at
  ON public.instagram_preview_assets(created_at DESC);

ALTER TABLE public.instagram_preview_assets ENABLE ROW LEVEL SECURITY;
