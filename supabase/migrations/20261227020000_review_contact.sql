BEGIN;

CREATE TABLE public.product_review_contacts (
  review_id uuid PRIMARY KEY REFERENCES public.product_reviews(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (length(email) BETWEEN 3 AND 254)
);

ALTER TABLE public.product_review_contacts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_review_contacts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_review_contacts TO service_role;

CREATE FUNCTION public.create_review_with_contact(p_review jsonb, p_email text)
RETURNS TABLE (id uuid, created_at timestamptz)
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  input public.product_reviews := jsonb_populate_record(NULL::public.product_reviews, p_review);
  saved public.product_reviews;
BEGIN
  INSERT INTO public.product_reviews (
    product_id, product_handle, author_name, author_role, rating, comment,
    is_verified, is_active, image_urls, image_url
  ) VALUES (
    input.product_id, input.product_handle, input.author_name, input.author_role, input.rating, input.comment,
    input.is_verified, input.is_active, coalesce(input.image_urls, '{}'), input.image_url
  ) RETURNING * INTO saved;
  INSERT INTO public.product_review_contacts (review_id, email) VALUES (saved.id, p_email);
  RETURN QUERY SELECT saved.id, saved.created_at;
END;
$$;

REVOKE ALL ON FUNCTION public.create_review_with_contact(jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_review_with_contact(jsonb, text) TO service_role;

COMMIT;
