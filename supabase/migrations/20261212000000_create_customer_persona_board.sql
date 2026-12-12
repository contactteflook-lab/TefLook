BEGIN;

CREATE TABLE IF NOT EXISTS public.customer_personas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (btrim(name) <> ''),
  avatar smallint NOT NULL CHECK (avatar BETWEEN 0 AND 9),
  who text NOT NULL DEFAULT '',
  goals text NOT NULL DEFAULT '',
  barriers text NOT NULL DEFAULT '',
  inclusive jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(inclusive) = 'object'),
  lifestyle jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(lifestyle) = 'object'),
  is_primary boolean NOT NULL DEFAULT false,
  x double precision NOT NULL,
  y double precision NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS customer_personas_one_primary
  ON public.customer_personas (is_primary) WHERE is_primary;

CREATE TABLE IF NOT EXISTS public.customer_persona_board_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('note', 'frame')),
  title text NOT NULL CHECK (btrim(title) <> ''),
  body text NOT NULL DEFAULT '',
  x double precision NOT NULL,
  y double precision NOT NULL,
  width integer NOT NULL CHECK (width BETWEEN 160 AND 3000),
  height integer NOT NULL CHECK (height BETWEEN 120 AND 2000)
);

CREATE TABLE IF NOT EXISTS public.customer_persona_routines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  persona_id uuid NOT NULL REFERENCES public.customer_personas (id) ON DELETE CASCADE,
  period text NOT NULL CHECK (period IN ('daily', 'week', 'weekend', 'summer', 'winter', 'school')),
  time_of_day text NOT NULL CHECK (time_of_day IN ('morning', 'afternoon', 'evening')),
  title text NOT NULL CHECK (btrim(title) <> ''),
  bullets text[] NOT NULL CHECK (cardinality(bullets) BETWEEN 1 AND 10)
);
CREATE INDEX IF NOT EXISTS customer_persona_routines_persona_idx
  ON public.customer_persona_routines (persona_id);

CREATE TABLE IF NOT EXISTS public.customer_persona_predictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  persona_id uuid NOT NULL REFERENCES public.customer_personas (id) ON DELETE RESTRICT,
  question text NOT NULL CHECK (btrim(question) <> ''),
  hypothesis text NOT NULL CHECK (btrim(hypothesis) <> ''),
  rationale text NOT NULL CHECK (btrim(rationale) <> ''),
  test text NOT NULL CHECK (btrim(test) <> ''),
  source text NOT NULL CHECK (source IN ('gemini', 'fallback')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_persona_predictions_persona_idx
  ON public.customer_persona_predictions (persona_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS public.customer_persona_remarks (
  prediction_id uuid PRIMARY KEY REFERENCES public.customer_persona_predictions (id) ON DELETE CASCADE,
  verdict text NOT NULL CHECK (verdict IN ('s7i7a', 'ghalta')),
  remark text NOT NULL CHECK (btrim(remark) <> ''),
  reviewer_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_persona_remarks_recent_idx
  ON public.customer_persona_remarks (updated_at DESC, prediction_id DESC);

CREATE TABLE IF NOT EXISTS public.customer_persona_board_seed (
  singleton boolean PRIMARY KEY CHECK (singleton)
);

-- Access is through the admin API, which verifies the staff session and permissions.
ALTER TABLE public.customer_personas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_persona_board_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_persona_routines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_persona_predictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_persona_remarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_persona_board_seed ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.customer_personas, public.customer_persona_board_items,
  public.customer_persona_routines, public.customer_persona_predictions,
  public.customer_persona_remarks, public.customer_persona_board_seed
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.customer_personas, public.customer_persona_remarks TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_persona_board_items,
  public.customer_persona_routines TO service_role;
GRANT SELECT, INSERT ON public.customer_persona_predictions, public.customer_persona_board_seed TO service_role;

CREATE OR REPLACE FUNCTION public.seed_customer_persona_board()
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  salma_id uuid := '37f874e5-b47e-4401-96ae-eda4fbdbc6dc';
  yassine_id uuid := 'e6bfa8c6-a2de-4396-b16a-debd073ee2d2';
BEGIN
  INSERT INTO public.customer_persona_board_seed (singleton) VALUES (true) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM public.customer_personas) THEN RETURN; END IF;

  INSERT INTO public.customer_personas (id, name, avatar, who, goals, barriers, inclusive, lifestyle, is_primary, x, y)
  VALUES
    (salma_id, 'Salma Benali', 0, '33 ans, salariée et mère d’un enfant de 3 ans à Casablanca.',
      E'Proposer un jeu éducatif sans écran.\nTrouver une activité autonome pendant la préparation du dîner.',
      E'Doute sur la solidité et la taille réelle du jouet.\nPeu de temps pour comparer les options.',
      '{"age":"33 ans, enfant de 3 ans","family":"Deux parents actifs","language":"Darija et français","budget":"150–300 DH pour un jouet","digital":"Vidéos démo et commande sur mobile","availability":"Disponible après 18 h"}',
      '{"city":"Casablanca","neighborhood":"Hay Hassani, quartier urbain mixte","income":"Niveau de vie moyen, budget mensuel planifié","platforms":"Instagram, WhatsApp","stores":"Marjane pour les courses, 7wanet pour les dépannages","priorities":"Essentiels en début de mois, un jouet plaisir si le budget le permet","decision":"Salma repère les produits et décide avec son conjoint au-delà de 300 DH","travel":"Sorties familiales près de Casablanca le week-end","online":"Vérifie les vidéos et les avis, préfère le paiement à la livraison"}',
      true, 60, 82),
    (yassine_id, 'Yassine El Amrani', 1, '30 ans, technicien à Tanger et oncle d’une petite de 4 ans.',
      E'Choisir un cadeau utile et adapté à l’âge.\nRecevoir le colis avant sa visite familiale.',
      E'Ne connaît pas les jouets déjà disponibles à la maison.\nCraint un retard de livraison avant le week-end.',
      '{"age":"30 ans, nièce de 4 ans","family":"Achète pour sa nièce","language":"Darija et français","budget":"200–350 DH pour un cadeau","digital":"Achats occasionnels sur mobile","availability":"Consulte les offres le soir"}',
      '{"city":"Tanger","neighborhood":"Bni Makada, quartier résidentiel populaire","income":"Niveau de vie moyen, dépenses variables","platforms":"TikTok, Instagram, WhatsApp","stores":"Carrefour pour les cadeaux, 7wanet pour les achats du quotidien","priorities":"Achat plaisir ponctuel pour les anniversaires","decision":"Yassine choisit après avoir demandé conseil à sa sœur","travel":"Visites familiales vers Tétouan deux fois par mois","online":"Compare les délais, pose une question sur WhatsApp avant de commander"}',
      false, 640, 82);

  INSERT INTO public.customer_persona_board_items (kind, title, body, x, y, width, height)
  VALUES
    ('frame', 'Profils de départ', '', 24, 24, 1170, 400),
    ('note', 'À vérifier sur le terrain', 'Est-ce qu’une courte vidéo d’usage réduit les hésitations avant la commande ?', 60, 457, 272, 165);

  INSERT INTO public.customer_persona_routines (persona_id, period, time_of_day, title, bullets)
  VALUES
    (salma_id, 'daily', 'evening', 'Retour à la maison',
      ARRAY['Prépare le repas pendant que son enfant joue.', 'Regarde des démos de jouets sur Instagram après le coucher.']),
    (salma_id, 'school', 'morning', 'Matin de rentrée',
      ARRAY['Prépare le sac et accompagne son enfant à la maternelle.']),
    (yassine_id, 'weekend', 'afternoon', 'Visite familiale',
      ARRAY['Confirme l’heure sur WhatsApp.', 'Apporte un jeu à essayer avec sa nièce.']);
END;
$$;

CREATE OR REPLACE FUNCTION public.set_primary_customer_persona(persona uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(894765101);
  IF NOT EXISTS (SELECT 1 FROM public.customer_personas WHERE id = persona) THEN
    RAISE SQLSTATE 'PT404' USING MESSAGE = 'Persona introuvable.';
  END IF;
  UPDATE public.customer_personas SET is_primary = false WHERE is_primary AND id <> persona;
  UPDATE public.customer_personas SET is_primary = true WHERE id = persona AND NOT is_primary;
END;
$$;

REVOKE ALL ON FUNCTION public.seed_customer_persona_board(), public.set_primary_customer_persona(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seed_customer_persona_board(), public.set_primary_customer_persona(uuid)
  TO service_role;

COMMIT;
