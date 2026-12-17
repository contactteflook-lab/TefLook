BEGIN;

-- Trusted identities come from Supabase Auth and the server-managed staff table.
-- This is the original Account 3 owner ID seeded by the admin-auth migration.
CREATE OR REPLACE FUNCTION public.teflook_admin_can(modules text[], action text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(auth.uid() = 'd5a064b5-cb3d-46dd-a7cf-500bdb325524'::uuid, false)
    OR EXISTS (
      SELECT 1
      FROM public.admin_staff_roles AS staff
      WHERE staff.user_id = auth.uid() AND staff.is_active
        AND (
          staff.role = 'admin'
          OR EXISTS (
            SELECT 1
            FROM pg_catalog.unnest(modules) AS requested(module_name)
            WHERE COALESCE(
              staff.permissions -> requested.module_name -> action,
              CASE WHEN requested.module_name IN ('contact_messages', 'newsletter')
                THEN staff.permissions -> 'messages' -> action
              END
            ) = 'true'::jsonb
          )
        )
    );
$function$;

REVOKE ALL ON FUNCTION public.teflook_admin_can(text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.teflook_admin_can(text[], text) TO authenticated;

-- Each row lists exactly the legacy permissive policies to replace. Public
-- catalog reads, customer inserts, and existing restrictive policies stay intact.
DO $migration$
DECLARE
  target record;
  old_policy text;
  rule record;
  policy_name text;
  predicate text;
BEGIN
  FOR target IN
    SELECT *
    FROM (VALUES
      ('orders', ARRAY['Allow authenticated manage orders', 'Admin full CRUD on orders'], ARRAY['orders'], ARRAY['orders'], 'delete'),
      ('products', ARRAY['Allow authenticated manage products', 'Admin full CRUD on products'], ARRAY['products'], ARRAY['products'], 'delete'),
      ('categories', ARRAY['Admin full CRUD on categories'], ARRAY['categories'], ARRAY['categories'], 'delete'),
      ('site_settings', ARRAY['Allow authenticated manage site_settings', 'Admin full CRUD on site_settings'], ARRAY['whatsapp_support'], ARRAY['whatsapp_support'], 'admin'),
      ('contact_messages', ARRAY['Allow authenticated manage contact_messages', 'Admin full CRUD on contact_messages'], ARRAY['contact_messages'], ARRAY['contact_messages'], 'delete'),
      ('newsletter_subscribers', ARRAY['Allow authenticated manage newsletter', 'Admin full CRUD on newsletter_subscribers'], ARRAY['newsletter'], ARRAY['newsletter'], 'delete'),
      ('checkout_fields', ARRAY['Allow authenticated manage checkout_fields'], ARRAY['checkout_builder'], ARRAY['checkout_builder'], 'edit'),
      ('analytics_events', ARRAY['Allow authenticated read analytics_events'], ARRAY['funnel_analytics', 'overview'], ARRAY[]::text[], 'admin'),
      ('marketing_metrics', ARRAY['Allow authenticated manage marketing_metrics'], ARRAY['funnel_analytics', 'overview'], ARRAY['funnel_analytics'], 'edit'),
      ('faqs', ARRAY['Allow authenticated manage faqs'], ARRAY['products', 'overview'], ARRAY['products'], 'delete'),
      ('coupons', ARRAY['Allow authenticated manage coupons'], ARRAY['orders', 'overview'], ARRAY['orders'], 'delete'),
      ('instagram_preview_assets', ARRAY['Authenticated manage instagram_preview_assets'], ARRAY['instagram_preview'], ARRAY['instagram_preview'], 'delete'),
      ('instagram_preview_profile', ARRAY['Authenticated manage instagram_preview_profile'], ARRAY['instagram_preview'], ARRAY['instagram_preview'], 'admin'),
      ('product_reviews', ARRAY['Allow authenticated manage product_reviews', 'Admin full CRUD on product_reviews'], ARRAY['reviews'], ARRAY['reviews'], 'delete'),
      ('reviews', ARRAY['Admin full CRUD on reviews'], ARRAY['reviews'], ARRAY['reviews'], 'delete'),
      ('business_expenses', ARRAY['Admin full CRUD on business_expenses'], ARRAY['orders', 'funnel_analytics'], ARRAY['orders', 'funnel_analytics'], 'edit'),
      ('brand_research_items', ARRAY['Admin full CRUD on brand_research_items'], ARRAY['products', 'categories', 'overview'], ARRAY['products', 'categories'], 'delete'),
      ('brand_design_assets', ARRAY['Admin full CRUD on brand_design_assets'], ARRAY['products', 'categories', 'overview'], ARRAY['products', 'categories'], 'delete')
    ) AS tables(table_name, legacy_policies, readers, writers, delete_action)
  LOOP
    -- Account 3 may omit optional modules. Never create their tables here.
    IF pg_catalog.to_regclass(pg_catalog.format('public.%I', target.table_name)) IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE pg_catalog.format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', target.table_name);
    FOREACH old_policy IN ARRAY target.legacy_policies
    LOOP
      EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', old_policy, target.table_name);
    END LOOP;

    FOR rule IN SELECT * FROM (VALUES
      ('SELECT', target.readers, 'view'),
      ('INSERT', target.writers, 'edit'),
      ('UPDATE', target.writers, 'edit'),
      ('DELETE', target.writers, target.delete_action)
    ) AS actions(command_name, modules, required_action)
    LOOP
      policy_name := 'TefLook admin ' || pg_catalog.lower(rule.command_name);
      EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', policy_name, target.table_name);
      -- Analytics ingestion remains a public insert path with no new admin mutation policy.
      IF target.table_name = 'analytics_events' AND rule.command_name <> 'SELECT' THEN
        CONTINUE;
      END IF;
      predicate := pg_catalog.format(
        '(SELECT public.teflook_admin_can(%L::text[], %L))',
        rule.modules, rule.required_action
      );
      IF rule.command_name <> 'SELECT' THEN
        predicate := predicate || pg_catalog.format(
          ' AND (SELECT public.teflook_admin_can(%L::text[], ''view''))', target.readers
        );
      END IF;
      EXECUTE pg_catalog.format(
        'CREATE POLICY %I ON public.%I FOR %s TO authenticated %s',
        policy_name, target.table_name, rule.command_name,
        CASE rule.command_name
          WHEN 'INSERT' THEN pg_catalog.format('WITH CHECK (%s)', predicate)
          WHEN 'UPDATE' THEN pg_catalog.format('USING (%s) WITH CHECK (%s)', predicate, predicate)
          ELSE pg_catalog.format('USING (%s)', predicate)
        END
      );
    END LOOP;
  END LOOP;

  IF pg_catalog.to_regclass('public.admin_push_subscriptions') IS NOT NULL THEN
    ALTER TABLE public.admin_push_subscriptions ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "Staff manage own push subscriptions" ON public.admin_push_subscriptions;
    REVOKE ALL ON public.admin_push_subscriptions FROM PUBLIC, anon, authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_push_subscriptions TO service_role;
  END IF;

  IF pg_catalog.to_regclass('storage.objects') IS NOT NULL THEN
    -- Research uploads and deletes now pass through the server ownership check.
    DROP POLICY IF EXISTS "Admin upload access for research-assets" ON storage.objects;
    DROP POLICY IF EXISTS "Admin update access for research-assets" ON storage.objects;
    DROP POLICY IF EXISTS "Admin delete access for research-assets" ON storage.objects;
  END IF;
END;
$migration$;

COMMIT;
