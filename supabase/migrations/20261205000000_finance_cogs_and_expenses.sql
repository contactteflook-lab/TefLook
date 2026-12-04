-- ============================================================================
-- TefLook Finance & COD E-Commerce KPIs Migration
--   1. Add cost_price (COGS in MAD) to public.products
--   2. Create public.business_expenses table with Admin CRUD RLS policies
-- Safe & Idempotent: ready for Supabase Dashboard > SQL Editor
-- ============================================================================

-- 1. Product COGS (Cost of Goods Sold)
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS cost_price NUMERIC(10, 2) NOT NULL DEFAULT 0;

-- 2. Business Expenses Table (Ads, Shipping, Packaging, Software, Other)
CREATE TABLE IF NOT EXISTS public.business_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('ads', 'shipping', 'packaging', 'software', 'other')),
  amount NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_business_expenses_date ON public.business_expenses(expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_business_expenses_category ON public.business_expenses(category);

ALTER TABLE public.business_expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admin full CRUD on business_expenses" ON public.business_expenses;
CREATE POLICY "Admin full CRUD on business_expenses"
  ON public.business_expenses
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.admin_staff_roles r
      WHERE r.user_id = auth.uid() AND r.is_active = true
    )
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.admin_staff_roles r
      WHERE r.user_id = auth.uid() AND r.is_active = true
    )
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
    OR lower(coalesce(auth.jwt() ->> 'email', '')) IN ('akmahdi085@gmail.com', 'contact.teflook@gmail.com')
  );
