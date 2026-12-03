-- ============================================================================
-- TefLook Complete Database Schema, RLS Policies & Essential Seed Data
-- Target Project: https://ivyavsllykqiimnkteon.supabase.co
-- Exclusively for TefLook (no external/AbtalQuest objects included)
-- Safe & Idempotent: ready to run in Supabase Dashboard > SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. CATEGORIES
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  name_ar TEXT,
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT DEFAULT '',
  item_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.categories ALTER COLUMN image_url DROP NOT NULL;

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read categories" ON public.categories;
CREATE POLICY "Allow public read categories"
  ON public.categories FOR SELECT USING (true);

-- ============================================================================
-- 2. PRODUCTS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.products (
  id TEXT PRIMARY KEY,
  handle TEXT,
  title TEXT NOT NULL,
  name TEXT,
  title_ar TEXT,
  price NUMERIC NOT NULL DEFAULT 0,
  price_mad NUMERIC NOT NULL DEFAULT 0,
  old_price NUMERIC,
  old_price_mad NUMERIC,
  category TEXT NOT NULL,
  category_slug TEXT,
  category_name TEXT,
  category_name_ar TEXT,
  image TEXT NOT NULL DEFAULT '',
  images TEXT[] NOT NULL DEFAULT '{}'::text[],
  description TEXT NOT NULL DEFAULT '',
  description_ar TEXT,
  material TEXT DEFAULT '',
  origin TEXT DEFAULT 'Maroc',
  in_stock BOOLEAN NOT NULL DEFAULT true,
  age_bracket TEXT DEFAULT '7 - 10 ans',
  age_ranges TEXT[] DEFAULT '{7 - 10 ans}'::text[],
  age_range TEXT DEFAULT '7 - 10 ans',
  skills TEXT[] DEFAULT '{}'::text[],
  features TEXT[] DEFAULT '{}'::text[],
  sku TEXT,
  reference TEXT,
  rating NUMERIC(2,1) DEFAULT 5.0,
  reviews_count INT DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_category_slug ON public.products(category_slug);
CREATE INDEX IF NOT EXISTS idx_products_handle ON public.products(handle);
CREATE INDEX IF NOT EXISTS idx_products_created_at ON public.products(created_at DESC);

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read products" ON public.products;
CREATE POLICY "Allow public read products"
  ON public.products FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow authenticated manage products" ON public.products;
CREATE POLICY "Allow authenticated manage products"
  ON public.products FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- ============================================================================
-- 3. ORDERS (Cash on Delivery)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.orders (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  customer_name TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  customer_city TEXT NOT NULL DEFAULT '',
  customer_address TEXT NOT NULL DEFAULT '',
  notes TEXT,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_mad NUMERIC NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled')),
  payment_method TEXT NOT NULL DEFAULT 'COD',
  custom_fields JSONB DEFAULT '{}'::jsonb,
  custom_fields_summary JSONB DEFAULT '[]'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(status);

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public insert orders" ON public.orders;
CREATE POLICY "Allow public insert orders"
  ON public.orders FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "Allow authenticated manage orders" ON public.orders;
CREATE POLICY "Allow authenticated manage orders"
  ON public.orders FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- ============================================================================
-- 4. PRODUCT REVIEWS & LEGACY REVIEWS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.product_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id TEXT NOT NULL,
  product_handle TEXT,
  author_name TEXT NOT NULL,
  author_role TEXT DEFAULT 'Parent',
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment TEXT NOT NULL,
  image_urls TEXT[] DEFAULT '{}'::text[],
  edit_token TEXT,
  is_verified BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_reviews_product_id ON public.product_reviews(product_id);
CREATE INDEX IF NOT EXISTS idx_product_reviews_product_handle ON public.product_reviews(product_handle);
CREATE INDEX IF NOT EXISTS idx_product_reviews_created_at ON public.product_reviews(created_at DESC);

ALTER TABLE public.product_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read access on product_reviews" ON public.product_reviews;
CREATE POLICY "Allow public read access on product_reviews"
  ON public.product_reviews FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow public insert on product_reviews" ON public.product_reviews;
CREATE POLICY "Allow public insert on product_reviews"
  ON public.product_reviews FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "Allow authenticated manage product_reviews" ON public.product_reviews;
CREATE POLICY "Allow authenticated manage product_reviews"
  ON public.product_reviews FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_name TEXT NOT NULL,
  city TEXT NOT NULL,
  rating INT NOT NULL DEFAULT 5 CHECK (rating >= 1 AND rating <= 5),
  comment TEXT NOT NULL,
  product_name TEXT NOT NULL,
  product_image TEXT NOT NULL,
  verified BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read reviews" ON public.reviews;
CREATE POLICY "Allow public read reviews"
  ON public.reviews FOR SELECT USING (true);

-- ============================================================================
-- 5. CONTACT MESSAGES & NEWSLETTER SUBSCRIBERS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.contact_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unread' CHECK (status IN ('unread', 'read')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_contact_messages_created_at ON public.contact_messages(created_at DESC);

ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public insert contact_messages" ON public.contact_messages;
CREATE POLICY "Allow public insert contact_messages"
  ON public.contact_messages FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "Allow authenticated manage contact_messages" ON public.contact_messages;
CREATE POLICY "Allow authenticated manage contact_messages"
  ON public.contact_messages FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.newsletter_subscribers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  locale TEXT DEFAULT 'fr',
  status TEXT DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.newsletter_subscribers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public insert newsletter" ON public.newsletter_subscribers;
CREATE POLICY "Allow public insert newsletter"
  ON public.newsletter_subscribers FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "Allow authenticated manage newsletter" ON public.newsletter_subscribers;
CREATE POLICY "Allow authenticated manage newsletter"
  ON public.newsletter_subscribers FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- ============================================================================
-- 6. SITE SETTINGS & CHECKOUT BUILDER FIELDS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.site_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  whatsapp_phone TEXT NOT NULL DEFAULT '+212 600-000000',
  whatsapp_enabled BOOLEAN NOT NULL DEFAULT true,
  whatsapp_position TEXT NOT NULL DEFAULT 'right',
  instagram_url TEXT NOT NULL DEFAULT 'https://www.instagram.com/teflook',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read site_settings" ON public.site_settings;
CREATE POLICY "Allow public read site_settings"
  ON public.site_settings FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow authenticated manage site_settings" ON public.site_settings;
CREATE POLICY "Allow authenticated manage site_settings"
  ON public.site_settings FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.checkout_fields (
  id TEXT PRIMARY KEY,
  field_key TEXT UNIQUE NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  label_fr TEXT NOT NULL DEFAULT '',
  label_ar TEXT NOT NULL DEFAULT '',
  field_type TEXT NOT NULL DEFAULT 'text',
  placeholder TEXT DEFAULT '',
  placeholder_fr TEXT NOT NULL DEFAULT '',
  placeholder_ar TEXT NOT NULL DEFAULT '',
  required BOOLEAN NOT NULL DEFAULT false,
  is_required BOOLEAN NOT NULL DEFAULT false,
  enabled BOOLEAN NOT NULL DEFAULT true,
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_system BOOLEAN NOT NULL DEFAULT false,
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.checkout_fields
  ADD COLUMN IF NOT EXISTS label_fr TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS label_ar TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS placeholder_fr TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS placeholder_ar TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_required BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_enabled BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE public.checkout_fields ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read checkout_fields" ON public.checkout_fields;
CREATE POLICY "Allow public read checkout_fields"
  ON public.checkout_fields FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow authenticated manage checkout_fields" ON public.checkout_fields;
CREATE POLICY "Allow authenticated manage checkout_fields"
  ON public.checkout_fields FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- ============================================================================
-- 7. ANALYTICS & MARKETING METRICS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.analytics_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  page_path TEXT NOT NULL DEFAULT '/',
  duration_seconds INTEGER,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_created_at ON public.analytics_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_event_type ON public.analytics_events(event_type);
CREATE INDEX IF NOT EXISTS idx_analytics_events_session_id ON public.analytics_events(session_id);

ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public insert analytics_events" ON public.analytics_events;
CREATE POLICY "Allow public insert analytics_events"
  ON public.analytics_events FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "Allow authenticated read analytics_events" ON public.analytics_events;
CREATE POLICY "Allow authenticated read analytics_events"
  ON public.analytics_events FOR SELECT TO authenticated USING (true);

CREATE TABLE IF NOT EXISTS public.marketing_metrics (
  id TEXT PRIMARY KEY DEFAULT '30d',
  ad_spend_mad NUMERIC NOT NULL DEFAULT 0,
  brand_searches INTEGER NOT NULL DEFAULT 0,
  rewards_engagements INTEGER NOT NULL DEFAULT 0,
  account_activations INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.marketing_metrics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated manage marketing_metrics" ON public.marketing_metrics;
CREATE POLICY "Allow authenticated manage marketing_metrics"
  ON public.marketing_metrics FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- ============================================================================
-- 8. ADMIN AUTH, RBAC STAFF, WEB PUSH SUBSCRIPTIONS & INSTAGRAM PREVIEW
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.admin_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  code TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT false,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_otps_email_active
  ON public.admin_otps(email, used, expires_at DESC);

ALTER TABLE public.admin_otps ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.admin_staff_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('manager', 'viewer')),
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_staff_roles_user_id ON public.admin_staff_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_admin_staff_roles_email ON public.admin_staff_roles(email);

ALTER TABLE public.admin_staff_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff read own role" ON public.admin_staff_roles;
CREATE POLICY "Staff read own role"
  ON public.admin_staff_roles FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.admin_push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  notify_orders BOOLEAN NOT NULL DEFAULT true,
  notify_messages BOOLEAN NOT NULL DEFAULT true,
  notify_reviews BOOLEAN NOT NULL DEFAULT true,
  notify_stock BOOLEAN NOT NULL DEFAULT true,
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_push_subscriptions_user_id
  ON public.admin_push_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_admin_push_subscriptions_enabled
  ON public.admin_push_subscriptions(is_enabled);

ALTER TABLE public.admin_push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff manage own push subscriptions" ON public.admin_push_subscriptions;
CREATE POLICY "Staff manage own push subscriptions"
  ON public.admin_push_subscriptions
  FOR ALL
  TO authenticated
  USING (auth.uid()::text = user_id)
  WITH CHECK (auth.uid()::text = user_id);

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

CREATE INDEX IF NOT EXISTS idx_instagram_preview_assets_expires_at
  ON public.instagram_preview_assets(expires_at);
CREATE INDEX IF NOT EXISTS idx_instagram_preview_assets_created_at
  ON public.instagram_preview_assets(created_at DESC);

ALTER TABLE public.instagram_preview_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated manage instagram_preview_assets" ON public.instagram_preview_assets;
CREATE POLICY "Authenticated manage instagram_preview_assets"
  ON public.instagram_preview_assets FOR ALL TO authenticated USING (true) WITH CHECK (true);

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

ALTER TABLE public.instagram_preview_profile ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated manage instagram_preview_profile" ON public.instagram_preview_profile;
CREATE POLICY "Authenticated manage instagram_preview_profile"
  ON public.instagram_preview_profile FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- ============================================================================
-- 9. ESSENTIAL TEFLOOK SEED DATA
-- ============================================================================
INSERT INTO public.categories (slug, name, name_ar, description, image_url, item_count)
VALUES
  ('discipline-maitrise-de-soi', 'Discipline et maîtrise de soi', 'الانضباط والتحكم في الذات', 'Outils pédagogiques, minuteurs visuels, routines quotidiennes et jeux de patience pour développer la persévérance et le contrôle de soi.', 'https://images.unsplash.com/photo-1503676260728-1c00da094a0b?q=80&w=600&auto=format&fit=crop', 0),
  ('intelligence-emotionnelle', 'Intelligence émotionnelle', 'الذكاء العاطفي والتواصل', 'Jeux des émotions, roues des sentiments, rituels de pleine conscience et cartes de dialogue pour cultiver la sérénité et l''écoute active.', 'https://images.unsplash.com/photo-1544717305-2782549b5136?q=80&w=600&auto=format&fit=crop', 0),
  ('autonomie-competences-de-vie', 'Autonomie et compétences de vie', 'الاستقلالية والمهارات الحياتية', 'Tableaux d''organisation magnétique, kits de cuisine sécurisés et accessoires d''apprentissage pour développer l''indépendance avec fierté.', 'https://images.unsplash.com/photo-1584622650111-993a426fbf0a?q=80&w=600&auto=format&fit=crop', 0),
  ('confiance-en-soi-competences-sociales', 'Confiance en soi et compétences sociales', 'الثقة في النفس والمهارات الاجتماعية', 'Jeux coopératifs sans perdant, cartes d''affirmations positives, défis d''éloquence et théâtre d''improvisation pour s''épanouir en société.', 'https://images.unsplash.com/photo-1511895426328-dc8714191300?q=80&w=600&auto=format&fit=crop', 0),
  ('creativite-imagination', 'Créativité et imagination', 'الإبداع والخيال الخصب', 'Boîtes d''expérimentation d''arts plastiques, chevalets d''écriture, kits de modelage écologique et dés à histoires pour libérer le génie créatif.', 'https://images.unsplash.com/photo-1513542789411-b6a5d4f31634?q=80&w=600&auto=format&fit=crop', 0),
  ('esprit-critique-resolution-problemes', 'Esprit critique et résolution de problèmes', 'التفكير النقدي وحل المشكلات', 'Casse-têtes en bois certifié, kits d''enquête scientifique, jeux de stratégie et défis algorithmiques sans écran pour aiguiser l''esprit.', 'https://images.unsplash.com/photo-1596461404969-9ae70f2830c1?q=80&w=600&auto=format&fit=crop', 0)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.products (
  id, handle, title, name, title_ar, price, price_mad, old_price, old_price_mad,
  category, category_slug, category_name, category_name_ar, image, images,
  description, description_ar, material, origin, in_stock, age_bracket,
  age_ranges, age_range, skills, features, sku, reference
)
VALUES
  ('prod-disc-1', 'prod-disc-1', 'Horloge Minuteur Visuel ''Focus & Rituels'' Silencieux', 'Horloge Minuteur Visuel ''Focus & Rituels'' Silencieux', 'مؤقت بصري صامت ''التركيز والروتين اليومي''', 199, 199, 260, 260, 'discipline-maitrise-de-soi', 'discipline-maitrise-de-soi', 'Discipline et maîtrise de soi', 'الانضباط وإدارة الذات', 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1509198397868-475647b2a1e5?q=80&w=1000&auto=format&fit=crop', 'https://images.unsplash.com/photo-1584622650111-993a426fbf0a?q=80&w=1000&auto=format&fit=crop']::text[], 'Minuteur à disque coloré régressif qui permet à l''enfant de matérialiser le temps restant sans stress. Idéal pour structurer les devoirs, les temps d''écran et le coucher.', 'مؤقت بقرص ملون تنازلي يساعد الطفل على إدراك الوقت المتبقي دون قلق أو ضغط. مثالي لتنظيم أوقات الواجبات المدرسية، والشاشات، وموعد النوم.', 'Coque ABS antichoc & mécanisme à quartz silencieux', 'Conception certifiée psychopédagogie', true, '5 - 6 ans', ARRAY['5 - 6 ans']::text[], '5 - 6 ans', ARRAY['Disque visuel à dégradé progressif', 'Sonnerie douce ou mode discret sans tic-tac', 'Autonomie sur pile longue durée']::text[], ARRAY['Disque visuel à dégradé progressif', 'Sonnerie douce ou mode discret sans tic-tac', 'Autonomie sur pile longue durée']::text[], 'prod-disc-1', 'Réf-101'),
  ('prod-disc-2', 'prod-disc-2', 'Tour de Concentration & Équilibre Zen en Bois Massif', 'Tour de Concentration & Équilibre Zen en Bois Massif', 'برج التركيز والتوازن زن من الخشب الصلب الطبيعي', 249, 249, 320, 320, 'discipline-maitrise-de-soi', 'discipline-maitrise-de-soi', 'Discipline et maîtrise de soi', 'الانضباط وإدارة الذات', 'https://images.unsplash.com/photo-1515488042361-ee00e0ddd4e4?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1515488042361-ee00e0ddd4e4?q=80&w=1000&auto=format&fit=crop']::text[], 'Jeu de pierres et blocs polygonaux en bois naturel équilibrés manuellement pour canaliser l''agitation, apaiser l''esprit et développer la patience.', 'مجموعة أحجار ومكعبات مضلعة من الخشب الطبيعي للتوازن اليدوي، تساعد الطفل على تهدئة الحركة الزائدة وتنمية الصبر والتركيز العميق.', 'Bois de hêtre naturel poli sans bavure', 'Fabrication artisanale soignée', true, '7 - 10 ans', ARRAY['7 - 10 ans']::text[], '7 - 10 ans', ARRAY['Développe le self-control et la motricité fine', 'Finitions satinées non toxiques à l''huile végétale', 'Poêle de rangement en lin naturel incluse']::text[], ARRAY['Développe le self-control et la motricité fine', 'Finitions satinées non toxiques à l''huile végétale', 'Poêle de rangement en lin naturel incluse']::text[], 'prod-disc-2', 'Réf-102'),
  ('prod-disc-3', 'prod-disc-3', 'Organiseur Journalier ''Master Routine'' et Objectifs Hebdo', 'Organiseur Journalier ''Master Routine'' et Objectifs Hebdo', 'منظم المهام اليومية ''ماستر روتين'' والأهداف الأسبوعية', 179, 179, 230, 230, 'discipline-maitrise-de-soi', 'discipline-maitrise-de-soi', 'Discipline et maîtrise de soi', 'الانضباط وإدارة الذات', 'https://images.unsplash.com/photo-1484480974693-6ca0a78fb36b?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1484480974693-6ca0a78fb36b?q=80&w=1000&auto=format&fit=crop']::text[], 'Planche métallique effaçable avec jetons de réussite pour responsabiliser les pré-ados dans l''organisation autonome de leur travail scolaire et de leur hygiène de vie.', 'دفتر منظم تفاعلي لمساعدة الطفل واليافع على تخطيط مهامه المدرسية واليومية وبناء عادات إيجابية تدوم طويلاً.', 'Support métallique laqué & aimants pelliculés', 'Conçu pour collégiens', true, '11 - 12 ans', ARRAY['11 - 12 ans']::text[], '11 - 12 ans', ARRAY['40 magnets d''actions et devoirs', 'Marqueur effaçable pointe fine inclus', 'Système de récompense par objectifs']::text[], ARRAY['40 magnets d''actions et devoirs', 'Marqueur effaçable pointe fine inclus', 'Système de récompense par objectifs']::text[], 'prod-disc-3', 'Réf-103'),
  ('prod-disc-4', 'prod-disc-4', 'Boîte Anti-Distraction & Coffre d''Autodiscipline Numérique', 'Boîte Anti-Distraction & Coffre d''Autodiscipline Numérique', 'صندوق حماية التركيز وخزانة الانضباط الرقمي', 299, 299, 390, 390, 'discipline-maitrise-de-soi', 'discipline-maitrise-de-soi', 'Discipline et maîtrise de soi', 'الانضباط وإدارة الذات', 'https://images.unsplash.com/photo-1503676260728-1c00da094a0b?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1503676260728-1c00da094a0b?q=80&w=1000&auto=format&fit=crop']::text[], 'Coffret programmable à verrouillage temporisé pour sécuriser smartphones et tablettes pendant les révisions d''examens ou la nuit.', 'صندوق مؤقت ذكي لوضع الأجهزة الرقمية والتحكم في وقت الشاشات بطريقة إيجابية تشاركية تعزز الالتزام والانضباط الذاتي.', 'Polycarbonate haute résistance sans BPA', 'Technologie de verrouillage certifiée', true, '13 - 15 ans', ARRAY['13 - 15 ans']::text[], '13 - 15 ans', ARRAY['Minuteur réglable de 1 minute à 10 jours', 'Fentes de chargeur intégrées', 'Affichage digital du temps restant']::text[], ARRAY['Minuteur réglable de 1 minute à 10 jours', 'Fentes de chargeur intégrées', 'Affichage digital du temps restant']::text[], 'prod-disc-4', 'Réf-104'),
  ('prod-emo-1', 'prod-emo-1', 'La Météo des Émotions : Roue & Cartes d''Apaisement', 'La Météo des Émotions : Roue & Cartes d''Apaisement', 'طقس المشاعر : عجلة وبطاقات التهدئة والتعبير العاطفي', 189, 189, 249, 249, 'intelligence-emotionnelle', 'intelligence-emotionnelle', 'Intelligence émotionnelle', 'الذكاء العاطفي', 'https://images.unsplash.com/photo-1544717305-2782549b5136?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1544717305-2782549b5136?q=80&w=1000&auto=format&fit=crop']::text[], 'Guide visuel interactif pour aider le jeune enfant à mettre des mots sur la colère, la tristesse, la peur ou la joie débordante sans faire de crise.', 'أداة تربوية بصرية تساعد الطفل على التعرف على مشاعره (الفرح، الغضب، الخوف، الحزن) والتعبير عنها واختيار الاستجابة المناسبة لهدوئه.', 'Cartes rigides douces au toucher & roue tournante en bois', 'Méthode validée par des pédopsychologues', true, '5 - 6 ans', ARRAY['5 - 6 ans']::text[], '5 - 6 ans', ARRAY['32 cartes d''exercices de respiration', 'Roue magnétique facile à manipuler', 'Livret explicatif parents-enfants']::text[], ARRAY['32 cartes d''exercices de respiration', 'Roue magnétique facile à manipuler', 'Livret explicatif parents-enfants']::text[], 'prod-emo-1', 'Réf-105'),
  ('prod-emo-2', 'prod-emo-2', 'Jeu de Cartes ''Les Mystères du Cœur'' & Empathie Active', 'Jeu de Cartes ''Les Mystères du Cœur'' & Empathie Active', 'لعبة بطاقات ''أسرار القلب'' والتعاطف النشط', 219, 219, 280, 280, 'intelligence-emotionnelle', 'intelligence-emotionnelle', 'Intelligence émotionnelle', 'الذكاء العاطفي', 'https://images.unsplash.com/photo-1502086223501-7ea6ecd79368?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1502086223501-7ea6ecd79368?q=80&w=1000&auto=format&fit=crop']::text[], '120 situations illustrées de la vie d''école et de famille pour apprendre à décoder les sentiments d''autrui et réagir avec bienveillance.', 'لعبة حوارية عائلية ملهمة تفتح أبواب النقاش العميق حول المشاعر وتعزز التفاهم والتعاطف المتبادل بين أفراد الأسرة.', 'Cartes grand format à vernis protecteur écologique', 'Édition bilingue Français / Arabe', true, '7 - 10 ans', ARRAY['7 - 10 ans']::text[], '7 - 10 ans', ARRAY['Scénarios réels d''école et de cour de récréation', 'Favorise l''écoute sans jugement', 'Idéal en famille ou en classe']::text[], ARRAY['Scénarios réels d''école et de cour de récréation', 'Favorise l''écoute sans jugement', 'Idéal en famille ou en classe']::text[], 'prod-emo-2', 'Réf-106'),
  ('prod-emo-3', 'prod-emo-3', 'Journal Intime Guidé de Pleine Conscience & Gratitude', 'Journal Intime Guidé de Pleine Conscience & Gratitude', 'مذكرات اليقظة الذهنية والامتنان اليومي للأطفال', 169, 169, 220, 220, 'intelligence-emotionnelle', 'intelligence-emotionnelle', 'Intelligence émotionnelle', 'الذكاء العاطفي', 'https://images.unsplash.com/photo-1516627145497-ae6968895b74?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1516627145497-ae6968895b74?q=80&w=1000&auto=format&fit=crop']::text[], 'Un carnet structuré de 90 jours avec prompts guidés pour décharger les tensions de la journée, célébrer ses réussites et bâtir un mental serein.', 'دفتر يومي موجه بالتمارين والرسوم لمساعدة الطفل على ملاحظة الجمال في يومه وتدوين اللحظات السعيدة وتقدير نعم الحياة.', 'Papier recyclé 120g reliure cousue à plat', 'Créé avec des spécialistes de l''adolescence', true, '11 - 12 ans', ARRAY['11 - 12 ans']::text[], '11 - 12 ans', ARRAY['Exercices quotidiens de 5 minutes', 'Trackers d''humeur et d''énergie', 'Citations inspirantes hebdomadaires']::text[], ARRAY['Exercices quotidiens de 5 minutes', 'Trackers d''humeur et d''énergie', 'Citations inspirantes hebdomadaires']::text[], 'prod-emo-3', 'Réf-107'),
  ('prod-emo-4', 'prod-emo-4', 'Coffret Maîtrise du Stress & Cartes Décodage Relationnel', 'Coffret Maîtrise du Stress & Cartes Décodage Relationnel', 'حقيبة إدارة التوتر وبطاقات فك رموز العلاقات', 239, 239, 310, 310, 'intelligence-emotionnelle', 'intelligence-emotionnelle', 'Intelligence émotionnelle', 'الذكاء العاطفي', 'https://images.unsplash.com/photo-1518831959646-742c3a14ebf7?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1518831959646-742c3a14ebf7?q=80&w=1000&auto=format&fit=crop']::text[], 'Outil psychoéducatif pour adolescents confrontés à la pression scolaire, aux relations amicales complexes et à la gestion de l''anxiété.', 'مجموعة شاملة من الأدوات الحسية والبطاقات التوضيحية لمساعدة الطفل على تهدئة التوتر وبناء علاقات صداقة متوازنة وصحية.', 'Cartes plastifiées & galet sensoriel antistress en quartz poli', 'Protocoles de thérapie cognitive comportementale', true, '13 - 15 ans', ARRAY['13 - 15 ans']::text[], '13 - 15 ans', ARRAY['Techniques de respiration 4-7-8', 'Désamorçage des pensées automatiques négatives', 'Galet tactile de retour au calme inclus']::text[], ARRAY['Techniques de respiration 4-7-8', 'Désamorçage des pensées automatiques négatives', 'Galet tactile de retour au calme inclus']::text[], 'prod-emo-4', 'Réf-108'),
  ('prod-auto-1', 'prod-auto-1', 'Set d''Apprentissage Culinaire Sécurisé ''Petit Chef''', 'Set d''Apprentissage Culinaire Sécurisé ''Petit Chef''', 'طقم الطبخ والمهارات الحياتية الآمن ''الشيف الصغير''', 229, 229, 299, 299, 'autonomie-competences-de-vie', 'autonomie-competences-de-vie', 'Autonomie et compétences de vie', 'الاستقلالية والمهارات الحياتية', 'https://images.unsplash.com/photo-1584622650111-993a426fbf0a?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1584622650111-993a426fbf0a?q=80&w=1000&auto=format&fit=crop']::text[], 'Couteaux à dents non coupantes pour la peau, protège-doigts ergonomique et éplucheur sécurisé pour cuisiner de vrais repas en toute autonomie.', 'أدوات مطبخ حقيقية مصممة خصيصاً لأيدي الأطفال مع حماية كاملة، لتعليمهم الاستقلالية وإعداد وجبات صحية بمفردهم أو مع العائلة.', 'Inox alimentaire & polymère antibactérien sans BPA', 'Conforme normes européennes de puériculture', true, '5 - 6 ans', ARRAY['5 - 6 ans']::text[], '5 - 6 ans', ARRAY['Coupe les carottes et fruits sans couper les doigts', 'Poignées ergonomiques pour petites mains', 'Livret de 15 recettes illustrées pas à pas']::text[], ARRAY['Coupe les carottes et fruits sans couper les doigts', 'Poignées ergonomiques pour petites mains', 'Livret de 15 recettes illustrées pas à pas']::text[], 'prod-auto-1', 'Réf-109'),
  ('prod-auto-2', 'prod-auto-2', 'Tableau Magnétique d''Autonomie & Responsabilités Familiales', 'Tableau Magnétique d''Autonomie & Responsabilités Familiales', 'لوحة المهام المغناطيسية والمسؤوليات العائلية', 199, 199, 250, 250, 'autonomie-competences-de-vie', 'autonomie-competences-de-vie', 'Autonomie et compétences de vie', 'الاستقلالية والمهارات الحياتية', 'https://images.unsplash.com/photo-1484480974693-6ca0a78fb36b?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1484480974693-6ca0a78fb36b?q=80&w=1000&auto=format&fit=crop']::text[], 'Transforme le rangement de la chambre, la préparation du cartable et l''aide aux tâches quotidiennes en fierté personnelle valorisée.', 'لوحة جدارية مغناطيسية تفاعلية لتنظيم المهام اليومية (تنظيم السرير، تنظيف الأسنان، الواجبات) ومكافأة السلوكيات المستقلة.', 'Plaque aimantée bois & 60 magnets illustrés', 'Conception Montessori bienveillante', true, '7 - 10 ans', ARRAY['7 - 10 ans']::text[], '7 - 10 ans', ARRAY['Colonnes ''À faire'' et ''Accompli avec succès''', 'Magnets personnalisables avec feutre effaçable', 'Évite les rappels incessants des parents']::text[], ARRAY['Colonnes ''À faire'' et ''Accompli avec succès''', 'Magnets personnalisables avec feutre effaçable', 'Évite les rappels incessants des parents']::text[], 'prod-auto-2', 'Réf-110'),
  ('prod-auto-3', 'prod-auto-3', 'Kit d''Initiation au Bricolage Pratique & Réparations du Quotidien', 'Kit d''Initiation au Bricolage Pratique & Réparations du Quotidien', 'حقيبة الأشغال اليدوية والتصليحات المنزلية العملية', 329, 329, 420, 420, 'autonomie-competences-de-vie', 'autonomie-competences-de-vie', 'Autonomie et compétences de vie', 'الاستقلالية والمهارات الحياتية', 'https://images.unsplash.com/photo-1581092160607-ee22621dd758?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1581092160607-ee22621dd758?q=80&w=1000&auto=format&fit=crop']::text[], 'Véritables outils adaptés aux mains des jeunes : tournevis ergonomiques, niveau à bulle, pince et guide de réparation d''objets du quotidien.', 'مجموعة أدوات حقيقية بمقاسات مناسبة للناشئين لتعلم أساسيات النجارة، الصيانة المنزلية البسيطة والاعتماد على النفس.', 'Acier trempé chromé & trousse de rangement zippée', 'Outils de qualité professionnelle certifiés', true, '11 - 12 ans', ARRAY['11 - 12 ans']::text[], '11 - 12 ans', ARRAY['12 outils d''atelier indispensables', 'Guide pratique des 10 réparations maison', 'Gants de protection anti-coupure inclus']::text[], ARRAY['12 outils d''atelier indispensables', 'Guide pratique des 10 réparations maison', 'Gants de protection anti-coupure inclus']::text[], 'prod-auto-3', 'Réf-111'),
  ('prod-auto-4', 'prod-auto-4', 'Jeu de Stratégie Budgétaire & Éducation Financière ''Capitole''', 'Jeu de Stratégie Budgétaire & Éducation Financière ''Capitole''', 'لعبة الاستراتيجية المالية وإدارة الميزانية ''كابيتول''', 269, 269, 340, 340, 'autonomie-competences-de-vie', 'autonomie-competences-de-vie', 'Autonomie et compétences de vie', 'الاستقلالية والمهارات الحياتية', 'https://images.unsplash.com/photo-1553729459-efe14ef6055d?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1553729459-efe14ef6055d?q=80&w=1000&auto=format&fit=crop']::text[], 'Jeu de simulation réaliste pour apprendre à gérer un budget mensuel, épargner, investir et faire face aux imprévus de la vraie vie.', 'لعبة لوحية اقتصادية ذكية تعلم اليافعين كيفية إدارة المصروف، الادخار، التمييز بين الرغبات والحاجات، والاستثمار الذكي.', 'Plateau de jeu cartonné 2mm & billets de banque réalistes', 'Développé avec des éducateurs financiers', true, '13 - 15 ans', ARRAY['13 - 15 ans']::text[], '13 - 15 ans', ARRAY['Gestion d''un salaire, loyer et dépenses réelles', 'Défis de négociation et d''investissement', 'De 2 à 6 joueurs']::text[], ARRAY['Gestion d''un salaire, loyer et dépenses réelles', 'Défis de négociation et d''investissement', 'De 2 à 6 joueurs']::text[], 'prod-auto-4', 'Réf-112'),
  ('prod-conf-1', 'prod-conf-1', 'Jeu Coopératif ''La Forêt Solidaire'' (Tous Gagnants)', 'Jeu Coopératif ''La Forêt Solidaire'' (Tous Gagnants)', 'اللعبة التعاونية ''الغابة المتضامنة'' (الجميع فائز)', 219, 219, 280, 280, 'confiance-en-soi-competences-sociales', 'confiance-en-soi-competences-sociales', 'Confiance en soi et compétences sociales', 'الثقة والمهارات الاجتماعية', 'https://images.unsplash.com/photo-1511895426328-dc8714191300?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1511895426328-dc8714191300?q=80&w=1000&auto=format&fit=crop']::text[], 'Un jeu d''aventure où les enfants s''entraident pour sauver les animaux avant la nuit. Zéro compétition frustrante, 100% collaboration solidaire.', 'لعبة لوحية ملهمة يتعاون فيها الأطفال معاً لتحقيق هدف مشترك بدلاً من التنافس، مما يعزز روح الفريق والانتماء والثقة الجماعية.', 'Pions en bois d''érable et plateau illustré en grand format', 'Pédagogie non-violente', true, '5 - 6 ans', ARRAY['5 - 6 ans']::text[], '5 - 6 ans', ARRAY['Renforce l''esprit d''équipe dès 5 ans', 'Règles simples comprises en 3 minutes', 'Parties palpitantes de 20 minutes']::text[], ARRAY['Renforce l''esprit d''équipe dès 5 ans', 'Règles simples comprises en 3 minutes', 'Parties palpitantes de 20 minutes']::text[], 'prod-conf-1', 'Réf-113'),
  ('prod-conf-2', 'prod-conf-2', 'Boîte de 100 Cartes d''Affirmation de Soi & Courage ''SuperMoi''', 'Boîte de 100 Cartes d''Affirmation de Soi & Courage ''SuperMoi''', 'صندوق 100 بطاقة لتوكيد الذات والشجاعة ''أنا بطل''', 169, 169, 220, 220, 'confiance-en-soi-competences-sociales', 'confiance-en-soi-competences-sociales', 'Confiance en soi et compétences sociales', 'الثقة والمهارات الاجتماعية', 'https://images.unsplash.com/photo-1502086223501-7ea6ecd79368?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1502086223501-7ea6ecd79368?q=80&w=1000&auto=format&fit=crop']::text[], 'Défis doux, mantras valorisants et amorces de conversation pour chasser la timidité paralysante et prendre la parole avec fierté.', 'بطاقات يومية تحمل عبارات إيجابية وتمارين شجاعة عملية تعزز ثقة الطفل بنفسه وتساعده على تجاوز الخجل والتحدث بجرأة.', 'Cartes rigides illustrées avec dorures douces', 'Créé avec des enseignants de primaire', true, '7 - 10 ans', ARRAY['7 - 10 ans']::text[], '7 - 10 ans', ARRAY['Rituel d''une carte tirée chaque matin', 'Renforce l''estime personnelle face aux moqueries', 'Format poche à emporter partout']::text[], ARRAY['Rituel d''une carte tirée chaque matin', 'Renforce l''estime personnelle face aux moqueries', 'Format poche à emporter partout']::text[], 'prod-conf-2', 'Réf-114'),
  ('prod-conf-3', 'prod-conf-3', 'Théâtre d''Improvisation & Cartes de Joutes Verbales Bienveillantes', 'Théâtre d''Improvisation & Cartes de Joutes Verbales Bienveillantes', 'مسرح الارتجال وبطاقات الحوار واللباقة الاجتماعية', 249, 249, 320, 320, 'confiance-en-soi-competences-sociales', 'confiance-en-soi-competences-sociales', 'Confiance en soi et compétences sociales', 'الثقة والمهارات الاجتماعية', 'https://images.unsplash.com/photo-1516627145497-ae6968895b74?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1516627145497-ae6968895b74?q=80&w=1000&auto=format&fit=crop']::text[], 'Jeu dynamique d''expression orale pour apprendre à argumenter avec aisance, vaincre la peur du regard des autres et écouter l''adversaire avec respect.', 'لعبة تمثيل وأدوار ممتعة تشجع الطفل على التعبير الصوتي والحركي، وفهم مشاعر الآخرين، والتحدث بطلاقة ولباقة اجتماعية.', '150 cartes défis, sablier de parole & sonnette métallique', 'Méthode des clubs d''éloquence', true, '11 - 12 ans', ARRAY['11 - 12 ans']::text[], '11 - 12 ans', ARRAY['Développe le charisme et la répartie positive', 'Désamorce le trac des exposés scolaires', 'Fous rires garantis en groupe']::text[], ARRAY['Développe le charisme et la répartie positive', 'Désamorce le trac des exposés scolaires', 'Fous rires garantis en groupe']::text[], 'prod-conf-3', 'Réf-115'),
  ('prod-conf-4', 'prod-conf-4', 'Jeu de Négociation & Résolution de Conflits ''Tribunal des Idées''', 'Jeu de Négociation & Résolution de Conflits ''Tribunal des Idées''', 'لعبة التفاوض وحل النزاعات ''محكمة الأفكار''', 279, 279, 360, 360, 'confiance-en-soi-competences-sociales', 'confiance-en-soi-competences-sociales', 'Confiance en soi et compétences sociales', 'الثقة والمهارات الاجتماعية', 'https://images.unsplash.com/photo-1511895426328-dc8714191300?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1511895426328-dc8714191300?q=80&w=1000&auto=format&fit=crop']::text[], 'Les ados endossent les rôles de médiateurs, avocats et parties pour résoudre des dilemmes éthiques et relationnels sans agressivité.', 'لعبة فكرية راقية لليافعين تدربهم على فن الإقناع، والاستماع لوجهات النظر المختلفة، والوصول إلى حلول وسط عادلة دون خصام.', 'Cartes de cas juridiques vulgarisés & marteau de juge en bois', 'Inspiré des joutes citoyennes', true, '13 - 15 ans', ARRAY['13 - 15 ans']::text[], '13 - 15 ans', ARRAY['Maîtrise de la communication non-violente', 'Préparation aux débats et examens oraux', 'Développe l''intelligence collective']::text[], ARRAY['Maîtrise de la communication non-violente', 'Préparation aux débats et examens oraux', 'Développe l''intelligence collective']::text[], 'prod-conf-4', 'Réf-116'),
  ('prod-creat-1', 'prod-creat-1', 'Mallette d''Artiste ''Grand Atelier des Couleurs Naturelles''', 'Mallette d''Artiste ''Grand Atelier des Couleurs Naturelles''', 'حقيبة الفنان الفاخرة ''محترف الألوان الطبيعية''', 269, 269, 350, 350, 'creativite-imagination', 'creativite-imagination', 'Créativité et imagination', 'الإبداع والخيال', 'https://images.unsplash.com/photo-1513542789411-b6a5d4f31634?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1513542789411-b6a5d4f31634?q=80&w=1000&auto=format&fit=crop']::text[], 'Coffret d''art complet avec peintures gouaches lavables à l''eau végétale, craies grasses extra-douces et pinceaux ergonomiques pour les jeunes artistes.', 'حقيبة خشبية كاملة تضم ألواناً مائية، شمعية، خشبية وطباشير فنية مصنوعة من صبغات طبيعية آمنة، لإطلاق طاقات الإبداع بلا حدود.', 'Pigments naturels non toxiques & coffret bois de pin', 'Conforme normes EN71-3 sécurité enfant', true, '5 - 6 ans', ARRAY['5 - 6 ans']::text[], '5 - 6 ans', ARRAY['Ultra-lavable sur la peau et les vêtements', 'Palette de 24 nuances éclatantes', 'Pinceaux anti-goutte conçus pour petites mains']::text[], ARRAY['Ultra-lavable sur la peau et les vêtements', 'Palette de 24 nuances éclatantes', 'Pinceaux anti-goutte conçus pour petites mains']::text[], 'prod-creat-1', 'Réf-117'),
  ('prod-creat-2', 'prod-creat-2', 'Dés à Histoires Infinies ''StoryCubes Fantastiques'' en Bois', 'Dés à Histoires Infinies ''StoryCubes Fantastiques'' en Bois', 'نرد الحكايات اللانهائية ''مكعبات القصص'' من الخشب', 159, 159, 210, 210, 'creativite-imagination', 'creativite-imagination', 'Créativité et imagination', 'الإبداع والخيال', 'https://images.unsplash.com/photo-1512418490979-92798cec1380?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1512418490979-92798cec1380?q=80&w=1000&auto=format&fit=crop']::text[], '9 dés gravés de 54 pictogrammes féeriques. Lancez les dés et tissez des récits rocambolesques pour stimuler l''imagination et l''aisance narrative.', 'مكعبات خشبية منقوشة برموز وشخصيات وأماكن سحرية، يلقيها الطفل ليبتكر قصصاً لا تنتهي، مما يثري لغته ومخيلته الأدبية.', 'Bois massif gravé au laser & boîte métallique protectrice', 'Outil recommandé par les professeurs de lettres', true, '7 - 10 ans', ARRAY['7 - 10 ans']::text[], '7 - 10 ans', ARRAY['Plus de 10 millions de combinaisons d''histoires', 'Aide précieuse pour la rédaction scolaire', 'Format voyage ultra-compact']::text[], ARRAY['Plus de 10 millions de combinaisons d''histoires', 'Aide précieuse pour la rédaction scolaire', 'Format voyage ultra-compact']::text[], 'prod-creat-2', 'Réf-118'),
  ('prod-creat-3', 'prod-creat-3', 'Kit d''Animation Stop-Motion & Cinéma Créatif avec Studio Mobile', 'Kit d''Animation Stop-Motion & Cinéma Créatif avec Studio Mobile', 'استوديو الرسوم المتحركة وصناعة الأفلام الإبداعية', 349, 349, 450, 450, 'creativite-imagination', 'creativite-imagination', 'Créativité et imagination', 'الإبداع والخيال', 'https://images.unsplash.com/photo-1596461404969-9ae70f2830c1?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1596461404969-9ae70f2830c1?q=80&w=1000&auto=format&fit=crop']::text[], 'Permet de réaliser de vrais courts-métrages d''animation image par image : support caméra stable, pâte à modeler pro et décors interchangeables.', 'مجموعة متكاملة تضم استوديو مصغراً، حوامل للهاتف، وشخصيات قابلة للتشكيل لتعليم الطفل فن صناعة أفلام الكرتون وإيقاف الحركة.', 'Trépied flexible aluminium & pâte à modeler qui ne sèche pas', 'Compatible avec smartphones et tablettes', true, '11 - 12 ans', ARRAY['11 - 12 ans']::text[], '11 - 12 ans', ARRAY['Apprentissage des techniques du cinéma d''animation', 'Éclairage LED orientable inclus', 'Guide des effets spéciaux faciles']::text[], ARRAY['Apprentissage des techniques du cinéma d''animation', 'Éclairage LED orientable inclus', 'Guide des effets spéciaux faciles']::text[], 'prod-creat-3', 'Réf-119'),
  ('prod-creat-4', 'prod-creat-4', 'Carnet de Design Graphique & Calligraphie Artistique Deluxe', 'Carnet de Design Graphique & Calligraphie Artistique Deluxe', 'كراسة التصميم الغرافيكي والخط العربي الفني ديلوكس', 229, 229, 299, 299, 'creativite-imagination', 'creativite-imagination', 'Créativité et imagination', 'الإبداع والخيال', 'https://images.unsplash.com/photo-1513542789411-b6a5d4f31634?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1513542789411-b6a5d4f31634?q=80&w=1000&auto=format&fit=crop']::text[], 'Feutres pinceaux double pointe, plumes d''écriture, encres végétales et papier grain fin pour s''initier au lettering moderne et au graphisme.', 'مجموعة متقدمة للناشئين لتعلم أساسيات التخطيط البصري، الحروفية والخط الفني مع أقلام تظليل احترافية ومساطر تصميم.', 'Encres à base d''eau sans odeur & papier Beaux-Arts 180g', 'Qualité artistique supérieure', true, '13 - 15 ans', ARRAY['13 - 15 ans']::text[], '13 - 15 ans', ARRAY['18 feutres aquarellables à double embout', 'Guides de lettrage et de composition visuelle', 'Pochette de transport élégante en toile']::text[], ARRAY['18 feutres aquarellables à double embout', 'Guides de lettrage et de composition visuelle', 'Pochette de transport élégante en toile']::text[], 'prod-creat-4', 'Réf-120'),
  ('prod-crit-1', 'prod-crit-1', 'Casse-Tête Labyrinthe Gravitationnel en Bois Écologique', 'Casse-Tête Labyrinthe Gravitationnel en Bois Écologique', 'لغز المتاهة الجاذبية من الخشب الطبيعي البيئي', 189, 189, 240, 240, 'esprit-critique-resolution-problemes', 'esprit-critique-resolution-problemes', 'Esprit critique et résolution de problèmes', 'التفكير النقدي وحل المشكلات', 'https://images.unsplash.com/photo-1596461404969-9ae70f2830c1?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1596461404969-9ae70f2830c1?q=80&w=1000&auto=format&fit=crop']::text[], 'Guidez la bille à travers des parcours modulables en anticipant la trajectoire. Stimule la logique spatiale et la capacité d''essai-erreur sans découragement.', 'متاهة كروية ثلاثية الأبعاد تتطلب توجيهاً دقيقاً للكرة عبر مسارات معقدة، مما ينمي الصبر، التركيز البصري، والتفكير الفيزيائي المنطقي.', 'Bois de hêtre naturel & bille en acier poli sécurisée', 'Fabrication robuste sans plastique', true, '5 - 6 ans', ARRAY['5 - 6 ans']::text[], '5 - 6 ans', ARRAY['30 cartes de défis à difficulté croissante', 'Développe la persévérance face à l''obstacle', 'Bords arrondis 100% sécurisés']::text[], ARRAY['30 cartes de défis à difficulté croissante', 'Développe la persévérance face à l''obstacle', 'Bords arrondis 100% sécurisés']::text[], 'prod-crit-1', 'Réf-121'),
  ('prod-crit-2', 'prod-crit-2', 'Escape Game à la Maison ''Le Secret des Pyramides'' (Énigmes)', 'Escape Game à la Maison ''Le Secret des Pyramides'' (Énigmes)', 'لعبة الهروب المنزلية ''سر الأهرامات'' والألغاز الذكية', 219, 219, 280, 280, 'esprit-critique-resolution-problemes', 'esprit-critique-resolution-problemes', 'Esprit critique et résolution de problèmes', 'التفكير النقدي وحل المشكلات', 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1509198397868-475647b2a1e5?q=80&w=1000&auto=format&fit=crop']::text[], 'Transformez votre salon en véritable salle d''évasion : codes secrets à déchiffrer, filtres optiques, cadenas cryptés et déductions logiques coopératives.', 'تجربة إسكيب غيم متكاملة في المنزل تجمع الأسرة لحل الشفرات والألغاز الرياضية والمنطقية لفك القفل واكتشاف الكنز الغامض.', 'Indices imprimés sur parchemin, loupe & miroir décodeur', 'Conçu par des créateurs d''escape games', true, '7 - 10 ans', ARRAY['7 - 10 ans']::text[], '7 - 10 ans', ARRAY['60 minutes d''immersion totale en famille', 'Indices progressifs si blocage', 'Bande sonore d''ambiance immersive à télécharger']::text[], ARRAY['60 minutes d''immersion totale en famille', 'Indices progressifs si blocage', 'Bande sonore d''ambiance immersive à télécharger']::text[], 'prod-crit-2', 'Réf-122'),
  ('prod-crit-3', 'prod-crit-3', 'Jeu de Stratégie Déductive & Échecs Évolutifs ''Stratégos''', 'Jeu de Stratégie Déductive & Échecs Évolutifs ''Stratégos''', 'لعبة الاستراتيجية الاستنتاجية والشطرنج التطويري ''ستراتيغوس''', 289, 289, 370, 370, 'esprit-critique-resolution-problemes', 'esprit-critique-resolution-problemes', 'Esprit critique et résolution de problèmes', 'التفكير النقدي وحل المشكلات', 'https://images.unsplash.com/photo-1529699211952-734e80c4d42b?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1529699211952-734e80c4d42b?q=80&w=1000&auto=format&fit=crop']::text[], 'Plateau d''échecs magnétique en bois avec cartes de missions tactiques pour apprendre à prévoir 3 coups d''avance et adapter sa stratégie en temps réel.', 'لعبة لوحية استراتيجية حديثة تطور مهارات التخطيط بعيد المدى، توقع تحركات الخصم، واتخاذ القرارات تحت الضغط المنطقي.', 'Bois de noyer et érable massif sculpté avec finition feutrine', 'Homologué compétitions jeunes', true, '11 - 12 ans', ARRAY['11 - 12 ans']::text[], '11 - 12 ans', ARRAY['Pièces plombées grand confort de jeu', 'Guide tactique des ouvertures classiques', 'Coffret pliable avec rangement individuel']::text[], ARRAY['Pièces plombées grand confort de jeu', 'Guide tactique des ouvertures classiques', 'Coffret pliable avec rangement individuel']::text[], 'prod-crit-3', 'Réf-123'),
  ('prod-crit-4', 'prod-crit-4', 'Laboratoire d''Enquête Scientifique & Détection de Fausses Nouvelles', 'Laboratoire d''Enquête Scientifique & Détection de Fausses Nouvelles', 'مختبر التحري العلمي وكشف الأخبار الزائفة للناشئين', 339, 339, 440, 440, 'esprit-critique-resolution-problemes', 'esprit-critique-resolution-problemes', 'Esprit critique et résolution de problèmes', 'التفكير النقدي وحل المشكلات', 'https://images.unsplash.com/photo-1532094349884-543bc11b234d?q=80&w=1000&auto=format&fit=crop', ARRAY['https://images.unsplash.com/photo-1532094349884-543bc11b234d?q=80&w=1000&auto=format&fit=crop']::text[], 'Jeu d''investigation moderne où l''adolescent analyse des sources, croise des données scientifiques et débusque les pièges cognitifs et biais médiatiques.', 'طقم تحرٍ مذهل يحتوي على أدوات فحص بصري، مجهر جيب، وتمارين لكشف الخدع البصرية، والتفكير النقدي، والتأكد من صحة المعلومات.', 'Dossiers d''enquête réalistes, réactifs chimiques sûrs & loupe', 'Développé avec des chercheurs en sciences cognitives', true, '13 - 15 ans', ARRAY['13 - 15 ans']::text[], '13 - 15 ans', ARRAY['Apprentissage de la méthode scientifique rigoureuse', 'Développe le discernement face aux réseaux sociaux', '5 grandes affaires d''enquête passionnantes']::text[], ARRAY['Apprentissage de la méthode scientifique rigoureuse', 'Développe le discernement face aux réseaux sociaux', '5 grandes affaires d''enquête passionnantes']::text[], 'prod-crit-4', 'Réf-124')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.site_settings (id, whatsapp_phone, whatsapp_enabled, whatsapp_position, instagram_url)
VALUES (
  'default',
  '+212600000000',
  true,
  'right',
  'https://instagram.com/teflook'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.checkout_fields (
  id, field_key, label, label_fr, label_ar, field_type, placeholder, placeholder_fr, placeholder_ar,
  required, is_required, enabled, is_enabled, display_order, is_system, options
)
VALUES
  ('field-full-name', 'full_name', 'Nom et prénom', 'Nom et prénom', 'الاسم الكامل', 'text', 'Ex: Fatima Zahra Alami', 'Ex: Fatima Zahra Alami', 'مثال: فاطمة الزهراء العلمي', true, true, true, true, 1, true, '[]'::jsonb),
  ('field-phone', 'phone', 'Numéro de téléphone portable', 'Numéro de téléphone portable', 'رقم الهاتف المحمول', 'text', '06 XX XX XX XX', '06 XX XX XX XX', '06 XX XX XX XX', true, true, true, true, 2, true, '[]'::jsonb),
  ('field-city', 'city', 'Ville de livraison', 'Ville de livraison', 'مدينة التوصيل', 'select', 'Sélectionnez votre ville', 'Sélectionnez votre ville', 'اختر مدينتك', true, true, true, true, 3, true, '["Casablanca","Rabat","Marrakech","Tanger","Fès","Agadir","Meknès","Oujda","Kénitra","Tétouan","Salé","Mohammédia","El Jadida","Nador","Béni Mellal","Autre ville au Maroc"]'::jsonb),
  ('field-neighborhood', 'neighborhood', 'Quartier / Secteur', 'Quartier / Secteur', 'الحي أو المنطقة', 'text', 'Ex: Maârif, Agdal...', 'Ex: Maârif, Agdal...', 'مثال: المعاريف، أكدال...', false, false, true, true, 4, true, '[]'::jsonb),
  ('field-address', 'address', 'Adresse de livraison complète', 'Adresse de livraison complète', 'عنوان التوصيل الكامل', 'textarea', 'Rue, numéro de porte, étage, résidence...', 'Rue, numéro de porte, étage, résidence...', 'الشارع، رقم الباب، الطابق، الإقامة...', true, true, true, true, 5, true, '[]'::jsonb),
  ('field-notes', 'notes', 'Instructions de livraison', 'Instructions de livraison', 'ملاحظات التوصيل', 'textarea', 'Créneau préféré, point de repère...', 'Créneau préféré, point de repère...', 'الوقت المفضل، معلم قريب...', false, false, false, false, 6, true, '[]'::jsonb),
  ('field-gift-wrap', 'gift_wrap', 'Emballage cadeau offert', 'Emballage cadeau offert', 'تغليف هدية مجاني', 'checkbox', 'Ajouter un emballage cadeau soigné', 'Ajouter un emballage cadeau soigné', 'إضافة تغليف هدية أنيق', false, false, false, false, 7, false, '[]'::jsonb)
ON CONFLICT (field_key) DO NOTHING;

INSERT INTO public.marketing_metrics (id, ad_spend_mad, brand_searches, rewards_engagements, account_activations)
VALUES ('30d', 0, 0, 0, 0)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.instagram_preview_profile (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;
