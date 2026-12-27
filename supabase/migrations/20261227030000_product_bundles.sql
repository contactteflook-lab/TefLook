BEGIN;

CREATE TABLE IF NOT EXISTS public.product_bundles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title_fr text NOT NULL,
  title_ar text,
  product_ids text[] NOT NULL,
  price_mode text NOT NULL,
  price_value numeric(12, 2) NOT NULL,
  is_active boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- The empty array keeps historical packs readable until they are configured in the new format.
ALTER TABLE public.product_bundles
  ADD COLUMN IF NOT EXISTS title_fr text,
  ADD COLUMN IF NOT EXISTS title_ar text,
  ADD COLUMN IF NOT EXISTS product_ids text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS price_mode text,
  ADD COLUMN IF NOT EXISTS price_value numeric(12, 2),
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT clock_timestamp();

ALTER TABLE public.product_bundles
  ALTER COLUMN title_ar DROP NOT NULL,
  ALTER COLUMN title_ar DROP DEFAULT,
  ALTER COLUMN product_ids DROP DEFAULT,
  ALTER COLUMN is_active SET DEFAULT false,
  ALTER COLUMN updated_at SET DEFAULT clock_timestamp();

DO $$
BEGIN
  -- The historical table requires a unique slug, which the new API does not supply.
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.product_bundles'::regclass
      AND attname = 'slug' AND NOT attisdropped AND NOT atthasdef
  ) THEN
    ALTER TABLE public.product_bundles ALTER COLUMN slug SET DEFAULT gen_random_uuid()::text;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.product_bundles'::regclass
      AND conname = 'product_bundles_checkout_fields_check'
  ) THEN
    -- Enforce the checkout format on new writes while retaining historical rows.
    ALTER TABLE public.product_bundles ADD CONSTRAINT product_bundles_checkout_fields_check CHECK (
      title_fr IS NOT NULL AND length(trim(title_fr)) BETWEEN 1 AND 120
      AND (title_ar IS NULL OR length(trim(title_ar)) BETWEEN 1 AND 120)
      AND product_ids IS NOT NULL AND cardinality(product_ids) BETWEEN 2 AND 10
      AND price_mode IS NOT NULL AND price_mode IN ('fixed', 'percentage')
      AND price_value IS NOT NULL AND price_value > 0
      AND (price_mode = 'fixed' OR price_value < 100)
    ) NOT VALID;
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.product_bundle_items (
  bundle_id uuid NOT NULL REFERENCES public.product_bundles(id) ON DELETE CASCADE,
  product_id text NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  PRIMARY KEY (bundle_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_product_bundles_active_updated_at
  ON public.product_bundles (updated_at DESC) WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_product_bundle_items_product_id
  ON public.product_bundle_items (product_id);

ALTER TABLE public.product_bundles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_bundles FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.product_bundles TO service_role;

ALTER TABLE public.product_bundle_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_bundle_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_bundle_items TO service_role;

DROP POLICY IF EXISTS product_bundle_items_service_role ON public.product_bundle_items;
CREATE POLICY product_bundle_items_service_role ON public.product_bundle_items
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.touch_product_bundle()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS touch_product_bundle ON public.product_bundles;
CREATE TRIGGER touch_product_bundle BEFORE UPDATE ON public.product_bundles
  FOR EACH ROW EXECUTE FUNCTION public.touch_product_bundle();

CREATE OR REPLACE FUNCTION public.create_bundled_cod_order(
  p_key uuid,
  p_hash text,
  p_order jsonb,
  p_reservations jsonb,
  p_coupon jsonb,
  p_shipping_settings jsonb,
  p_ip text,
  p_device text,
  p_country text,
  p_bundles jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  bundle public.product_bundles;
  quote jsonb;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_key::text, 0));
  IF NOT EXISTS (SELECT 1 FROM public.orders WHERE checkout_idempotency_key = p_key) THEN
    FOR quote IN SELECT value FROM jsonb_array_elements(p_bundles) ORDER BY value->>'id' LOOP
      SELECT * INTO bundle FROM public.product_bundles WHERE id = (quote->>'id')::uuid FOR SHARE;
      IF NOT FOUND OR bundle.is_active IS NOT TRUE OR bundle.updated_at IS DISTINCT FROM (quote->>'updated_at')::timestamptz THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'checkout_quote_changed';
      END IF;
    END LOOP;
  END IF;
  RETURN public.create_protected_cod_order(p_key, p_hash, p_order, p_reservations, p_coupon, p_shipping_settings, p_ip, p_device, p_country);
END;
$$;

REVOKE ALL ON FUNCTION public.create_bundled_cod_order(uuid, text, jsonb, jsonb, jsonb, jsonb, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_bundled_cod_order(uuid, text, jsonb, jsonb, jsonb, jsonb, text, text, text, jsonb)
  TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
