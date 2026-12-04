// app/api/admin/payout/route.ts
// Admin sends an approved withdrawal to the member's bank account through Paystack Transfers,
// or re-checks a payout that is still processing. Money goes bank-to-bank; never into a wallet.
import { serviceClient, userClient } from '@/lib/supabase/server';
import { paystack, paystackConfigured } from '@/lib/paystack';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FAILED = new Set(['failed', 'reversed', 'abandoned', 'blocked', 'rejected', 'cancelled']);

export async function POST(req: Request) {
  const supa = await userClient();
  const { data: { user } } = await supa.auth.getUser();
  if (!user) return Response.json({ error: 'Authentication required' }, { status: 401 });
  const { data: me } = await supa.from('profiles').select('role').eq('id', user.id).single();
  if (!me || (me.role !== 'admin' && me.role !== 'super_admin')) return Response.json({ error: 'Admin access required' }, { status: 403 });
  if (!paystackConfigured()) return Response.json({ error: 'Paystack is not configured on the server.' }, { status: 503 });

  const body = await req.json().catch(() => null);
  const id = String(body?.withdrawal_id ?? '');
  const action = body?.action === 'verify' ? 'verify' : 'send';
  if (!UUID.test(id)) return Response.json({ error: 'Invalid request' }, { status: 400 });
  const db = serviceClient();

  if (action === 'send') {
    const started = await db.rpc('payout_mark_processing', { p_withdrawal_id: id, p_admin: user.id });
    if (started.error) return Response.json({ error: started.error.message }, { status: 400 });
    const { reference, recipient_code, amount_kobo } = started.data as { reference: string; recipient_code: string; amount_kobo: number };

    const t = await paystack<{ status: string; transfer_code?: string }>('/transfer', {
      method: 'POST',
      body: { source: 'balance', amount: amount_kobo, recipient: recipient_code, reference, reason: 'Hifreety savings payout', currency: 'NGN' },
    });

    // Network failure / 5xx: Paystack may or may not have created the transfer. Stay in "processing";
    // never retry blindly (that could pay twice). The admin re-checks with action "verify".
    if (t.networkError || t.status >= 500) {
      return Response.json({ status: 'processing', warning: 'Paystack did not confirm the transfer. Wait a minute, then press "Check status". Do not send again yet.' }, { status: 202 });
    }
    if (!t.ok) {
      await db.rpc('payout_mark_result', { p_reference: reference, p_outcome: 'failed', p_transfer_code: null, p_reason: t.message || 'Paystack refused the transfer' });
      return Response.json({ error: `Paystack refused the transfer: ${t.message || 'unknown reason'}` }, { status: 502 });
    }
    if (t.data?.status === 'success') {
      await db.rpc('payout_mark_result', { p_reference: reference, p_outcome: 'success', p_transfer_code: t.data.transfer_code ?? null, p_reason: null });
      return Response.json({ status: 'paid' });
    }
    if (t.data?.status === 'otp') {
      return Response.json({ status: 'processing', warning: 'Paystack is waiting for an OTP. Approve or cancel this transfer in your Paystack dashboard, or turn off OTP for transfers so payouts run automatically. Then press "Check status".' }, { status: 202 });
    }
    return Response.json({ status: 'processing' });
  }

  // verify
  // Read with the admin's own session (RLS lets admins read withdrawals); service_role has no table access.
  const { data: w } = await supa.from('withdrawal_requests').select('status,provider_reference').eq('id', id).single();
  if (!w || w.status !== 'processing' || !w.provider_reference) return Response.json({ error: 'This request is not waiting on a payout.' }, { status: 400 });
  const v = await paystack<{ status: string; transfer_code?: string; failures?: unknown }>(`/transfer/verify/${encodeURIComponent(w.provider_reference)}`);
  if (v.status === 404) {
    // Paystack has no such transfer, so nothing was sent. Safe to return it to "approved".
    await db.rpc('payout_mark_result', { p_reference: w.provider_reference, p_outcome: 'failed', p_transfer_code: null, p_reason: 'Transfer was never created at Paystack' });
    return Response.json({ status: 'approved', note: 'No transfer exists at Paystack. You can send the payout again.' });
  }
  if (!v.ok || !v.data) return Response.json({ error: 'Could not reach Paystack. Try again shortly.' }, { status: 502 });
  const s = String(v.data.status);
  if (s === 'success') {
    await db.rpc('payout_mark_result', { p_reference: w.provider_reference, p_outcome: 'success', p_transfer_code: v.data.transfer_code ?? null, p_reason: null });
    return Response.json({ status: 'paid' });
  }
  if (FAILED.has(s)) {
    await db.rpc('payout_mark_result', { p_reference: w.provider_reference, p_outcome: s === 'reversed' ? 'reversed' : 'failed', p_transfer_code: v.data.transfer_code ?? null, p_reason: `Transfer ${s}` });
    return Response.json({ status: 'approved', note: `Paystack reports the transfer as ${s}. You can send it again.` });
  }
  return Response.json({ status: 'processing', note: `Paystack reports: ${s}.` });
}
