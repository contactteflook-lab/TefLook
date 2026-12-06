-- ============================================================================
-- TefLook 6 Official Developmental Pillars / Categories Alignment & Seed
-- Safe & Idempotent: Run once in Supabase Dashboard > SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Ensure public.categories has all required storefront & admin columns
ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS pillar_key TEXT,
  ADD COLUMN IF NOT EXISTS slug TEXT,
  ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS name_ar TEXT,
  ADD COLUMN IF NOT EXISTS subtitle TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS icon_name TEXT NOT NULL DEFAULT 'Target',
  ADD COLUMN IF NOT EXISTS icon_url TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS badge_color TEXT NOT NULL DEFAULT '#4B9393',
  ADD COLUMN IF NOT EXISTS image_url TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS item_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.categories
  ALTER COLUMN image_url DROP NOT NULL,
  ALTER COLUMN icon_url DROP NOT NULL,
  ALTER COLUMN subtitle SET DEFAULT '',
  ALTER COLUMN description SET DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_slug_unique ON public.categories(slug);
CREATE INDEX IF NOT EXISTS idx_categories_sort_order ON public.categories(sort_order ASC, created_at ASC);

-- 2. Normalize legacy seeded slugs into the 6 official canonical pillar slugs
UPDATE public.categories
SET slug = 'discipline-gestion-de-soi'
WHERE slug = 'discipline-maitrise-de-soi'
  AND NOT EXISTS (SELECT 1 FROM public.categories c2 WHERE c2.slug = 'discipline-gestion-de-soi');

UPDATE public.categories
SET slug = 'confiance-competences-sociales'
WHERE slug = 'confiance-en-soi-competences-sociales'
  AND NOT EXISTS (SELECT 1 FROM public.categories c2 WHERE c2.slug = 'confiance-competences-sociales');

UPDATE public.categories
SET slug = 'pensee-critique-resolution-de-problemes'
WHERE slug = 'esprit-critique-resolution-problemes'
  AND NOT EXISTS (SELECT 1 FROM public.categories c2 WHERE c2.slug = 'pensee-critique-resolution-de-problemes');

-- Remove obsolete duplicate legacy slugs if the canonical slug already existed
DELETE FROM public.categories
WHERE slug IN (
  'discipline-maitrise-de-soi',
  'confiance-en-soi-competences-sociales',
  'esprit-critique-resolution-problemes'
);

-- 3. Upsert the 6 official TefLook pillars with exact titles, subtitles, icons, and colors
INSERT INTO public.categories (
  pillar_key, slug, name, name_ar, subtitle, description,
  icon_name, icon_url, badge_color, image_url, sort_order, item_count, is_active
)
VALUES
  (
    'discipline',
    'discipline-gestion-de-soi',
    'Discipline & gestion de soi',
    'الانضباط وإدارة الذات',
    'Maîtrise',
    'Rituels apaisants, concentration et gestion du temps au quotidien.',
    'Target',
    '',
    '#4B9393',
    'https://images.unsplash.com/photo-1503676260728-1c00da094a0b?q=80&w=600&auto=format&fit=crop',
    1,
    4,
    true
  ),
  (
    'emotionalIntelligence',
    'intelligence-emotionnelle',
    'Intelligence émotionnelle',
    'الذكاء العاطفي',
    'Empathie',
    'Identifier, comprendre et exprimer ses émotions avec sérénité.',
    'Heart',
    '',
    '#F67D56',
    'https://images.unsplash.com/photo-1544717305-2782549b5136?q=80&w=600&auto=format&fit=crop',
    2,
    4,
    true
  ),
  (
    'independence',
    'autonomie-competences-de-vie',
    'Autonomie & compétences de vie',
    'الاستقلالية ومهارات الحياة',
    'Autonomie',
    'Outils concrets pour prendre confiance et agir par soi-même.',
    'Sprout',
    '',
    '#FCC846',
    'https://images.unsplash.com/photo-1584622650111-993a426fbf0a?q=80&w=600&auto=format&fit=crop',
    3,
    4,
    true
  ),
  (
    'criticalThinking',
    'pensee-critique-resolution-de-problemes',
    'Pensée critique & logique',
    'التفكير النقدي وحل المشكلات',
    'Logique',
    'Défis ludiques et jeux de stratégie pour stimuler la réflexion.',
    'Puzzle',
    '',
    '#4B9393',
    'https://images.unsplash.com/photo-1596461404969-9ae70f2830c1?q=80&w=600&auto=format&fit=crop',
    4,
    4,
    true
  ),
  (
    'confidence',
    'confiance-competences-sociales',
    'Confiance & compétences sociales',
    'الثقة والمهارات الاجتماعية',
    'Social',
    'Coopération, écoute et affirmation bienveillante en famille ou à l''école.',
    'UsersRound',
    '',
    '#F67D56',
    'https://images.unsplash.com/photo-1511895426328-dc8714191300?q=80&w=600&auto=format&fit=crop',
    5,
    4,
    true
  ),
  (
    'creativity',
    'creativite-imagination',
    'Créativité & imagination',
    'الإبداع والخيال',
    'Imagination',
    'Activités artistiques et manuelles pour créer librement sans écran.',
    'Palette',
    '',
    '#FCC846',
    'https://images.unsplash.com/photo-1513542789411-b6a5d4f31634?q=80&w=600&auto=format&fit=crop',
    6,
    4,
    true
  )
ON CONFLICT (slug) DO UPDATE SET
  pillar_key = EXCLUDED.pillar_key,
  name = EXCLUDED.name,
  name_ar = COALESCE(NULLIF(public.categories.name_ar, ''), EXCLUDED.name_ar),
  subtitle = EXCLUDED.subtitle,
  description = COALESCE(NULLIF(public.categories.description, ''), EXCLUDED.description),
  icon_name = EXCLUDED.icon_name,
  badge_color = EXCLUDED.badge_color,
  sort_order = EXCLUDED.sort_order,
  is_active = true,
  updated_at = now();

-- 4. Enable RLS & Admin CRUD + Public Read policies on public.categories
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read categories" ON public.categories;
CREATE POLICY "Allow public read categories"
  ON public.categories FOR SELECT USING (true);

DROP POLICY IF EXISTS "Admin full CRUD on categories" ON public.categories;
CREATE POLICY "Admin full CRUD on categories"
  ON public.categories FOR ALL TO authenticated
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
