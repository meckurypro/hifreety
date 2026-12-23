// lib/googleEnabled.ts (server)
// Is Google switched on in Supabase (Authentication > Sign In / Providers)? Until it is, sending someone to Google ends
// on a raw error page, so the sign-in screen shows only email and password. Checked at most once a minute.
export async function googleEnabled(): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL; const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return false;
  try {
    const r = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key }, next: { revalidate: 60 }, signal: AbortSignal.timeout(4000) });
    if (!r.ok) return false;
    const j = await r.json() as { external?: { google?: boolean } };
    return j.external?.google === true;
  } catch { return false; }
}
