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
