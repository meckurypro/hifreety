import { NextResponse } from 'next/server';
import { userClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// Email-link landing (account confirmation and password recovery): exchange the one-time code for a session, then open the app.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  // Only allow known internal destinations (prevents open redirects).
  const next = url.searchParams.get('next') === '/reset-password' ? '/reset-password' : '/';
  if (code) {
    const supa = await userClient();
    const { error } = await supa.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
  }
  return NextResponse.redirect(new URL('/login?error=link', url.origin));
}
