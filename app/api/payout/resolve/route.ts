// app/api/payout/resolve/route.ts
// Step 1 of adding a payout account: ask Paystack who owns the account so the member can confirm it.
import { userClient } from '@/lib/supabase/server';
import { paystack, paystackConfigured } from '@/lib/paystack';
import { allow } from '@/lib/ratelimit';
import { namesMatch } from '@/lib/names';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const supa = await userClient();
  const { data: { user } } = await supa.auth.getUser();
  if (!user) return Response.json({ error: 'Authentication required' }, { status: 401 });
  if (!paystackConfigured()) return Response.json({ error: 'Payout setup is not available yet.' }, { status: 503 });
  if (!allow(`resolve:${user.id}`, 12, 60_000)) return Response.json({ error: 'Too many attempts. Wait a minute and try again.' }, { status: 429 });

  const body = await req.json().catch(() => null);
  const bank_code = String(body?.bank_code ?? '');
  const account_number = String(body?.account_number ?? '');
  if (!/^[0-9]{2,6}$/.test(bank_code) || !/^[0-9]{10}$/.test(account_number)) {
    return Response.json({ error: 'Choose a bank and enter a 10-digit account number.' }, { status: 400 });
  }

  const r = await paystack<{ account_name: string }>(`/bank/resolve?account_number=${account_number}&bank_code=${bank_code}`);
  if (!r.ok || !r.data?.account_name) {
    const notFound = r.status === 400 || r.status === 404 || r.status === 422;
    return Response.json(
      { error: notFound ? 'We could not find that account. Check the bank and account number.' : 'We could not verify that account right now. Please try again shortly.' },
      { status: notFound ? 404 : 502 },
    );
  }
  const { data: profile } = await supa.from('profiles').select('full_name').eq('id', user.id).single();
  return Response.json({ account_name: r.data.account_name, matches_profile: namesMatch(r.data.account_name, profile?.full_name ?? '') });
}
