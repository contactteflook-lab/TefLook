CREATE TABLE IF NOT EXISTS public.announcement_configuration (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  config jsonb NOT NULL CHECK (
    jsonb_typeof(config) = 'object'
    AND config ?& ARRAY['enabled', 'messages']
    AND jsonb_typeof(config -> 'enabled') = 'boolean'
    AND jsonb_typeof(config -> 'messages') = 'array'
  )
);

ALTER TABLE public.announcement_configuration ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.announcement_configuration FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.announcement_configuration TO service_role;

INSERT INTO public.announcement_configuration (id, config)
VALUES (true, $json$
{
  "enabled": true,
  "messages": [
    {"id": "5c8cc645-5419-4057-8513-958066327ce4", "text": "GRANDIR, JOUER, S'ÉPANOUIR ENSEMBLE", "href": "", "visible": true},
    {"id": "e3210449-f612-44a2-a47f-08e9b184ebcd", "text": "LA CURIOSITÉ SE CULTIVE CHAQUE JOUR", "href": "", "visible": true},
    {"id": "9c84f374-c358-4a01-a6b2-881320af2d5f", "text": "DE PRÉCIEUX MOMENTS PARENT-ENFANT", "href": "", "visible": true},
    {"id": "a5c733d8-f045-4e26-b2e3-5eecb6d0b789", "text": "CHOISIR À HAUTEUR D'ENFANT", "href": "", "visible": true}
  ]
}
$json$::jsonb)
ON CONFLICT (id) DO NOTHING;
