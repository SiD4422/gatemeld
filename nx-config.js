/* Public client configuration. Cloud accounts are OFF while the two Supabase values are empty
   (the app then behaves exactly as before: local demo accounts + Guest).
   `npm run build` regenerates this file from the NX_SUPABASE_URL / NX_SUPABASE_ANON_KEY / NX_OAUTH_PROVIDERS environment variables.
   These values are PUBLIC identifiers by design; protection comes from the row-level-security rules in backend/supabase/. Never put a service_role key here. */
window.NX_CONFIG = {
  supabaseUrl: 'https://quvepkytbyjppbmwzpwp.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF1dmVwa3l0YnlqcHBibXd6cHdwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgwNjg5MTMsImV4cCI6MjExMzY0NDkxM30.p8O7Zzf_cRo7ibxzlWpZXzy61-y6k5YkNKRu5f1fdZU',
  oauthProviders: []
};
