-- Add per-product visibility flags for public storefront controls
-- show_stock_badge: default false (hidden on public storefront unless explicitly enabled)
-- whatsapp_order_enabled: default true (enabled by default, can be disabled per product)

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS show_stock_badge boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS whatsapp_order_enabled boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.products.show_stock_badge IS 'Controls whether the "En stock" badge is displayed on the public storefront';
COMMENT ON COLUMN public.products.whatsapp_order_enabled IS 'Controls whether the "Commander via WhatsApp" button is displayed on the public product page';
