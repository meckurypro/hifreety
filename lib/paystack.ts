// lib/paystack.ts
// Thin server-side Paystack client. SERVER ONLY: uses the secret key.
const BASE = 'https://api.paystack.co';

export type PaystackResult<T = any> = { ok: boolean; status: number; message: string; data: T | null; networkError?: boolean };

export const paystackConfigured = () => !!process.env.PAYSTACK_SECRET_KEY;

export async function paystack<T = any>(
  path: string,
  init?: { method?: 'GET' | 'POST'; body?: unknown; timeoutMs?: number },
): Promise<PaystackResult<T>> {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) return { ok: false, status: 503, message: 'Paystack is not configured', data: null };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init?.timeoutMs ?? 15000);
  try {
    const res = await fetch(BASE + path, {
      method: init?.method ?? 'GET',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
      signal: ctrl.signal,
    });
    const j = await res.json().catch(() => null);
    return { ok: res.ok && j?.status !== false, status: res.status, message: String(j?.message ?? ''), data: (j?.data ?? null) as T | null };
  } catch {
    return { ok: false, status: 0, message: 'Network error', data: null, networkError: true };
  } finally {
    clearTimeout(timer);
  }
}

export type BvnMatch =
  | { state: 'matched' }
  | { state: 'mismatch' }      // Paystack answered: this account is not linked to this BVN (or the BVN is flagged)
  | { state: 'unavailable' }   // the check is not enabled for this Paystack account / mode
  | { state: 'error' };        // Paystack or the network failed: nothing is known, try again later

/**
 * Asks Paystack whether `account_number` at `bank_code` belongs to `bvn`. SERVER ONLY: never log or return the BVN.
 * Uses the current POST /bvn/match; falls back to the older GET /bank/match_bvn only if the new route does not exist.
 * Never reports a match unless Paystack explicitly says the account number matched.
 */
export async function matchBvn(bvn: string, account_number: string, bank_code: string): Promise<BvnMatch> {
  const read = (r: PaystackResult<any>): BvnMatch | null => {
    const d = r.data;
    if (r.ok && d && typeof d === 'object') {
      if (d.is_blacklisted === true) return { state: 'mismatch' };
      if (d.account_number === true) return { state: 'matched' };
      if (d.account_number === false) return { state: 'mismatch' };
      return { state: 'error' }; // 200 but not in a shape we understand: do not guess
    }
    return null;
  };
  const unavailable = (r: PaystackResult<any>) =>
    r.status === 401 || r.status === 403 || r.status === 404 || r.status === 405 ||
    /not (enabled|available|permitted|allowed|supported)|permission|upgrade|test mode|live mode/i.test(r.message);

  const a = await paystack('/bvn/match', { method: 'POST', body: { bvn, account_number, bank_code } });
  const ra = read(a);
  if (ra) return ra;
  if (a.networkError || a.status >= 500) return { state: 'error' };
  if (a.status === 404 || a.status === 405) {
    const b = await paystack(`/bank/match_bvn?account_number=${account_number}&bank_code=${bank_code}&bvn=${bvn}`);
    const rb = read(b);
    if (rb) return rb;
    if (b.networkError || b.status >= 500) return { state: 'error' };
    return unavailable(b) ? { state: 'unavailable' } : { state: 'mismatch' };
  }
  if (unavailable(a)) return { state: 'unavailable' };
  // 400/422 with a reason such as "account number and bank do not match the BVN": the answer is "not linked".
  return { state: 'mismatch' };
}
