-- 0005_feedback.sql
-- Visitor feedback chat backed by Supabase (replaces legacy Firebase dependency).

CREATE TABLE IF NOT EXISTS public.feedback_messages (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id   text NOT NULL CHECK (session_id ~ '^sid_[0-9a-f]{32}$'),
  name         text CHECK (name IS NULL OR char_length(name) <= 60),
  message      text NOT NULL CHECK (char_length(btrim(message)) BETWEEN 1 AND 500),
  is_developer boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS feedback_messages_session_created_idx
  ON public.feedback_messages (session_id, created_at ASC);

ALTER TABLE public.feedback_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.feedback_messages FROM anon, authenticated;
GRANT INSERT (session_id, name, message) ON TABLE public.feedback_messages TO anon, authenticated;

DROP POLICY IF EXISTS "submit feedback message" ON public.feedback_messages;
CREATE POLICY "submit feedback message"
  ON public.feedback_messages FOR INSERT
  TO anon, authenticated
  WITH CHECK (is_developer = false);

CREATE OR REPLACE FUNCTION public.get_feedback_messages(p_session_id text)
RETURNS TABLE (
  id           uuid,
  session_id   text,
  name         text,
  message      text,
  is_developer boolean,
  created_at   timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT f.id, f.session_id, f.name, f.message, f.is_developer, f.created_at
  FROM public.feedback_messages AS f
  WHERE f.session_id = p_session_id
    AND p_session_id ~ '^sid_[0-9a-f]{32}$'
  ORDER BY f.created_at DESC
  LIMIT 50;
$$;

REVOKE ALL ON FUNCTION public.get_feedback_messages(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_feedback_messages(text) TO anon, authenticated;

COMMENT ON TABLE public.feedback_messages IS 'Visitor feedback messages scoped per random 128-bit session_id.';
