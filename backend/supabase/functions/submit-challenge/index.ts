// Supabase Edge Function entry point. All logic is in handler.mjs (runtime-neutral, unit/integration tested in Node).
// Deploy:  supabase functions deploy submit-challenge      (SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are provided by Supabase)
// Optional secret: supabase secrets set ALLOWED_ORIGINS=https://your-domain
import { handle } from './handler.mjs';

Deno.serve((req: Request) => handle(req, {
  SUPABASE_URL: Deno.env.get('SUPABASE_URL') ?? '',
  SUPABASE_ANON_KEY: Deno.env.get('SUPABASE_ANON_KEY') ?? '',
  SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  ALLOWED_ORIGINS: Deno.env.get('ALLOWED_ORIGINS') ?? '',
}));
