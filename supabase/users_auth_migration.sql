-- ============================================================================
-- Migration: Custom Users & Module Permissions (Option B)
-- Run this in your Supabase SQL Editor to update public.users
-- ============================================================================

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS name TEXT,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS password TEXT,
  ADD COLUMN IF NOT EXISTS role_label TEXT,
  ADD COLUMN IF NOT EXISTS dept TEXT,
  ADD COLUMN IF NOT EXISTS avatar_initials TEXT;

-- Ensure defaults and constraints
ALTER TABLE public.users
  ALTER COLUMN role SET DEFAULT 'staff',
  ALTER COLUMN permissions SET DEFAULT '[]'::jsonb,
  ALTER COLUMN status SET DEFAULT 'active',
  ALTER COLUMN deleted SET DEFAULT FALSE;

-- Unique index on lowercase email for active users
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique_idx
  ON public.users (lower(email))
  WHERE email IS NOT NULL AND deleted = FALSE;

-- ============================================================================
-- Example: Manually insert users in SQL (replace placeholder emails/passwords
-- before running in the Supabase SQL Editor; never commit real credentials)
-- ============================================================================
-- INSERT INTO public.users (
--   id, name, email, password, role, role_label, dept, avatar_initials
-- )
-- VALUES
--   ('usr-admin-01', 'Admin Name', 'admin@example.com', 'CHANGE_ME', 'admin', 'Administrator', 'QAQC', 'AD'),
--   ('usr-staff-01', 'Staff Name', 'staff@example.com', 'CHANGE_ME', 'staff', 'Staff', 'QAQC', 'ST')
-- ON CONFLICT (id) DO NOTHING;