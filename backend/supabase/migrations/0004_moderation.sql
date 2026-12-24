-- 0004_moderation.sql
-- Display-name character safety constraint + profile reporting table.
-- Run in Supabase SQL Editor (project: nodexi-production).

-- 1. Tighten display_name: allow letters, digits, spaces, underscores, hyphens, dots, apostrophes (1–30 chars).
--    Drop the old unconstrained check first.
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_display_name_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_display_name_safe
  CHECK (
    display_name IS NULL
    OR (
      char_length(display_name) BETWEEN 1 AND 30
      AND display_name ~ '^[A-Za-z0-9 _\-\.'']{1,30}$'
    )
  );

-- 2. Profile reports table (one report per reporter per profile).
CREATE TABLE IF NOT EXISTS public.profile_reports (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reported_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason         text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reporter_id, reported_id)
);

ALTER TABLE public.profile_reports ENABLE ROW LEVEL SECURITY;

-- Authenticated users can insert a report (not their own profile).
CREATE POLICY "insert own report"
  ON public.profile_reports FOR INSERT
  TO authenticated
  WITH CHECK (reporter_id = auth.uid() AND reporter_id <> reported_id);

-- Reporter can read their own reports.
CREATE POLICY "read own reports"
  ON public.profile_reports FOR SELECT
  TO authenticated
  USING (reporter_id = auth.uid());

-- Service role can read all (for moderation dashboard).
-- (service_role bypasses RLS by default — no extra policy needed.)

COMMENT ON TABLE public.profile_reports IS 'User-submitted reports of inappropriate display names or profiles.';
