// app/api/paystack/dva/route.ts
// Gives the signed-in member a persistent Paystack dedicated virtual account (default bank: Paystack-Titan).
// Idempotent: an active or pending account is reused, never re-created. Details arrive via webhook; if that
// webhook was missed, calling this again recovers them from Paystack.
import { serviceClient, userClient } from '@/lib/supabase/server';
import { paystack, paystackConfigured } from '@/lib/paystack';
import { allow } from '@/lib/ratelimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  if (!paystackConfigured()) return Response.json({ error: 'Funding is not configured yet.' }, { status: 503 });

  const supa = await userClient();
  const { data: { user } } = await supa.auth.getUser();
  if (!user?.email) return Response.json({ error: 'Authentication required' }, { status: 401 });
  if (!allow(`dva:${user.id}`, 5, 60_000)) return Response.json({ error: 'Please wait a minute and try again.' }, { status: 429 });

  // service_role has no table access in this project: server-only functions only.
  const db = serviceClient();
  const cur = (await db.rpc('svc_paystack_customer_get', { p_member: user.id })).data as { status: string; customer_code: string | null } | null;

  if (cur?.status === 'active') return Response.json({ status: 'active' });
  if (cur?.status === 'pending' && cur.customer_code) {
    // Recover from a missed webhook: ask Paystack whether the account exists now.
    const c = await paystack<any>(`/customer/${encodeURIComponent(cur.customer_code)}`);
    const a = c.data?.dedicated_account;
    if (c.ok && a?.account_number) {
      await db.rpc('svc_paystack_assign_result', {
        p_code: cur.customer_code, p_status: 'active', p_dedicated_id: a.id != null ? String(a.id) : null,
        p_account_name: a.account_name ?? null, p_account_number: String(a.account_number),
        p_bank_name: a.bank?.name ?? a.provider?.bank_name ?? null, p_raw: a,
      });
      return Response.json({ status: 'active' });
    }
    return Response.json({ status: 'pending' });
  }

  const profile = (await db.rpc('svc_get_profile', { p_member: user.id })).data as { full_name: string | null; phone: string | null } | null;
  if (!profile?.phone) return Response.json({ error: 'Add your phone number in Profile first.' }, { status: 400 });
  const parts = (profile.full_name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 1) return Response.json({ error: 'Add your full name in Profile first.' }, { status: 400 });
  const first_name = parts[0]; const last_name = parts.slice(1).join(' ') || parts[0];

  // Paystack returns the existing customer when the email is already known, so this is safe to repeat.
  const cu = await paystack<{ customer_code: string }>('/customer', { method: 'POST', body: { email: user.email, first_name, last_name, phone: profile.phone } });
  const customer_code = cu.data?.customer_code;
  if (!cu.ok || !customer_code) return Response.json({ error: 'Could not set up your funding account. Try again later.' }, { status: 502 });
  // Record the mapping BEFORE asking for the account so the webhook can always find the member.
  await db.rpc('svc_paystack_customer_set', { p_member: user.id, p_code: customer_code, p_status: 'pending' });

  const ar = await paystack('/dedicated_account', {
    method: 'POST', body: { customer: customer_code, preferred_bank: process.env.PAYSTACK_PREFERRED_BANK || 'titan-paystack' },
  });
  // Paystack may answer with the account itself (201/200 + data) or accept the request and send the webhook.
  const a: any = ar.data;
  if (ar.ok && a?.account_number) {
    await db.rpc('svc_paystack_assign_result', {
      p_code: customer_code, p_status: 'active', p_dedicated_id: a.id != null ? String(a.id) : null,
      p_account_name: a.account_name ?? null, p_account_number: String(a.account_number), p_bank_name: a.bank?.name ?? null, p_raw: a,
    });
    return Response.json({ status: 'active' });
  }
  if (!ar.ok) {
    console.error('DVA request refused:', ar.status, ar.message);
    await db.rpc('svc_paystack_customer_set', { p_member: user.id, p_code: customer_code, p_status: 'failed' });
    return Response.json({ error: 'Funding account is not available for your profile yet.' }, { status: 502 });
  }
  return Response.json({ status: 'pending' });
}
