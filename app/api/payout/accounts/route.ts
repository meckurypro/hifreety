// app/api/payout/accounts/route.ts
// Step 2: the member confirmed the resolved name. Re-resolve (never trust the client's name),
// register the account with Paystack as a transfer recipient, and save it.
import { serviceClient, userClient } from '@/lib/supabase/server';
import { paystack, paystackConfigured } from '@/lib/paystack';
import { getBanks } from '@/lib/payout-banks';
import { allow } from '@/lib/ratelimit';
import { namesMatch } from '@/lib/names';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const COLS = 'id,bank_code,bank_name,account_number,account_name,name_matches_profile,is_default,created_at';

export async function POST(req: Request) {
  const supa = await userClient();
  const { data: { user } } = await supa.auth.getUser();
  if (!user) return Response.json({ error: 'Authentication required' }, { status: 401 });
  if (!paystackConfigured()) return Response.json({ error: 'Payout setup is not available yet.' }, { status: 503 });
  if (!allow(`save-acct:${user.id}`, 8, 60_000)) return Response.json({ error: 'Too many attempts. Wait a minute and try again.' }, { status: 429 });

  const body = await req.json().catch(() => null);
  const bank_code = String(body?.bank_code ?? '');
  const account_number = String(body?.account_number ?? '');
  if (!/^[0-9]{2,6}$/.test(bank_code) || !/^[0-9]{10}$/.test(account_number)) {
    return Response.json({ error: 'Choose a bank and enter a 10-digit account number.' }, { status: 400 });
  }
  const bank = (await getBanks()).find(b => b.code === bank_code);
  if (!bank) return Response.json({ error: 'That bank is not supported.' }, { status: 400 });

  const db = serviceClient();
  const [{ data: profile }, { count }] = await Promise.all([
    db.from('profiles').select('full_name').eq('id', user.id).single(),
    db.from('payout_accounts').select('id', { count: 'exact', head: true }).eq('member_id', user.id),
  ]);
  if ((count ?? 0) >= 5) return Response.json({ error: 'You can save up to 5 payout accounts. Remove one first.' }, { status: 400 });

  const resolved = await paystack<{ account_name: string }>(`/bank/resolve?account_number=${account_number}&bank_code=${bank_code}`);
  if (!resolved.ok || !resolved.data?.account_name) {
    return Response.json({ error: 'We could not verify that account. Check the details and try again.' }, { status: 422 });
  }
  const account_name = resolved.data.account_name;

  const rec = await paystack<{ recipient_code: string }>('/transferrecipient', {
    method: 'POST', body: { type: 'nuban', name: account_name, account_number, bank_code, currency: 'NGN' },
  });
  if (!rec.ok || !rec.data?.recipient_code) {
    return Response.json({ error: 'We could not register this account with our payment provider. Please try again.' }, { status: 502 });
  }

  const row = {
    member_id: user.id, bank_code, bank_name: bank.name, account_number, account_name,
    paystack_recipient_code: rec.data.recipient_code, name_matches_profile: namesMatch(account_name, profile?.full_name ?? ''),
  };
  let ins = await db.from('payout_accounts').insert({ ...row, is_default: (count ?? 0) === 0 }).select(COLS).single();
  if (ins.error?.code === '23505' && ins.error.message.includes('one_default')) {
    ins = await db.from('payout_accounts').insert({ ...row, is_default: false }).select(COLS).single(); // lost a race for "default"
  }
  if (ins.error) {
    if (ins.error.code === '23505') return Response.json({ error: 'You have already saved this account.' }, { status: 409 });
    if (/up to 5/.test(ins.error.message)) return Response.json({ error: 'You can save up to 5 payout accounts. Remove one first.' }, { status: 400 });
    return Response.json({ error: 'We could not save this account. Please try again.' }, { status: 500 });
  }
  return Response.json({ account: ins.data });
}
