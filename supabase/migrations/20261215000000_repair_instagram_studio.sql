BEGIN;

CREATE TABLE IF NOT EXISTS public.instagram_preview_profile (
  id text PRIMARY KEY DEFAULT 'default',
  handle text NOT NULL DEFAULT 'teflook',
  display_name text NOT NULL DEFAULT 'Maison TefLook 🇲🇦',
  bio text NOT NULL DEFAULT E'Éveil Montessori & Jouets en Bois Durable\nLivraison Cash on Delivery partout au Maroc 🚚',
  bio_link text NOT NULL DEFAULT 'teflook.com',
  avatar_url text,
  avatar_storage_path text,
  posts_count text NOT NULL DEFAULT '12',
  followers_count text NOT NULL DEFAULT '14,2 K',
  following_count text NOT NULL DEFAULT '48',
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.instagram_preview_profile
  ADD COLUMN IF NOT EXISTS avatar_url text,
  ADD COLUMN IF NOT EXISTS avatar_storage_path text,
  ADD COLUMN IF NOT EXISTS posts_count text NOT NULL DEFAULT '12',
  ADD COLUMN IF NOT EXISTS followers_count text NOT NULL DEFAULT '14,2 K',
  ADD COLUMN IF NOT EXISTS following_count text NOT NULL DEFAULT '48',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

INSERT INTO public.instagram_preview_profile (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.instagram_preview_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_type text NOT NULL CHECK (asset_type IN ('highlight', 'post', 'reel')),
  title text NOT NULL DEFAULT '',
  caption text NOT NULL DEFAULT '',
  image_url text NOT NULL,
  storage_path text,
  original_size integer NOT NULL DEFAULT 0,
  compressed_size integer NOT NULL DEFAULT 0,
  sort_order integer NOT NULL DEFAULT 0,
  show_in_main_grid boolean NOT NULL DEFAULT true,
  created_by text,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.instagram_preview_assets
  ADD COLUMN IF NOT EXISTS storage_path text,
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS show_in_main_grid boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_instagram_preview_assets_expires_at
  ON public.instagram_preview_assets (expires_at);
CREATE INDEX IF NOT EXISTS idx_instagram_preview_assets_created_at
  ON public.instagram_preview_assets (created_at DESC);

ALTER TABLE public.instagram_preview_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instagram_preview_assets ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.instagram_preview_profile, public.instagram_preview_assets TO service_role;

-- Public object URLs are used by the simulator. Writes go through its admin API.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'instagram-preview-assets',
  'instagram-preview-assets',
  true,
  10485760,
  ARRAY['image/webp', 'image/jpeg', 'image/png', 'image/avif']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

NOTIFY pgrst, 'reload schema';

COMMIT;
