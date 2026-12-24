ALTER TABLE public.announcement_configuration
  ADD COLUMN IF NOT EXISTS product_revision integer NOT NULL DEFAULT 0 CHECK (product_revision >= 0),
  ADD COLUMN IF NOT EXISTS product_config jsonb NOT NULL DEFAULT $json$
  {
    "enabled": true,
    "messages": [
      {"id": "29a35b87-258e-47d8-907a-f054f40b31b3", "text": "SANS ÉCRAN", "href": "", "visible": true},
      {"id": "cfb2bf9d-9b62-4a6f-93be-6a061aa7df13", "text": "ÂGE 3–14 ANS", "href": "", "visible": true},
      {"id": "068be927-df1f-4c09-98ec-56ca8cd4f387", "text": "AUTONOMIE", "href": "", "visible": true},
      {"id": "3439822a-005a-493f-be98-cd6db70b04b5", "text": "CONFIANCE EN SOI", "href": "", "visible": true},
      {"id": "6cb21fe8-1fad-4b2c-9dcc-20dbcce81078", "text": "LIVRAISON MAROC", "href": "", "visible": true},
      {"id": "1d502890-a7e9-4815-aa81-a11bb0c75b05", "text": "PAIEMENT À LA LIVRAISON", "href": "", "visible": true}
    ]
  }
  $json$::jsonb CHECK (
    jsonb_typeof(product_config) = 'object'
    AND product_config ?& ARRAY['enabled', 'messages']
    AND jsonb_typeof(product_config -> 'enabled') = 'boolean'
    AND jsonb_typeof(product_config -> 'messages') = 'array'
  );
