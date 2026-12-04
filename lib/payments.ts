// lib/payments.ts
import type { SupabaseClient } from '@supabase/supabase-js';

// SERVER ONLY. Verifies a Paystack charge and credits the wallet at most once, and writes a
// trace row to payment_log at every step so any payment can be investigated later.
export const PAYSTACK = 'https://api.paystack.co';

export type LogSource = 'webhook' | 'admin_verify' | 'admin_sync';
export type Outcome = 'received' | 'credited' | 'duplicate' | 'unmatched' | 'ignored' | 'verify_failed' | 'error' | 'bad_signature';

type LogRow = {
  source: LogSource; outcome: Outcome; event_type?: string | null; provider_reference?: string | null;
  customer_code?: string | null; member_id?: string | null; amount_kobo?: number | null; currency?: string | null;
  channel?: string | null; signature_valid?: boolean | null; detail?: string | null;
  wallet_ledger_reference?: string | null; payload?: unknown;
};

/** Logging must never block or break money handling: failures are reported, not thrown. */
export async function logPayment(db: SupabaseClient, row: LogRow) {
  try {
    const { error } = await db.from('payment_log').insert({ ...row, payload: row.payload ?? {} });
    if (error) console.error('payment_log insert failed:', error.message);
  } catch (e) { console.error('payment_log insert threw:', e); }
}

export type ChargeResult = { http: number; outcome: Outcome; detail?: string; credited?: boolean; amountKobo?: number; memberId?: string };

/**
 * Verify `reference` with Paystack (never trust a webhook body for money) and credit the member's
 * wallet once. Idempotent: the ledger reference 'paystack:<reference>' is unique.
 * http 5xx means "retry later" (Paystack retries webhooks on non-2xx).
 */
export async function processCharge(db: SupabaseClient, secret: string, reference: string, ctx: { source: LogSource; signatureValid: boolean | null; eventType: string }): Promise<ChargeResult> {
  const base = { source: ctx.source, event_type: ctx.eventType, provider_reference: reference, signature_valid: ctx.signatureValid };
  await logPayment(db, { ...base, outcome: 'received' });

  let v: any;
  try {
    const vr = await fetch(`${PAYSTACK}/transaction/verify/${encodeURIComponent(reference)}`, { headers: { Authorization: `Bearer ${secret}` }, cache: 'no-store' });
    if (!vr.ok) {
      await logPayment(db, { ...base, outcome: 'verify_failed', detail: `Paystack verify returned HTTP ${vr.status}` });
      return { http: 502, outcome: 'verify_failed', detail: `Paystack verify returned HTTP ${vr.status}` };
    }
    v = (await vr.json())?.data;
  } catch (e) {
    const detail = `Could not reach Paystack: ${e instanceof Error ? e.message : 'unknown error'}`;
    await logPayment(db, { ...base, outcome: 'verify_failed', detail });
    return { http: 502, outcome: 'verify_failed', detail };
  }

  const facts = { amount_kobo: Number.isInteger(v?.amount) ? v.amount : null, currency: v?.currency ?? null, channel: v?.channel ?? null, customer_code: v?.customer?.customer_code ?? null };
  if (!v || v.status !== 'success' || v.currency !== 'NGN' || !Number.isInteger(v.amount) || v.amount <= 0) {
    const detail = `Not a successful NGN payment (status: ${v?.status ?? 'unknown'})`;
    await logPayment(db, { ...base, ...facts, outcome: 'ignored', detail, payload: v ?? {} });
    return { http: 200, outcome: 'ignored', detail };
  }
  if (v.channel !== 'dedicated_nuban') {
    const detail = `Channel "${v.channel}" is not a wallet funding transfer`;
    await logPayment(db, { ...base, ...facts, outcome: 'ignored', detail, payload: v });
    return { http: 200, outcome: 'ignored', detail };
  }

  const code = v.customer?.customer_code;
  // service_role has no table access in this project: look the member up through a server-only function.
  const lookup = code ? await db.rpc('svc_paystack_member_for_customer', { p_code: code }) : { data: null, error: null };
  if (lookup.error) {
    const detail = `Could not look up the member for this customer: ${lookup.error.message}`;
    await logPayment(db, { ...base, ...facts, outcome: 'error', detail, payload: v });
    return { http: 500, outcome: 'error', detail }; // retry later: never mark a real payment "unmatched" because of our own fault
  }
  const cust = lookup.data ? { member_id: lookup.data as string } : null;
  if (!cust) {
    const detail = 'No member is mapped to this Paystack customer. Money received but NOT credited: reconcile manually.';
    await db.rpc('svc_record_unmatched_event', { p_reference: reference, p_event_type: 'unmatched.charge.success', p_payload: v, p_error: 'No member mapped to customer_code' });
    await logPayment(db, { ...base, ...facts, outcome: 'unmatched', detail, payload: v });
    return { http: 200, outcome: 'unmatched', detail };
  }

  const { data: credited, error } = await db.rpc('record_verified_paystack_topup', {
    p_member_id: cust.member_id, p_provider_reference: reference, p_amount_kobo: v.amount, p_event_type: 'charge.success', p_payload: v,
  });
  if (error) {
    await logPayment(db, { ...base, ...facts, member_id: cust.member_id, outcome: 'error', detail: `Crediting failed: ${error.message}`, payload: v });
    return { http: 500, outcome: 'error', detail: error.message, memberId: cust.member_id };
  }
  await logPayment(db, {
    ...base, ...facts, member_id: cust.member_id, outcome: credited ? 'credited' : 'duplicate',
    detail: credited ? 'Wallet credited' : 'Already credited earlier; nothing changed', wallet_ledger_reference: `paystack:${reference}`, payload: v,
  });
  return { http: 200, outcome: credited ? 'credited' : 'duplicate', credited: !!credited, amountKobo: v.amount, memberId: cust.member_id };
}
