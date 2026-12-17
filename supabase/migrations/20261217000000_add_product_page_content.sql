-- Add structured DTC page_content JSONB column on public.products
-- Stores: packs, story, showcase, marquee_items, spotlight, guarantees
ALTER TABLE IF EXISTS public.products
  ADD COLUMN IF NOT EXISTS page_content jsonb NOT NULL DEFAULT '{}'::jsonb;
