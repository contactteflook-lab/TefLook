-- ============================================================================
-- TefLook Shopify-like Admin CMS Migration:
--   1. Advanced Inventory & Stock Management (products.stock_quantity, variants)
--   2. Dynamic FAQ Management (faqs: home & per-product)
--   3. Promo Codes & Coupons System (coupons + orders.coupon_code/discount_mad)
-- Safe & Idempotent: ready for Supabase Dashboard > SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. PRODUCTS INVENTORY & VARIANTS COLUMNS
-- ============================================================================
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS stock_quantity INTEGER NOT NULL DEFAULT 25,
  ADD COLUMN IF NOT EXISTS variants JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS compare_at_price_mad NUMERIC;

-- ============================================================================
-- 2. DYNAMIC FAQS TABLE (Home Page & Per-Product)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.faqs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope TEXT NOT NULL DEFAULT 'home' CHECK (scope IN ('home', 'product')),
  product_id TEXT,
  question_fr TEXT NOT NULL,
  question_ar TEXT NOT NULL DEFAULT '',
  answer_fr TEXT NOT NULL,
  answer_ar TEXT NOT NULL DEFAULT '',
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  show_whatsapp_cta BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_faqs_scope_product_order
  ON public.faqs(scope, product_id, display_order);

ALTER TABLE public.faqs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read active faqs" ON public.faqs;
CREATE POLICY "Allow public read active faqs"
  ON public.faqs FOR SELECT USING (true);

DROP POLICY IF EXISTS "Allow authenticated manage faqs" ON public.faqs;
CREATE POLICY "Allow authenticated manage faqs"
  ON public.faqs FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Seed initial global Home Page FAQs (only if table is empty)
INSERT INTO public.faqs (scope, product_id, question_fr, question_ar, answer_fr, answer_ar, display_order, is_active, show_whatsapp_cta)
SELECT * FROM (
  VALUES
    (
      'home',
      NULL::text,
      'Comment fonctionne la livraison et le paiement ?',
      'كيف يعمل الدفع والتوصيل؟',
      'Chez TefLook, vous commandez en toute sérénité grâce au Paiement à la Livraison (Cash on Delivery). Aucune carte bancaire n''est demandée en ligne : vous réglez en espèces directement au livreur après réception et vérification de votre colis. La livraison est rapide en 24h à 48h partout au Maroc.',
      'في تيفلوك، تطلبون بكل أمان واطمئنان عبر خدمة الدفع عند الاستلام. لا حاجة لاستخدام البطاقة البنكية عبر الإنترنت: تدفعون نقداً مباشرة للموزع بعد استلام ومعاينة طلبيتكم. التوصيل سريع خلال 24 إلى 48 ساعة إلى جميع مدن المغرب.',
      1,
      true,
      false
    ),
    (
      'home',
      NULL::text,
      'Quel est l''âge recommandé pour les kits TefLook ?',
      'ما هو العمر الموصى به لمجموعات تيفلوك؟',
      'Nos jeux et outils pédagogiques couvrent chaque étape clé de l''enfance et de l''adolescence, répartis en 4 tranches d''âge : 5 - 6 ans, 7 - 10 ans, 11 - 12 ans et 13 - 15 ans. Chaque fiche produit indique précisément l''âge conseillé.',
      'تغطي ألعابنا وأدواتنا التربوية مختلف مراحل نمو الطفل والمراهق عبر 4 فئات عمرية مدروسة: 5 - 6 سنوات، 7 - 10 سنوات، 11 - 12 سنة، و13 - 15 سنة. يوضح كل منتج الفئة العمرية الأنسب له.',
      2,
      true,
      false
    ),
    (
      'home',
      NULL::text,
      'Quels sont les bénéfices pour le développement de mon enfant ?',
      'ما هي فوائد المنتج لتنمية طفلي؟',
      'Chaque création TefLook cible des compétences essentielles : motricité fine, concentration, gestion des émotions, autonomie quotidienne, confiance sociale, créativité et pensée logique. Des jeux sans écran pensés pour faire grandir l''enfant.',
      'تستهدف منتجات تيفلوك مهارات أساسية في شخصية الطفل: المهارات الحركية الدقيقة، التركيز، الذكاء العاطفي، الاستقلالية اليومية، الثقة بالنفس، الإبداع والتفكير المنطقي، وذلك عبر اللعب التفاعلي بعيداً عن الشاشات.',
      3,
      true,
      false
    ),
    (
      'home',
      NULL::text,
      'Que faire en cas de problème avec ma commande ?',
      'ماذا أفعل في حال وجود مشكلة في طلبي؟',
      'Votre satisfaction est notre priorité absolue. En cas de question, d''erreur de livraison ou de besoin d''échange/retour, notre équipe marocaine est à votre écoute 7j/7 via WhatsApp.',
      'رضاكم هو أولويتنا القصوى. في حال وجود أي استفسار أو خطأ في التوصيل أو رغبة في الاستبدال والإرجاع، فريقنا في المغرب رهن إشارتكم طوال أيام الأسبوع عبر واتساب.',
      4,
      true,
      true
    )
) AS seed(scope, product_id, question_fr, question_ar, answer_fr, answer_ar, display_order, is_active, show_whatsapp_cta)
WHERE NOT EXISTS (SELECT 1 FROM public.faqs WHERE scope = 'home');

-- ============================================================================
-- 3. PROMO CODES & COUPONS SYSTEM
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.coupons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percentage', 'fixed')),
  discount_value NUMERIC(10, 2) NOT NULL CHECK (discount_value > 0),
  min_order_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
  usage_limit INTEGER,
  used_count INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_coupons_code ON public.coupons(code);
CREATE INDEX IF NOT EXISTS idx_coupons_active ON public.coupons(is_active);

ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read active coupons" ON public.coupons;
CREATE POLICY "Allow public read active coupons"
  ON public.coupons FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS "Allow authenticated manage coupons" ON public.coupons;
CREATE POLICY "Allow authenticated manage coupons"
  ON public.coupons FOR ALL TO authenticated USING (true) WITH CHECK (true);

INSERT INTO public.coupons (code, discount_type, discount_value, min_order_amount, usage_limit, used_count, is_active)
VALUES ('TEFLOOK10', 'percentage', 10, 0, NULL, 0, true)
ON CONFLICT (code) DO NOTHING;

-- Track applied coupon & discount amount on orders
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS coupon_code TEXT,
  ADD COLUMN IF NOT EXISTS discount_mad NUMERIC NOT NULL DEFAULT 0;
