import { createHmac, timingSafeEqual } from 'crypto';
import { serviceClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PAYSTACK = 'https://api.paystack.co';

function validSignature(raw: string, signature: string, secret: string) {
  const expected = createHmac('sha512', secret).update(raw).digest();
  let given: Buffer;
  try { given = Buffer.from(signature, 'hex'); } catch { return false; }
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(req: Request) {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) return new Response('Not configured', { status: 503 });

  // Signature is computed over the EXACT raw body; read as text before any parsing.
  const raw = await req.text();
  if (!validSignature(raw, req.headers.get('x-paystack-signature') ?? '', secret)) {
    return new Response('Invalid signature', { status: 401 });
  }

  let evt: { event?: string; data?: any };
  try { evt = JSON.parse(raw); } catch { return new Response('Bad payload', { status: 400 }); }
  const db = serviceClient();

  try {
    if (evt.event === 'dedicatedaccount.assign.success') {
      const code = evt.data?.customer?.customer_code;
      const acct = evt.data?.dedicated_account;
      if (code && acct?.account_number) {
        await db.from('paystack_customers').update({
          status: 'active',
          dedicated_account_id: acct.id != null ? String(acct.id) : null,
          account_name: acct.account_name ?? null,
          account_number: String(acct.account_number),
          bank_name: acct.bank?.name ?? null,
          raw_response: evt.data,
        }).eq('customer_code', code);
      }
      return Response.json({ ok: true });
    }

    if (evt.event === 'dedicatedaccount.assign.failed') {
      const code = evt.data?.customer?.customer_code;
      if (code) await db.from('paystack_customers').update({ status: 'failed', raw_response: evt.data }).eq('customer_code', code);
      return Response.json({ ok: true });
    }

    if (evt.event === 'charge.success') {
      const reference = String(evt.data?.reference ?? '');
      if (!reference) return Response.json({ ok: true, ignored: 'no reference' });

      // Never trust the webhook body for money: re-verify with Paystack and use ONLY verified values.
      const vr = await fetch(`${PAYSTACK}/transaction/verify/${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Bearer ${secret}` }, cache: 'no-store',
      });
      if (!vr.ok) return new Response('Verification unavailable', { status: 502 }); // Paystack will retry
      const v = (await vr.json())?.data;
      if (!v || v.status !== 'success' || v.currency !== 'NGN' || !Number.isInteger(v.amount) || v.amount <= 0) {
        return Response.json({ ok: true, ignored: 'not a successful NGN payment' });
      }
      if (v.channel !== 'dedicated_nuban') return Response.json({ ok: true, ignored: 'not a wallet funding transfer' });

      const code = v.customer?.customer_code;
      const { data: cust } = code
        ? await db.from('paystack_customers').select('member_id').eq('customer_code', code).maybeSingle()
        : { data: null };
      if (!cust) {
        // Keep an audit trail of money we could not attribute; reconcile manually.
        await db.from('payment_events').upsert({
          provider: 'paystack', provider_reference: reference, event_type: 'unmatched.charge.success',
          payload: v, processing_error: 'No member mapped to customer_code',
        }, { onConflict: 'provider,provider_reference,event_type', ignoreDuplicates: true });
        return Response.json({ ok: true, ignored: 'unmatched' });
      }

      const { error } = await db.rpc('record_verified_paystack_topup', {
        p_member_id: cust.member_id, p_provider_reference: reference, p_amount_kobo: v.amount,
        p_event_type: 'charge.success', p_payload: v,
      });
      if (error) return new Response('Processing failed', { status: 500 }); // retry; RPC is idempotent
      return Response.json({ ok: true });
    }
    return Response.json({ ok: true, ignored: evt.event ?? 'unknown' });
  } catch {
    return new Response('Processing failed', { status: 500 });
  }
}
