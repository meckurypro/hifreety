// app/api/kyc/verify/route.ts
// Automatic BVN review. Resolves the member's stored BVN with Paystack and approves it when the name on the
// BVN matches the profile name. Anything it cannot confirm goes to an admin (never auto-rejected).
// A member checks their own BVN; an admin may pass { member_id } to re-run the check for someone.
// The BVN and Paystack's identity data never leave the server: the response is only a status.
import { serviceClient, userClient } from '@/lib/supabase/server';
import { paystack, paystackConfigured } from '@/lib/paystack';
import { allow } from '@/lib/ratelimit';
import { namesMatch } from '@/lib/names';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const supa = await userClient();
  const { data: { user } } = await supa.auth.getUser();
  if (!user) return Response.json({ error: 'Authentication required' }, { status: 401 });
  if (!allow(`kyc:${user.id}`, 6, 60_000)) return Response.json({ error: 'Please wait a minute and try again.' }, { status: 429 });

  const body = await req.json().catch(() => null);
  let target = user.id;
  if (body?.member_id && body.member_id !== user.id) {
    const { data: me } = await supa.from('profiles').select('role').eq('id', user.id).single();
    if (!me || (me.role !== 'admin' && me.role !== 'super_admin')) return Response.json({ error: 'Admin access required' }, { status: 403 });
    if (!UUID.test(String(body.member_id))) return Response.json({ error: 'Invalid request' }, { status: 400 });
    target = String(body.member_id);
  }

  // Only a BVN that is still waiting for review is checked (RLS: own row, or any row for an admin).
  const { data: kyc } = await supa.from('member_kyc').select('status').eq('member_id', target).maybeSingle();
  if (!kyc) return Response.json({ status: 'none' });
  if (kyc.status !== 'submitted') return Response.json({ status: kyc.status });

  // service_role has no table access in this project: server-only functions.
  const db = serviceClient();
  const decide = async (approved: boolean, note: string) => {
    const r = await db.rpc('svc_kyc_auto_result', { p_member: target, p_approved: approved, p_note: note });
    return r.error ? null : String(r.data);
  };

  const [prof, bv] = await Promise.all([db.rpc('svc_get_profile', { p_member: target }), db.rpc('svc_member_bvn', { p_member: target })]);
  const bvn: string | null = bv.data ?? null;
  if (prof.error || bv.error || !bvn) return Response.json({ status: 'submitted' });
  const profileName: string = prof.data?.full_name ?? '';

  if (!paystackConfigured()) return Response.json({ status: (await decide(false, 'automatic check is not configured')) ?? 'submitted' });

  const r = await paystack<{ first_name?: string; last_name?: string; middle_name?: string }>(`/bank/resolve_bvn/${bvn}`);
  if (!r.ok || !r.data) {
    // Transient failure or the BVN lookup is not enabled for this Paystack account: a person decides.
    const why = r.networkError || r.status >= 500 ? 'Paystack could not be reached for the automatic check' : 'the automatic BVN check is not available on this Paystack account';
    return Response.json({ status: (await decide(false, why)) ?? 'submitted' });
  }
  const holder = [r.data.first_name, r.data.middle_name, r.data.last_name].filter(Boolean).join(' ');
  if (holder && namesMatch(holder, profileName)) {
    return Response.json({ status: (await decide(true, 'Name on the BVN matches the profile name (checked with Paystack)')) ?? 'submitted' });
  }
  return Response.json({ status: (await decide(false, 'the name on the BVN does not match the profile name')) ?? 'submitted' });
}
