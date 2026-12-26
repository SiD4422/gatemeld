-- 0007_feedback_email_notify.sql
-- Server-only email delivery state for public.feedback_messages (used by Edge Function notify-feedback).

ALTER TABLE public.feedback_messages
  ADD COLUMN IF NOT EXISTS emailed_at timestamptz NULL;

CREATE INDEX IF NOT EXISTS feedback_messages_pending_email_idx
  ON public.feedback_messages (session_id, created_at ASC)
  WHERE emailed_at IS NULL AND is_developer = false;

CREATE INDEX IF NOT EXISTS feedback_messages_emailed_at_idx
  ON public.feedback_messages (emailed_at DESC)
  WHERE emailed_at IS NOT NULL;
