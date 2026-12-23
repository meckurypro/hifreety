import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { userClient } from '@/lib/supabase/server';
import { FRESH_LOGIN_COOKIE, OAUTH_COOKIE } from '@/lib/google';
import { TERMS_VERSION } from '@/lib/legal';

export const dynamic = 'force-dynamic';

// Landing for Google sign-in and for email links (account confirmation, password recovery): exchange the one-time code
// for a session, then open the app.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const store = await cookies();
  const raw = store.get(OAUTH_COOKIE)?.value;
  let saved = raw ?? ''; try { saved = decodeURIComponent(saved); } catch { /* already decoded */ }
  const state = new URLSearchParams(saved);
  const go = (path: string) => { const r = NextResponse.redirect(new URL(path, url.origin)); if (raw != null) r.cookies.delete(OAUTH_COOKIE); return r; };

  // Supabase and Google report failures here as query parameters.
  if (url.searchParams.get('error')) {
    const code = url.searchParams.get('error_code') ?? ''; const text = url.searchParams.get('error_description') ?? '';
    if (/database error|signups? not allowed|signup_disabled/i.test(`${text} ${code}`)) return go('/login?error=signup');
    if (raw != null && code !== 'otp_expired') return go(url.searchParams.get('error') === 'access_denied' ? '/login?error=cancelled' : '/login?error=google');
    return go('/login?error=link');
  }

  const code = url.searchParams.get('code');
  if (code) {
    const supa = await userClient();
    const { data, error } = await supa.auth.exchangeCodeForSession(code);
    if (!error) {
      const recovery = url.searchParams.get('next') === '/reset-password'; // the only outside destination allowed (prevents open redirects)
      const viaGoogle = raw != null && !recovery && !!data.user?.app_metadata?.providers?.includes('google');
      if (viaGoogle) {
        // Extras for a first Google sign-in. None of them may stop the member getting in.
        try {
          const ref = (state.get('ref') ?? '').toUpperCase();
          if (/^[A-Z0-9]{4,12}$/.test(ref)) await supa.rpc('claim_referral_code', { p_code: ref });
          // The sign-in screen states that continuing with Google accepts the Terms; record which version, once.
          if (!data.user.user_metadata?.terms_version) await supa.auth.updateUser({ data: { terms_version: TERMS_VERSION, terms_accepted_at: new Date().toISOString() } });
        } catch { /* extra information only */ }
      }
      const res = go(recovery ? '/reset-password' : viaGoogle && state.get('next') === 'pin' ? '/?pin=reset' : '/');
      // Tells the app lock that a full sign-in just happened (see lib/security.ts). Readable by the page on purpose.
      if (viaGoogle) res.cookies.set(FRESH_LOGIN_COOKIE, '1', { path: '/', maxAge: 120, sameSite: 'lax', secure: url.protocol === 'https:' });
      return res;
    }
  }
  return go(raw != null ? '/login?error=google' : '/login?error=link');
}
