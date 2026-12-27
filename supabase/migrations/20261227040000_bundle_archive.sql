BEGIN;

ALTER TABLE public.product_bundles
  ADD COLUMN IF NOT EXISTS bundle_archived boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS slug text NOT NULL DEFAULT gen_random_uuid()::text,
  DROP CONSTRAINT IF EXISTS product_bundles_checkout_fields_check;

GRANT DELETE ON public.product_bundles TO service_role;

-- Keep historical packs archivable before their checkout fields are migrated.
CREATE OR REPLACE FUNCTION public.validate_product_bundle_checkout_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF (
    NEW.title_fr IS NOT NULL AND length(trim(NEW.title_fr)) BETWEEN 1 AND 120
    AND (NEW.title_ar IS NULL OR length(trim(NEW.title_ar)) BETWEEN 1 AND 120)
    AND NEW.product_ids IS NOT NULL AND cardinality(NEW.product_ids) BETWEEN 2 AND 10
    AND NEW.price_mode IS NOT NULL AND NEW.price_mode IN ('fixed', 'percentage')
    AND NEW.price_value IS NOT NULL AND NEW.price_value > 0
    AND (NEW.price_mode = 'fixed' OR NEW.price_value < 100)
  ) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid bundle checkout fields';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_product_bundle_checkout_fields ON public.product_bundles;
CREATE TRIGGER validate_product_bundle_checkout_fields
  BEFORE INSERT OR UPDATE OF title_fr, title_ar, product_ids, price_mode, price_value, is_active
  ON public.product_bundles FOR EACH ROW
  EXECUTE FUNCTION public.validate_product_bundle_checkout_fields();

DROP POLICY IF EXISTS "Public read active product_bundles" ON public.product_bundles;
CREATE POLICY "Public read active product_bundles" ON public.product_bundles
  FOR SELECT USING (is_active AND NOT bundle_archived);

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
      IF NOT FOUND OR bundle.is_active IS NOT TRUE OR bundle.bundle_archived IS TRUE
        OR bundle.updated_at IS DISTINCT FROM (quote->>'updated_at')::timestamptz THEN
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
