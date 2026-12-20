BEGIN;

CREATE TABLE public.security_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  country_restriction_enabled boolean NOT NULL DEFAULT false,
  country_restriction_mode text NOT NULL DEFAULT 'checkout_only'
    CHECK (country_restriction_mode IN ('checkout_only', 'full_site')),
  allowed_countries text[] NOT NULL DEFAULT ARRAY['MA']
    CHECK (cardinality(allowed_countries) BETWEEN 1 AND 250
      AND array_to_string(allowed_countries, ',') ~ '^[A-Z]{2}(,[A-Z]{2})*$'
      AND array_position(allowed_countries, NULL) IS NULL),
  max_orders_per_device_window integer NOT NULL DEFAULT 2 CHECK (max_orders_per_device_window BETWEEN 1 AND 100),
  device_window_minutes integer NOT NULL DEFAULT 20 CHECK (device_window_minutes BETWEEN 1 AND 1440),
  max_orders_per_ip_hour integer NOT NULL DEFAULT 3 CHECK (max_orders_per_ip_hour BETWEEN 1 AND 100),
  duplicate_cooldown_minutes integer NOT NULL DEFAULT 10 CHECK (duplicate_cooldown_minutes BETWEEN 0 AND 1440),
  block_fake_ma_phones boolean NOT NULL DEFAULT true
);

INSERT INTO public.security_settings DEFAULT VALUES;

CREATE TABLE public.security_blocklist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN ('ip', 'device', 'phone')),
  value text NOT NULL CHECK (length(value) BETWEEN 1 AND 80),
  reason text CHECK (length(reason) <= 250),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (type, value)
);

ALTER TABLE public.security_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_blocklist ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.security_settings, public.security_blocklist FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.security_settings TO service_role;
GRANT SELECT, INSERT, DELETE ON public.security_blocklist TO service_role;

ALTER TABLE public.orders
  ADD COLUMN client_ip text,
  ADD COLUMN client_device_id text,
  ADD COLUMN client_country text,
  ADD COLUMN risk_flag text,
  ADD COLUMN risk_reason text;

CREATE FUNCTION public.normalize_security_phone(raw text)
RETURNS text
LANGUAGE sql IMMUTABLE STRICT
SET search_path = ''
AS $$
  WITH cleaned AS (
    SELECT regexp_replace(translate(raw, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
      '[[:space:].()-]', '', 'g') AS phone
  )
  SELECT CASE
    WHEN phone ~ '^0[67][0-9]{8}$' THEN '+212' || substr(phone, 2)
    WHEN phone ~ '^(00|[+])?212[67][0-9]{8}$' THEN '+' || right(phone, 12)
    WHEN phone ~ '^[+]?[0-9]{8,15}$' THEN regexp_replace(phone, '^00|^[+]', '')
  END
  FROM cleaned;
$$;

REVOKE ALL ON FUNCTION public.normalize_security_phone(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.normalize_security_phone(text) TO authenticated, service_role;

CREATE INDEX orders_security_ip_recent_idx ON public.orders (client_ip, created_at DESC)
  WHERE client_ip IS NOT NULL;
CREATE INDEX orders_security_device_recent_idx ON public.orders (client_device_id, created_at DESC)
  WHERE client_device_id IS NOT NULL;
CREATE INDEX orders_security_phone_recent_idx
  ON public.orders (public.normalize_security_phone(customer_phone), created_at DESC);

-- Put the checks and metadata around the existing transaction without duplicating pricing,
-- inventory, coupon rules, or its idempotency behavior.
CREATE FUNCTION public.create_protected_cod_order(
  p_key uuid,
  p_hash text,
  p_order jsonb,
  p_reservations jsonb,
  p_coupon jsonb,
  p_shipping_settings jsonb,
  p_ip text,
  p_device text,
  p_country text
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  settings public.security_settings%ROWTYPE;
  phone text := public.normalize_security_phone(p_order->>'phone');
  lock_key bigint;
  checked_at timestamptz;
  review_reason text;
  result jsonb;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_key::text, 0));
  IF EXISTS (SELECT 1 FROM public.orders WHERE checkout_idempotency_key = p_key) THEN
    RETURN public.create_public_cod_order(p_key, p_hash, p_order, p_reservations, p_coupon, p_shipping_settings);
  END IF;

  SELECT * INTO STRICT settings FROM public.security_settings WHERE id;

  IF settings.block_fake_ma_phones AND (
    phone IS NULL OR phone !~ '^[+]212[67][0-9]{8}$'
    OR right(phone, 8) = repeat(right(phone, 1), 8)
    OR right(phone, 8) IN ('12345678', '87654321', '01234567', '98765432')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PT400', MESSAGE = 'checkout_phone_invalid';
  END IF;

  -- Acquire identity locks consistently across Worker isolates before reading recent orders.
  FOR lock_key IN
    SELECT DISTINCT pg_catalog.hashtextextended(identity, 1) AS key
      FROM unnest(ARRAY['ip:' || p_ip, 'device:' || p_device, 'phone:' || phone]) AS keys(identity)
      WHERE identity IS NOT NULL ORDER BY key
  LOOP
    PERFORM pg_catalog.pg_advisory_xact_lock(lock_key);
  END LOOP;
  checked_at := clock_timestamp();

  IF EXISTS (
    SELECT 1 FROM public.security_blocklist
      WHERE (type, value) IN (('phone', phone), ('ip', p_ip), ('device', p_device))
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PT403', MESSAGE = 'checkout_refused';
  END IF;

  IF (SELECT count(*) FROM (
      SELECT 1 FROM public.orders WHERE client_device_id = p_device
        AND created_at >= checked_at - make_interval(mins => settings.device_window_minutes)
        LIMIT settings.max_orders_per_device_window
    ) AS recent_device) >= settings.max_orders_per_device_window
    OR (SELECT count(*) FROM (
      SELECT 1 FROM public.orders WHERE client_ip = p_ip
        AND created_at >= checked_at - interval '1 hour'
        LIMIT settings.max_orders_per_ip_hour
    ) AS recent_ip) >= settings.max_orders_per_ip_hour
    OR (settings.duplicate_cooldown_minutes > 0 AND EXISTS (
      SELECT 1 FROM public.orders AS previous
        WHERE public.normalize_security_phone(previous.customer_phone) = phone
          AND previous.created_at >= checked_at - make_interval(mins => settings.duplicate_cooldown_minutes)
          AND EXISTS (
            SELECT 1 FROM jsonb_array_elements(
              CASE WHEN jsonb_typeof(previous.items) = 'array' THEN previous.items ELSE '[]'::jsonb END
            ) AS item(line)
              WHERE coalesce(line->>'productId', line->>'product_id', line->>'id') IN (
                SELECT product->>'product_id' FROM jsonb_array_elements(p_reservations) AS products(product)
              )
          )
    )) THEN
    RAISE EXCEPTION USING ERRCODE = 'PT429', MESSAGE = 'checkout_rate_limited';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.orders WHERE client_ip = p_ip
      AND created_at >= checked_at - interval '24 hours'
      AND public.normalize_security_phone(customer_phone) <> phone
  ) THEN
    review_reason := 'Plusieurs numéros sur la même IP en 24 h.';
  END IF;

  result := public.create_public_cod_order(p_key, p_hash, p_order, p_reservations, p_coupon, p_shipping_settings);
  UPDATE public.orders SET
    client_ip = p_ip,
    client_device_id = p_device,
    client_country = p_country,
    risk_flag = CASE WHEN review_reason IS NOT NULL THEN 'review' END,
    risk_reason = review_reason
  WHERE checkout_idempotency_key = p_key;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.create_protected_cod_order(uuid, text, jsonb, jsonb, jsonb, jsonb, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_protected_cod_order(uuid, text, jsonb, jsonb, jsonb, jsonb, text, text, text)
  TO service_role;

COMMIT;
