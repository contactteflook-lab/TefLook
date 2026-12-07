-- ============================================================================
-- TefLook Brand Lab & R&D Workspace Tables
--   1. public.brand_research_items (Market Research & Product Development)
--   2. public.brand_design_assets (Packaging, Social, Website & Product Design)
-- Safe & Idempotent: Run once in Supabase Dashboard > SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Business & Market Research + New Product Pipeline
CREATE TABLE IF NOT EXISTS public.brand_research_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tab_type TEXT NOT NULL DEFAULT 'market_research'
    CHECK (tab_type IN ('market_research', 'product_development')),
  title TEXT NOT NULL,
  category_tag TEXT NOT NULL DEFAULT '',
  pipeline_stage TEXT NOT NULL DEFAULT 'idee'
    CHECK (pipeline_stage IN ('idee', 'prototype', 'packaging', 'pret_lancement')),
  priority TEXT NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('high', 'medium', 'low')),
  target_cogs_mad NUMERIC(10, 2) NOT NULL DEFAULT 0,
  target_price_mad NUMERIC(10, 2) NOT NULL DEFAULT 0,
  supplier_notes TEXT NOT NULL DEFAULT '',
  content_notes TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_brand_research_tab_stage
  ON public.brand_research_items (tab_type, pipeline_stage, created_at DESC);

ALTER TABLE public.brand_research_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin full CRUD on brand_research_items" ON public.brand_research_items;
CREATE POLICY "Admin full CRUD on brand_research_items"
  ON public.brand_research_items FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.admin_staff_roles r
      WHERE r.user_id = auth.uid() AND r.is_active = true
    )
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.admin_staff_roles r
      WHERE r.user_id = auth.uid() AND r.is_active = true
    )
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
  );

-- 2. Design Hub & Assets
CREATE TABLE IF NOT EXISTS public.brand_design_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_tab TEXT NOT NULL DEFAULT 'packaging_guidebooks'
    CHECK (category_tab IN ('packaging_guidebooks', 'social_media', 'website_design', 'product_design')),
  title TEXT NOT NULL,
  asset_type TEXT NOT NULL DEFAULT 'Canva / Figma',
  design_url TEXT NOT NULL DEFAULT '',
  preview_image_url TEXT NOT NULL DEFAULT '',
  hex_swatches TEXT[] NOT NULL DEFAULT '{}'::text[],
  design_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'en_cours'
    CHECK (status IN ('en_cours', 'valide', 'archive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_brand_design_tab
  ON public.brand_design_assets (category_tab, status, created_at DESC);

ALTER TABLE public.brand_design_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin full CRUD on brand_design_assets" ON public.brand_design_assets;
CREATE POLICY "Admin full CRUD on brand_design_assets"
  ON public.brand_design_assets FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.admin_staff_roles r
      WHERE r.user_id = auth.uid() AND r.is_active = true
    )
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.admin_staff_roles r
      WHERE r.user_id = auth.uid() AND r.is_active = true
    )
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
  );
