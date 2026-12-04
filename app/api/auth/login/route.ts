// app/api/auth/login/route.ts
import { serviceClient, userClient } from '@/lib/supabase/server';
import { normalizePhone } from '@/lib/phone';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Sign in with email OR phone. The phone is resolved to an email on the server only;
// the email is never returned to the browser and failures are deliberately generic.
const tries = new Map<string, { n: number; t: number }>();
function limited(key: string) {
  const now = Date.now(); const e = tries.get(key);
  if (!e || now - e.t > 10 * 60_000) { tries.set(key, { n: 1, t: now }); return false; }
  e.n += 1; return e.n > 10;
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null) as { identifier?: unknown; password?: unknown } | null;
  const id = typeof body?.identifier === 'string' ? body.identifier.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!id || !password || id.length > 254 || password.length > 200) return Response.json({ error: 'invalid' }, { status: 400 });

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  if (limited(`${ip}|${id.toLowerCase()}`)) return Response.json({ error: 'rate_limited' }, { status: 429 });

  let email: string | null = id.includes('@') ? id : null;
  if (!email) {
    const phone = normalizePhone(id);
    if (phone) {
      const db = serviceClient();
      // service_role has no table access in this project: resolve the phone through a server-only function.
      const { data: pid } = await db.rpc('svc_profile_id_by_phone', { p_phone: phone });
      if (pid) { const { data: u } = await db.auth.admin.getUserById(pid as string); email = u?.user?.email ?? null; }
    }
  }
  if (!email) return Response.json({ error: 'invalid_credentials' }, { status: 401 });

  const supa = await userClient();
  const { error } = await supa.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.code === 'email_not_confirmed') return Response.json({ error: 'unconfirmed' }, { status: 403 });
    return Response.json({ error: 'invalid_credentials' }, { status: 401 });
  }
  return Response.json({ ok: true });
}
