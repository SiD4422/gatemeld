// Supabase Edge Function entry point for sending feedback email notifications via Resend.
// Deploy: npx supabase functions deploy notify-feedback --no-verify-jwt
// Secret: npx supabase secrets set RESEND_API_KEY=re_... FEEDBACK_TO_EMAIL=nodexi.official@gmail.com
import { handle } from './handler.mjs';

Deno.serve((req: Request) => handle(req, {
  SUPABASE_URL: Deno.env.get('SUPABASE_URL') ?? '',
  SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  RESEND_API_KEY: Deno.env.get('RESEND_API_KEY') ?? '',
  RESEND_FROM: Deno.env.get('RESEND_FROM') ?? '',
  FEEDBACK_TO_EMAIL: Deno.env.get('FEEDBACK_TO_EMAIL') ?? 'nodexi.official@gmail.com',
  ALLOWED_ORIGINS: Deno.env.get('ALLOWED_ORIGINS') ?? '',
}));
