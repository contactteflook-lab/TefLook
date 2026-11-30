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
  sort_order INTEGER NOT NULL DEFAULT 0,
  show_in_main_grid BOOLEAN NOT NULL DEFAULT true,
  created_by TEXT,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.instagram_preview_assets
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS show_in_main_grid BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_instagram_preview_assets_expires_at
  ON public.instagram_preview_assets(expires_at);

CREATE INDEX IF NOT EXISTS idx_instagram_preview_assets_created_at
  ON public.instagram_preview_assets(created_at DESC);

ALTER TABLE public.instagram_preview_assets ENABLE ROW LEVEL SECURITY;

-- Editable simulated @teflook Instagram profile settings
CREATE TABLE IF NOT EXISTS public.instagram_preview_profile (
  id TEXT PRIMARY KEY DEFAULT 'default',
  handle TEXT NOT NULL DEFAULT 'teflook',
  display_name TEXT NOT NULL DEFAULT 'Maison TefLook 🇲🇦',
  bio TEXT NOT NULL DEFAULT E'Éveil Montessori & Jouets en Bois Durable\nLivraison Cash on Delivery partout au Maroc 🚚',
  bio_link TEXT NOT NULL DEFAULT 'teflook.com',
  avatar_url TEXT,
  avatar_storage_path TEXT,
  posts_count TEXT NOT NULL DEFAULT '12',
  followers_count TEXT NOT NULL DEFAULT '14,2 K',
  following_count TEXT NOT NULL DEFAULT '48',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.instagram_preview_profile
  ADD COLUMN IF NOT EXISTS posts_count TEXT NOT NULL DEFAULT '12',
  ADD COLUMN IF NOT EXISTS followers_count TEXT NOT NULL DEFAULT '14,2 K',
  ADD COLUMN IF NOT EXISTS following_count TEXT NOT NULL DEFAULT '48';

ALTER TABLE public.instagram_preview_profile ENABLE ROW LEVEL SECURITY;
