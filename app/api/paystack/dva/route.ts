import { serviceClient, userClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PAYSTACK = 'https://api.paystack.co';

/** Requests a dedicated virtual account for the signed-in member. Details arrive via webhook. */
export async function POST() {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) return Response.json({ error: 'Funding is not configured yet.' }, { status: 503 });

  const supa = await userClient();
  const { data: { user } } = await supa.auth.getUser();
  if (!user?.email) return Response.json({ error: 'Authentication required' }, { status: 401 });

  const db = serviceClient();
  const { data: existing } = await db.from('paystack_customers').select('status').eq('member_id', user.id).maybeSingle();
  if (existing && (existing.status === 'active' || existing.status === 'pending')) {
    return Response.json({ status: existing.status });
  }
  const { data: profile } = await db.from('profiles').select('full_name,phone').eq('id', user.id).single();
  if (!profile?.phone) return Response.json({ error: 'Add your phone number in Profile first.' }, { status: 400 });
  const parts = (profile.full_name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 1) return Response.json({ error: 'Add your full name in Profile first.' }, { status: 400 });
  const first_name = parts[0]; const last_name = parts.slice(1).join(' ') || parts[0];

  const headers = { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' };
  const cr = await fetch(`${PAYSTACK}/customer`, { method: 'POST', headers, body: JSON.stringify({ email: user.email, first_name, last_name, phone: profile.phone }) });
  const cj = await cr.json().catch(() => null);
  const customer_code = cj?.data?.customer_code;
  if (!cr.ok || !customer_code) return Response.json({ error: 'Could not set up your funding account. Try again later.' }, { status: 502 });

  const ar = await fetch(`${PAYSTACK}/dedicated_account/assign`, {
    method: 'POST', headers,
    body: JSON.stringify({ email: user.email, first_name, last_name, phone: profile.phone, preferred_bank: process.env.PAYSTACK_PREFERRED_BANK || 'wema-bank', country: 'NG' }),
  });
  if (!ar.ok) {
    await db.from('paystack_customers').upsert({ member_id: user.id, customer_code, status: 'failed' }, { onConflict: 'member_id' });
    return Response.json({ error: 'Funding account is not available for your profile yet.' }, { status: 502 });
  }
  await db.from('paystack_customers').upsert({ member_id: user.id, customer_code, status: 'pending' }, { onConflict: 'member_id' });
  return Response.json({ status: 'pending' });
}
