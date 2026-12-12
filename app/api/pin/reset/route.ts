// app/api/pin/reset/route.ts
// Forgotten PIN: the member proves it is them by typing their account password again, then sets a new PIN.
// The password is checked with a throwaway client (no session is created or changed). The new PIN is stored hashed.
import { createClient } from '@supabase/supabase-js';
import { serviceClient, userClient } from '@/lib/supabase/server';
import { allow } from '@/lib/ratelimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const supa = await userClient();
  const { data: { user } } = await supa.auth.getUser();
  if (!user?.email) return Response.json({ error: 'Authentication required' }, { status: 401 });
  if (!allow(`pin-reset:${user.id}`, 5, 15 * 60_000)) return Response.json({ error: 'Too many attempts. Please wait a few minutes and try again.' }, { status: 429 });

  const body = await req.json().catch(() => null);
  const password = String(body?.password ?? ''); const pin = String(body?.pin ?? '');
  if (!password || !/^[0-9]{6}$/.test(pin)) return Response.json({ error: 'Enter your password and a 6-digit PIN.' }, { status: 400 });

  const probe = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: pwErr } = await probe.auth.signInWithPassword({ email: user.email, password });
  if (pwErr) return Response.json({ error: 'That password is not correct.' }, { status: 403 });

  const res = await serviceClient().rpc('svc_set_pin', { p_member: user.id, p_pin: pin });
  if (res.error) {
    if (/not all the same/.test(res.error.message)) return Response.json({ error: 'Choose 6 digits that are not all the same or in a simple run like 123456.' }, { status: 400 });
    return Response.json({ error: 'We could not reset your PIN. Please try again.' }, { status: 500 });
  }
  return Response.json({ ok: true });
}
