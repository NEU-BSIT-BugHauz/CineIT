// CineIT Supabase configuration. The publishable key is intended for browser use.
// Never put a Supabase service_role or secret key in frontend code.
const cineitSupabaseUrl = "https://awutexitntzxeyrxzoim.supabase.co";
const cineitSupabaseKey = "sb_publishable_N0NW4Kaea2uWRloFuSfhOQ_gMM5fdax";
window.cineitSupabase = window.supabase.createClient(cineitSupabaseUrl, cineitSupabaseKey,
  window.cineitPasswordRecovery === true ? {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: true,
      storageKey: "cineit-password-recovery" }
  } : undefined
);



window.cineitCreateIsolatedAuth = () => window.supabase.createClient(
  cineitSupabaseUrl,
  cineitSupabaseKey,
  { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false,
    storageKey: "cineit-admin-login-temporary" } }
);
