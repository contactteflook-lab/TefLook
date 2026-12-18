BEGIN;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS checkout_idempotency_key uuid UNIQUE,
  ADD COLUMN IF NOT EXISTS checkout_request_hash text;

-- Storefront submissions use service-role handlers so direct API calls cannot
-- bypass their validation, moderation or rate limits.
DROP POLICY IF EXISTS "Allow public insert orders" ON public.orders;
DROP POLICY IF EXISTS "Allow public insert on product_reviews" ON public.product_reviews;
DROP POLICY IF EXISTS "Allow public insert contact_messages" ON public.contact_messages;
DROP POLICY IF EXISTS "Allow public contact insert" ON public.contact_messages;
DROP POLICY IF EXISTS "Allow public insert newsletter" ON public.newsletter_subscribers;
DROP POLICY IF EXISTS "Allow public newsletter signup" ON public.newsletter_subscribers;

CREATE OR REPLACE FUNCTION public.create_public_cod_order(
  p_key uuid,
  p_hash text,
  p_order jsonb,
  p_reservations jsonb,
  p_coupon jsonb,
  p_shipping_settings jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  saved public.orders%ROWTYPE;
  product public.products%ROWTYPE;
  coupon public.coupons%ROWTYPE;
  reservation jsonb;
  snapshot jsonb;
  shipping jsonb;
  quantity integer;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_key::text, 0));
  SELECT * INTO saved FROM public.orders WHERE checkout_idempotency_key = p_key;
  IF FOUND THEN
    IF saved.checkout_request_hash IS DISTINCT FROM p_hash THEN
      RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'checkout_key_conflict';
    END IF;
    RETURN jsonb_build_object('id', saved.id, 'createdAt', saved.created_at, 'replayed', true);
  END IF;

  SELECT shipping_settings INTO shipping FROM public.site_settings WHERE id = 'default' FOR SHARE;
  IF coalesce(shipping, 'null'::jsonb) IS DISTINCT FROM coalesce(p_shipping_settings, 'null'::jsonb) THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'checkout_quote_changed';
  END IF;

  FOR reservation IN SELECT value FROM jsonb_array_elements(p_reservations) ORDER BY value->>'product_id' LOOP
    quantity := (reservation->>'quantity')::integer;
    SELECT * INTO product FROM public.products
      WHERE id::text = reservation->>'product_id' FOR UPDATE;
    IF NOT FOUND OR product.is_active IS DISTINCT FROM true OR product.in_stock IS FALSE
      OR quantity <= 0 OR coalesce(product.stock_quantity, 0) < quantity THEN
      RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'checkout_stock_unavailable';
    END IF;
    SELECT jsonb_object_agg(key, to_jsonb(product)->key) INTO snapshot
      FROM jsonb_object_keys(reservation->'snapshot') AS fields(key);
    IF snapshot IS DISTINCT FROM reservation->'snapshot' THEN
      RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'checkout_quote_changed';
    END IF;
    UPDATE public.products
      SET stock_quantity = stock_quantity - quantity, in_stock = stock_quantity > quantity
      WHERE id = product.id AND stock_quantity >= quantity;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'checkout_stock_unavailable';
    END IF;
  END LOOP;

  IF p_coupon IS NOT NULL AND p_coupon <> 'null'::jsonb THEN
    SELECT * INTO coupon FROM public.coupons WHERE code = p_coupon->>'code' FOR UPDATE;
    IF NOT FOUND OR coupon.is_active IS DISTINCT FROM true
      OR (coupon.expires_at IS NOT NULL AND coupon.expires_at <= clock_timestamp())
      OR (coupon.usage_limit IS NOT NULL AND coupon.used_count >= coupon.usage_limit)
      OR EXISTS (SELECT 1 FROM jsonb_each(p_coupon - 'used_count') AS expected(key, value)
        WHERE to_jsonb(coupon)->expected.key IS DISTINCT FROM expected.value) THEN
      RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'checkout_coupon_changed';
    END IF;
    UPDATE public.coupons SET used_count = used_count + 1 WHERE id = coupon.id;
  END IF;

  INSERT INTO public.orders (
    id, customer_name, customer_phone, customer_city, customer_address, notes, items,
    total_mad, total_amount, shipping_fee, coupon_code, discount_mad, checkout_locale,
    custom_fields, custom_fields_summary, status, payment_method,
    checkout_idempotency_key, checkout_request_hash
  ) VALUES (
    p_order->>'id', p_order->>'name', p_order->>'phone', p_order->>'city',
    p_order->>'address', p_order->>'notes', p_order->'items',
    (p_order->>'total')::numeric, (p_order->>'total')::numeric,
    (p_order->>'shipping')::numeric, p_coupon->>'code', (p_order->>'discount')::numeric,
    p_order->>'locale', (p_order->'customFields') || '{"__stock_deducted":true}'::jsonb,
    p_order->'summary', 'pending', 'COD', p_key, p_hash
  ) RETURNING * INTO saved;

  RETURN jsonb_build_object('id', saved.id, 'createdAt', saved.created_at, 'replayed', false);
END;
$$;

REVOKE ALL ON FUNCTION public.create_public_cod_order(uuid, text, jsonb, jsonb, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_public_cod_order(uuid, text, jsonb, jsonb, jsonb, jsonb)
  TO service_role;

COMMIT;
