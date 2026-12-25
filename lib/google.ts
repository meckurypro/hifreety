// lib/google.ts (browser)
// Starts Google sign-in. Google sends the member back to /auth/callback; what we need to remember on the way
// (an invite code, or that this is a PIN reset) travels in a short-lived cookie, so the return address stays fixed.
import type { SupabaseClient } from '@supabase/supabase-js';
import { markSigninVisited } from './backStack';

export const OAUTH_COOKIE = 'hif_oauth';   // set here, read and cleared by /auth/callback
export const FRESH_LOGIN_COOKIE = 'hif_fresh'; // set by /auth/callback, consumed by consumeFreshLogin() in lib/security.ts

export async function startGoogle(supabase: SupabaseClient, o: { ref?: string; next?: 'pin'; email?: string } = {}) {
  markSigninVisited(); // Back in the app must not return to Google
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  const state = new URLSearchParams({ ...(o.ref ? { ref: o.ref } : {}), ...(o.next ? { next: o.next } : {}) }).toString();
  document.cookie = `${OAUTH_COOKIE}=${encodeURIComponent(state)}; Path=/; Max-Age=900; SameSite=Lax${secure}`;
  return supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${window.location.origin}/auth/callback`, queryParams: { prompt: 'select_account', ...(o.email ? { login_hint: o.email } : {}) } },
  });
}
