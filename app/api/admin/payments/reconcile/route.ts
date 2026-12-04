// app/api/admin/payments/reconcile/route.ts
import { serviceClient, userClient } from '@/lib/supabase/server';
import { PAYSTACK, logPayment, processCharge } from '@/lib/payments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Admin-only investigation tools for "member was debited but wallet not credited":
 *   { reference }          verify ONE Paystack reference and credit it if valid and not yet credited
 *   { sync: true, days }   scan recent successful Paystack transfers and credit any that were missed
 * Both are idempotent (the wallet ledger reference is unique) and every step is written to payment_log.
 */
export async function POST(req: Request) {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) return Response.json({ error: 'Paystack is not configured.' }, { status: 503 });

  const supa = await userClient();
  const { data: { user } } = await supa.auth.getUser();
  if (!user) return Response.json({ error: 'Authentication required' }, { status: 401 });
  const { data: isAdmin } = await supa.rpc('is_admin');
  if (!isAdmin) return Response.json({ error: 'Admin access required' }, { status: 403 });

  let body: { reference?: string; sync?: boolean; days?: number };
  try { body = await req.json(); } catch { return Response.json({ error: 'Bad request' }, { status: 400 }); }
  const db = serviceClient();

  if (body.reference) {
    const reference = String(body.reference).trim();
    if (!/^[A-Za-z0-9_.=-]{4,100}$/.test(reference)) return Response.json({ error: 'That does not look like a Paystack reference.' }, { status: 400 });
    const r = await processCharge(db, secret, reference, { source: 'admin_verify', signatureValid: null, eventType: 'admin.verify' });
    return Response.json({ outcome: r.outcome, detail: r.detail ?? null, credited: !!r.credited, amountKobo: r.amountKobo ?? null }, { status: r.http >= 500 ? 502 : 200 });
  }

  if (body.sync) {
    const days = Math.min(30, Math.max(1, Math.floor(Number(body.days) || 3)));
    const from = new Date(Date.now() - days * 86400_000).toISOString();
    const found: string[] = [];
    for (let page = 1; page <= 5; page++) {
      const r = await fetch(`${PAYSTACK}/transaction?status=success&perPage=100&page=${page}&from=${encodeURIComponent(from)}`, { headers: { Authorization: `Bearer ${secret}` }, cache: 'no-store' });
      if (!r.ok) { await logPayment(db, { source: 'admin_sync', outcome: 'verify_failed', detail: `Paystack list returned HTTP ${r.status}` }); return Response.json({ error: 'Could not read transactions from Paystack. Try again.' }, { status: 502 }); }
      const list: any[] = (await r.json())?.data ?? [];
      list.filter(t => t?.channel === 'dedicated_nuban' && t?.reference).forEach(t => found.push(String(t.reference)));
      if (list.length < 100) break;
    }
    const refs = [...new Set(found)];
    const ledger = refs.length ? await db.rpc('svc_credited_references', { p_references: refs.map(x => `paystack:${x}`) }) : { data: [] as string[], error: null };
    if (ledger.error) return Response.json({ error: 'Could not read the wallet ledger. Try again.' }, { status: 500 });
    const done = new Set((ledger.data ?? []) as string[]);
    const missing = refs.filter(x => !done.has(`paystack:${x}`));
    const summary = { checked: refs.length, alreadyCredited: refs.length - missing.length, newlyCredited: 0, unmatched: 0, failed: 0 };
    for (const ref of missing) {
      const r = await processCharge(db, secret, ref, { source: 'admin_sync', signatureValid: null, eventType: 'admin.sync' });
      if (r.outcome === 'credited') summary.newlyCredited++; else if (r.outcome === 'unmatched') summary.unmatched++; else if (r.outcome !== 'duplicate' && r.outcome !== 'ignored') summary.failed++;
    }
    return Response.json(summary);
  }
  return Response.json({ error: 'Nothing to do' }, { status: 400 });
}
