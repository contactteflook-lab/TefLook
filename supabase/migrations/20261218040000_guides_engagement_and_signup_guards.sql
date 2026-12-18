BEGIN;

-- Run this file in Account 3 and in the storefront database if they are separate.
DO $migration$
BEGIN
  IF to_regclass('public.seo_guides') IS NOT NULL THEN
    ALTER TABLE public.seo_guides
      ADD COLUMN IF NOT EXISTS is_recommended boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS view_count integer NOT NULL DEFAULT 0;

    CREATE INDEX IF NOT EXISTS seo_guides_recommended_idx
      ON public.seo_guides (is_recommended DESC, view_count DESC, published_at DESC, slug)
      WHERE status = 'published';

    CREATE OR REPLACE FUNCTION public.set_seo_guide_timestamps()
    RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $body$
    BEGIN
      IF TG_OP = 'UPDATE' THEN
        IF (to_jsonb(NEW) - 'view_count') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'view_count') THEN
          RETURN NEW;
        END IF;
      END IF;
      NEW.updated_at := clock_timestamp();
      IF NEW.status = 'published' THEN
        NEW.published_at := COALESCE(NEW.published_at, NEW.updated_at);
      END IF;
      RETURN NEW;
    END;
    $body$;

    CREATE OR REPLACE FUNCTION public.increment_seo_guide_views(guide_slug text)
    RETURNS void LANGUAGE sql SET search_path = '' AS $body$
      UPDATE public.seo_guides SET view_count = view_count + 1
      WHERE slug = guide_slug AND status = 'published' AND view_count < 2147483647;
    $body$;

    REVOKE ALL ON FUNCTION public.increment_seo_guide_views(text) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.increment_seo_guide_views(text) TO service_role;
  END IF;
END;
$migration$;

-- Mirrors src/lib/email-guard.ts for historical rows and serializes newsletter writes.
CREATE OR REPLACE FUNCTION public.teflook_normalize_email(address text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path = '' AS $body$
  SELECT CASE WHEN email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN NULL
    WHEN split_part(email, '@', 2) IN ('gmail.com', 'googlemail.com')
      THEN nullif(replace(split_part(split_part(email, '@', 1), '+', 1), '.', ''), '') || '@gmail.com'
    ELSE email END
  FROM (SELECT lower(regexp_replace(address, '^[[:space:]]+|[[:space:]]+$', '', 'g')) AS email) cleaned;
$body$;

DO $migration$
BEGIN
  IF to_regclass('public.newsletter_subscribers') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS newsletter_normalized_email_idx
      ON public.newsletter_subscribers (public.teflook_normalize_email(email));

    CREATE OR REPLACE FUNCTION public.subscribe_newsletter_email(address text, signup_source text)
    RETURNS void LANGUAGE plpgsql SET search_path = '' AS $body$
    DECLARE
      canonical text := public.teflook_normalize_email(address);
    BEGIN
      IF canonical IS NULL THEN RETURN; END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended(canonical, 72471));
      IF EXISTS (SELECT 1 FROM public.newsletter_subscribers
                  WHERE public.teflook_normalize_email(email) = canonical) THEN
        RETURN;
      END IF;
      INSERT INTO public.newsletter_subscribers(email, status, source)
      VALUES (canonical, 'active', signup_source) ON CONFLICT (email) DO NOTHING;
    END;
    $body$;

    REVOKE ALL ON FUNCTION public.subscribe_newsletter_email(text, text) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.subscribe_newsletter_email(text, text) TO service_role;
  END IF;

  IF to_regclass('public.coupons') IS NOT NULL AND to_regclass('public.orders') IS NOT NULL THEN
    ALTER TABLE public.coupons ADD COLUMN IF NOT EXISTS first_order_only boolean DEFAULT false;

    CREATE INDEX IF NOT EXISTS orders_redeemed_coupon_idx ON public.orders (coupon_code)
      WHERE coupon_code IS NOT NULL AND status IS DISTINCT FROM 'cancelled';

    CREATE OR REPLACE FUNCTION public.teflook_moroccan_phone(phone text)
    RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path = '' AS $body$
      SELECT CASE WHEN national ~ '^[5-8][0-9]{8}$' THEN '212' || national END
      FROM (SELECT regexp_replace(
        regexp_replace(translate(phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^0-9]', '', 'g'),
        '^(00212|212)0?|^0', '') AS national) cleaned;
    $body$;

    CREATE OR REPLACE FUNCTION public.teflook_order_emails(fields jsonb, summary jsonb, email_keys text[])
    RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = '' AS $body$
      SELECT coalesce(array_agg(DISTINCT address) FILTER (WHERE address IS NOT NULL), '{}'::text[])
      FROM (
        SELECT public.teflook_normalize_email(value) AS address
        FROM jsonb_each_text(CASE WHEN jsonb_typeof(fields) = 'object' THEN fields ELSE '{}'::jsonb END)
        WHERE key = ANY(email_keys) OR key ~* '(email|e_mail|courriel)'
        UNION ALL
        SELECT public.teflook_normalize_email(entry->>'value')
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(summary) = 'array' THEN summary ELSE '[]'::jsonb END) AS items(entry)
        WHERE entry->>'key' = ANY(email_keys)
          OR concat_ws(' ', entry->>'key', entry->>'labelFr', entry->>'labelAr') ~* '(e[-_ ]?mail|courriel|بريد)'
      ) candidates;
    $body$;

    CREATE OR REPLACE FUNCTION public.teflook_limit_first_coupon()
    RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $body$
    DECLARE
      restricted boolean;
      phone text;
      emails text[];
      email_keys text[] := ARRAY['email'];
    BEGIN
      -- The coupon row lock serializes redemptions, including calls to create_public_cod_order.
      SELECT first_order_only INTO restricted FROM public.coupons WHERE code = NEW.coupon_code FOR UPDATE;
      IF restricted IS DISTINCT FROM true THEN RETURN NEW; END IF;
      IF to_regclass('public.checkout_fields') IS NOT NULL THEN
        SELECT coalesce(array_agg(field_key), '{}'::text[]) || email_keys INTO email_keys
          FROM public.checkout_fields WHERE field_type = 'email';
      END IF;
      phone := public.teflook_moroccan_phone(NEW.customer_phone);
      emails := public.teflook_order_emails(NEW.custom_fields, NEW.custom_fields_summary, email_keys);
      IF EXISTS (
        SELECT 1 FROM public.orders AS redeemed
        WHERE redeemed.coupon_code = NEW.coupon_code AND redeemed.status IS DISTINCT FROM 'cancelled'
          AND (public.teflook_moroccan_phone(redeemed.customer_phone) = phone
            OR public.teflook_order_emails(redeemed.custom_fields, redeemed.custom_fields_summary, email_keys) && emails)
      ) THEN
        RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'checkout_first_coupon_used';
      END IF;
      RETURN NEW;
    END;
    $body$;

    DROP TRIGGER IF EXISTS teflook_limit_first_coupon ON public.orders;
    CREATE TRIGGER teflook_limit_first_coupon BEFORE INSERT ON public.orders
      FOR EACH ROW WHEN (NEW.coupon_code IS NOT NULL AND NEW.status IS DISTINCT FROM 'cancelled')
      EXECUTE FUNCTION public.teflook_limit_first_coupon();
  END IF;
END;
$migration$;

COMMIT;
