// app/api/paystack/webhook/route.ts
import { createHmac, timingSafeEqual } from 'crypto';
import { serviceClient } from '@/lib/supabase/server';
import { logPayment, processCharge, PAYSTACK } from '@/lib/payments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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
    // Keep a trace of rejected calls (no body stored: it is untrusted).
    await logPayment(serviceClient(), { source: 'webhook', outcome: 'bad_signature', signature_valid: false, detail: `Rejected: invalid signature (body ${raw.length} bytes, from ${req.headers.get('x-forwarded-for') ?? 'unknown'})` });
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
      await logPayment(db, { source: 'webhook', event_type: evt.event, customer_code: code ?? null, outcome: 'received', signature_valid: true, detail: 'Funding account assigned', payload: evt.data ?? {} });
      return Response.json({ ok: true });
    }

    if (evt.event === 'dedicatedaccount.assign.failed') {
      const code = evt.data?.customer?.customer_code;
      if (code) await db.from('paystack_customers').update({ status: 'failed', raw_response: evt.data }).eq('customer_code', code);
      await logPayment(db, { source: 'webhook', event_type: evt.event, customer_code: code ?? null, outcome: 'error', signature_valid: true, detail: 'Paystack could not create the funding account', payload: evt.data ?? {} });
      return Response.json({ ok: true });
    }

    if (evt.event === 'charge.success') {
      const reference = String(evt.data?.reference ?? '');
      if (!reference) {
        await logPayment(db, { source: 'webhook', event_type: evt.event, outcome: 'ignored', signature_valid: true, detail: 'charge.success without a reference', payload: evt.data ?? {} });
        return Response.json({ ok: true, ignored: 'no reference' });
      }
      // Never trust the webhook body for money: processCharge re-verifies with Paystack and logs every step.
      const r = await processCharge(db, secret, reference, { source: 'webhook', signatureValid: true, eventType: evt.event });
      if (r.http >= 500) return new Response(r.http === 502 ? 'Verification unavailable' : 'Processing failed', { status: r.http }); // Paystack retries
      return Response.json({ ok: true, outcome: r.outcome });
    }

    // Payout outcomes (money OUT to a member's bank account). Re-verify with Paystack and act on the verified status.
    if (evt.event === 'transfer.success' || evt.event === 'transfer.failed' || evt.event === 'transfer.reversed') {
      const reference = String(evt.data?.reference ?? '');
      if (!reference.startsWith('hf-wd-')) return Response.json({ ok: true, ignored: 'not a Hifreety payout' });
      const base = { source: 'webhook' as const, event_type: evt.event, provider_reference: reference, signature_valid: true };
      const vr = await fetch(`${PAYSTACK}/transfer/verify/${encodeURIComponent(reference)}`, { headers: { Authorization: `Bearer ${secret}` }, cache: 'no-store' }).catch(() => null);
      if (!vr || !vr.ok) {
        await logPayment(db, { ...base, outcome: 'verify_failed', detail: `Could not verify payout (HTTP ${vr?.status ?? 'no response'})` });
        return new Response('Verification unavailable', { status: 502 }); // Paystack will retry
      }
      const v = (await vr.json())?.data;
      const status = String(v?.status ?? '');
      const outcome = status === 'success' ? 'success' : status === 'reversed' ? 'reversed'
        : ['failed', 'abandoned', 'blocked', 'rejected', 'cancelled'].includes(status) ? 'failed' : null;
      if (!outcome) {
        await logPayment(db, { ...base, outcome: 'ignored', detail: `Payout status "${status}" needs no action yet` });
        return Response.json({ ok: true, ignored: status });
      }
      const { data: result, error } = await db.rpc('payout_mark_result', {
        p_reference: reference, p_outcome: outcome, p_transfer_code: v?.transfer_code ?? evt.data?.transfer_code ?? null, p_reason: `Transfer ${status}`,
      });
      if (error) {
        await logPayment(db, { ...base, outcome: 'error', detail: `Could not record payout result: ${error.message}` });
        return new Response('Processing failed', { status: 500 });
      }
      await logPayment(db, { ...base, amount_kobo: Number.isInteger(v?.amount) ? v.amount : null, currency: v?.currency ?? null, outcome: 'received', detail: `Payout ${status}; withdrawal is now ${result}` });
      return Response.json({ ok: true, withdrawal: result });
    }
    return Response.json({ ok: true, ignored: evt.event ?? 'unknown' });
  } catch (e) {
    await logPayment(db, { source: 'webhook', event_type: evt.event ?? null, provider_reference: evt.data?.reference ?? null, outcome: 'error', signature_valid: true, detail: `Unhandled error: ${e instanceof Error ? e.message : 'unknown'}` });
    return new Response('Processing failed', { status: 500 });
  }
}
