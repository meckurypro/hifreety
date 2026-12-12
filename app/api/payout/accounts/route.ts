// app/api/payout/accounts/route.ts
// Step 2: the member confirmed the resolved name. Re-resolve (never trust the client's name), check the
// account against the member's own BVN on file, register it with Paystack as a transfer recipient, save it.
import { serviceClient, userClient } from '@/lib/supabase/server';
import { matchBvn, paystack, paystackConfigured } from '@/lib/paystack';
import { getBanks } from '@/lib/payout-banks';
import { allow } from '@/lib/ratelimit';
import { namesMatch } from '@/lib/names';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const supa = await userClient();
  const { data: { user } } = await supa.auth.getUser();
  if (!user) return Response.json({ error: 'Authentication required' }, { status: 401 });
  if (!paystackConfigured()) return Response.json({ error: 'Payout setup is not available yet.' }, { status: 503 });
  if (!allow(`save-acct:${user.id}`, 8, 60_000)) return Response.json({ error: 'Too many attempts. Wait a minute and try again.' }, { status: 429 });

  // Adding a bank account needs a fresh PIN (checked here, spent just before saving).
  const gate = await supa.rpc('check_pin_grant');
  if (gate.error) return Response.json({ error: gate.error.message || 'Enter your PIN to continue.', pin: true }, { status: 403 });

  const body = await req.json().catch(() => null);
  const bank_code = String(body?.bank_code ?? '');
  const account_number = String(body?.account_number ?? '');
  if (!/^[0-9]{2,6}$/.test(bank_code) || !/^[0-9]{10}$/.test(account_number)) {
    return Response.json({ error: 'Choose a bank and enter a 10-digit account number.' }, { status: 400 });
  }
  const bank = (await getBanks()).find(b => b.code === bank_code);
  if (!bank) return Response.json({ error: 'That bank is not supported.' }, { status: 400 });

  // service_role has no table access in this project: everything goes through server-only functions.
  const db = serviceClient();
  const [prof, cnt] = await Promise.all([db.rpc('svc_get_profile', { p_member: user.id }), db.rpc('svc_payout_account_count', { p_member: user.id })]);
  if (prof.error || cnt.error) return Response.json({ error: 'We could not save this account. Please try again.' }, { status: 500 });
  if ((cnt.data ?? 0) >= 5) return Response.json({ error: 'You can save up to 5 payout accounts. Remove one first.' }, { status: 400 });
  const profileName: string = prof.data?.full_name ?? '';

  // 1. Who owns the account, according to the bank (via Paystack)?
  const resolved = await paystack<{ account_name: string }>(`/bank/resolve?account_number=${account_number}&bank_code=${bank_code}`);
  if (!resolved.ok || !resolved.data?.account_name) {
    return Response.json({ error: 'We could not verify that account. Check the details and try again.' }, { status: 422 });
  }
  const account_name = resolved.data.account_name;
  const name_matches = namesMatch(account_name, profileName);

  // 2. Is it linked to the BVN already on file for this member? The BVN stays on the server.
  const bv = await db.rpc('svc_member_bvn', { p_member: user.id });
  if (bv.error) return Response.json({ error: 'We could not check your BVN right now. Please try again.' }, { status: 500 });
  const bvn: string | null = bv.data ?? null;
  if (!bvn) return Response.json({ error: 'Add your BVN in Profile first. We check payout accounts against it.' }, { status: 400 });

  const m = await matchBvn(bvn, account_number, bank_code);
  let ownership: 'bvn_matched' | 'name_only';
  if (m.state === 'matched') ownership = 'bvn_matched';
  else if (m.state === 'mismatch') {
    return Response.json({ error: 'This account is not linked to the BVN on your profile. Payouts can only go to an account in your own name.' }, { status: 422 });
  } else if (m.state === 'error') {
    return Response.json({ error: 'We could not complete the ownership check right now. Please try again shortly.' }, { status: 502 });
  } else {
    // Paystack's BVN match is not enabled for this account/mode. Do not pretend it passed: accept only when the
    // bank-resolved name matches the profile name, and record that the evidence is the name alone.
    if (!name_matches) {
      return Response.json({ error: 'The account name does not match the name on your profile, and we cannot confirm ownership any other way yet. Use an account in your own name.' }, { status: 422 });
    }
    ownership = 'name_only';
  }

  // 3. Register the recipient and save.
  const rec = await paystack<{ recipient_code: string }>('/transferrecipient', {
    method: 'POST', body: { type: 'nuban', name: account_name, account_number, bank_code, currency: 'NGN' },
  });
  if (!rec.ok || !rec.data?.recipient_code) {
    return Response.json({ error: 'We could not register this account with our payment provider. Please try again.' }, { status: 502 });
  }
  const spend = await supa.rpc('consume_pin_grant');
  if (spend.error) return Response.json({ error: spend.error.message || 'Enter your PIN to continue.', pin: true }, { status: 403 });
  const ins = await db.rpc('svc_payout_account_add', {
    p_member: user.id, p_bank_code: bank_code, p_bank_name: bank.name, p_account_number: account_number, p_account_name: account_name,
    p_recipient_code: rec.data.recipient_code, p_name_matches: name_matches, p_ownership: ownership,
  });
  if (ins.error) {
    if (ins.error.code === '23505') return Response.json({ error: 'You have already saved this account.' }, { status: 409 });
    if (/up to 5/.test(ins.error.message)) return Response.json({ error: 'You can save up to 5 payout accounts. Remove one first.' }, { status: 400 });
    return Response.json({ error: 'We could not save this account. Please try again.' }, { status: 500 });
  }
  return Response.json({ account: ins.data });
}
