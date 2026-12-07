-- ============================================================================
-- TefLook C-Suite Workspace Mode Switcher RBAC Support
-- Adds `can_use_mode_switcher` boolean (default false) to `public.admin_staff_roles`
-- Safe & Idempotent: Run once in Supabase Dashboard > SQL Editor
-- ============================================================================

ALTER TABLE public.admin_staff_roles
  ADD COLUMN IF NOT EXISTS can_use_mode_switcher BOOLEAN NOT NULL DEFAULT false;
