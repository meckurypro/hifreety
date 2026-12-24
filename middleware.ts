import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';

type CookieToSet = { name: string; value: string; options?: Record<string, unknown> };

export async function middleware(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return new NextResponse('Service is not configured.', { status: 503 });

  let res = NextResponse.next({ request: req });
  const supabase = createServerClient(url, anon, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list: CookieToSet[]) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });
  // getUser() re-validates the JWT with Supabase Auth (getSession() alone is not trustworthy).
  const { data: { user } } = await supabase.auth.getUser();
  const path = req.nextUrl.pathname;

  // Visitors without a session see the public landing page at "/"; members get the app there.
  if (!user && path === '/') { const to = req.nextUrl.clone(); to.pathname = '/welcome'; return NextResponse.rewrite(to, { request: req }); }
  if (user && path === '/welcome') { const to = req.nextUrl.clone(); to.pathname = '/'; return NextResponse.redirect(to); }

  if (!user && !path.startsWith('/login') && !path.startsWith('/auth/') && path !== '/terms' && path !== '/about' && path !== '/privacy' && path !== '/welcome' && path !== '/how-it-works' && path !== '/api/auth/login') {
    if (path.startsWith('/api/')) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    const to = req.nextUrl.clone(); to.pathname = '/login'; to.search = '';
    return NextResponse.redirect(to);
  }
  if (user && path.startsWith('/login')) {
    const to = req.nextUrl.clone(); to.pathname = '/'; to.search = '';
    return NextResponse.redirect(to);
  }
  return res;
}

// The Paystack webhook authenticates by HMAC signature, not by session.
export const config = { matcher: ['/((?!api/paystack/webhook|_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|logo.png|logo-mark.png|manifest.webmanifest|sw.js|offline.html|icons/|art/|banks/).*)'] };
