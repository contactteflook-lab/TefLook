-- ============================================================================
-- TefLook Tracking Pixels & Marketing Analytics Configuration Migration
-- Stores `tracking_pixels` JSONB inside `public.site_settings`
-- Safe & Idempotent: Run once in Supabase Dashboard > SQL Editor
-- ============================================================================

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS tracking_pixels JSONB NOT NULL DEFAULT '{
    "meta_pixel_id": "",
    "meta_enabled": false,
    "meta_capi_token": "",
    "tiktok_pixel_id": "",
    "tiktok_enabled": false,
    "google_ads_id": "",
    "google_ads_conversion_label": "",
    "google_enabled": false,
    "ga4_measurement_id": "",
    "ga4_enabled": false,
    "snapchat_pixel_id": "",
    "snapchat_enabled": false,
    "custom_head_scripts": ""
  }'::jsonb;

INSERT INTO public.site_settings (
  id, whatsapp_phone, whatsapp_enabled, whatsapp_position, instagram_url, tracking_pixels
)
VALUES (
  'default',
  '+212600000000',
  true,
  'right',
  'https://instagram.com/teflook',
  '{
    "meta_pixel_id": "",
    "meta_enabled": false,
    "meta_capi_token": "",
    "tiktok_pixel_id": "",
    "tiktok_enabled": false,
    "google_ads_id": "",
    "google_ads_conversion_label": "",
    "google_enabled": false,
    "ga4_measurement_id": "",
    "ga4_enabled": false,
    "snapchat_pixel_id": "",
    "snapchat_enabled": false,
    "custom_head_scripts": ""
  }'::jsonb
)
ON CONFLICT (id) DO NOTHING;
