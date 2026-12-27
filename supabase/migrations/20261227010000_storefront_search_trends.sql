BEGIN;

CREATE INDEX IF NOT EXISTS analytics_storefront_read_idx
  ON public.analytics_events (created_at DESC)
  WHERE event_type = 'page_view' AND (page_path LIKE '/product/%' OR page_path LIKE '/guides/%');

CREATE FUNCTION public.storefront_search_trends()
RETURNS TABLE (path text, reads bigint)
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  WITH visits AS (
    SELECT CASE WHEN page_path LIKE '/product/%' THEN regexp_replace(page_path, '/ar$', '') ELSE page_path END AS path, session_id,
      CASE WHEN page_path LIKE '/product/%' THEN 'product' ELSE 'guide' END AS kind
    FROM public.analytics_events
    WHERE event_type = 'page_view'
      AND created_at >= now() - interval '30 days'
      AND (page_path LIKE '/product/%' OR page_path LIKE '/guides/%')
  ), totals AS (
    SELECT visits.path, kind, count(DISTINCT session_id) AS reads
    FROM visits GROUP BY visits.path, kind
  ), ranked AS (
    SELECT *, row_number() OVER (PARTITION BY kind ORDER BY reads DESC, path) AS rank
    FROM totals
  )
  SELECT ranked.path, ranked.reads FROM ranked WHERE rank <= 30 ORDER BY ranked.reads DESC, ranked.path;
$$;

REVOKE ALL ON FUNCTION public.storefront_search_trends() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storefront_search_trends() TO service_role;

COMMIT;
