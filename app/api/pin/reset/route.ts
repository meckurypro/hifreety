// app/api/pin/reset/route.ts
// Forgotten PIN: the member proves it is them, then sets a new PIN. Two ways to prove it: type the account password again,
// or (Google members, who may have no password) sign in with Google again just before. The Google proof is read from the
// session token itself, which only our sign-in provider can issue: its "amr" list says how and when they signed in.
// The password is checked with a throwaway client (no session is created or changed). The new PIN is stored hashed.
import { createClient } from '@supabase/supabase-js';
import { serviceClient, userClient } from '@/lib/supabase/server';
import { allow } from '@/lib/ratelimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const GOOGLE_FRESH_S = 10 * 60;
type Amr = { method?: string; timestamp?: number };
/** Was this session started by Google in the last few minutes? getUser() has already validated the token. */
function freshGoogle(token: string | undefined, providers: unknown) {
  if (!token || !Array.isArray(providers) || !providers.includes('google')) return false;
  try {
    const { amr } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as { amr?: Amr[] };
    const now = Date.now() / 1000;
    return Array.isArray(amr) && amr.some(a => a.method === 'oauth' && typeof a.timestamp === 'number' && now - a.timestamp < GOOGLE_FRESH_S);
  } catch { return false; }
}

export async function POST(req: Request) {
  const supa = await userClient();
  const { data: { user } } = await supa.auth.getUser();
  if (!user?.email) return Response.json({ error: 'Authentication required' }, { status: 401 });
  if (!allow(`pin-reset:${user.id}`, 5, 15 * 60_000)) return Response.json({ error: 'Too many attempts. Please wait a few minutes and try again.' }, { status: 429 });

  const body = await req.json().catch(() => null);
  const password = String(body?.password ?? ''); const pin = String(body?.pin ?? '');
  if (!/^[0-9]{4}$/.test(pin)) return Response.json({ error: 'Enter a 4-digit PIN.' }, { status: 400 });

  if (body?.google === true) {
    // Validate exactly the token whose claims we read.
    const { data: { session } } = await supa.auth.getSession(); const token = session?.access_token;
    const { data: checked } = token ? await supa.auth.getUser(token) : { data: { user: null } };
    if (checked.user?.id !== user.id || !freshGoogle(token, user.app_metadata?.providers)) return Response.json({ error: 'Please confirm with Google again, then choose your new PIN.', google: true }, { status: 403 });
  } else {
    if (!password) return Response.json({ error: 'Enter your password.' }, { status: 400 });
    const probe = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error: pwErr } = await probe.auth.signInWithPassword({ email: user.email, password });
    if (pwErr) return Response.json({ error: 'That password is not correct.' }, { status: 403 });
  }

  const res = await serviceClient().rpc('svc_set_pin', { p_member: user.id, p_pin: pin });
  if (res.error) {
    if (/not all the same/.test(res.error.message)) return Response.json({ error: 'Choose 4 digits that are not all the same or in a simple run like 1234.' }, { status: 400 });
    return Response.json({ error: 'We could not reset your PIN. Please try again.' }, { status: 500 });
  }
  return Response.json({ ok: true });
}
