// Sends the next batch of an email campaign through the admin's SMTP settings. The browser calls this
// repeatedly until `remaining` is 0. Each call claims at most BATCH recipients, so a campaign is resumable
// and one bad address never blocks the rest.
import { serviceClient } from '@/lib/supabase/server';
import { loadSmtp, makeTransport, renderEmail } from '@/lib/email';
import { requireAdmin } from '@/lib/adminGuard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BATCH = 20;

export async function POST(req: Request) {
  const who = await requireAdmin(); if (who instanceof Response) return who;
  const body = await req.json().catch(() => null);
  const id = String(body?.announcement_id ?? '');
  if (!UUID.test(id)) return Response.json({ error: 'Invalid request' }, { status: 400 });

  const db = serviceClient();
  const found = await db.rpc('email_campaign_get', { p_id: id });
  const camp = found.data as { id: string; kind: string; title: string; body: string } | null;
  if (found.error || !camp) return Response.json({ error: 'Campaign not found' }, { status: 404 });
  const smtp = await loadSmtp();
  if (!smtp || !smtp.enabled) return Response.json({ error: 'Email is turned off or not set up. A super admin can fix this in the email settings.' }, { status: 400 });

  const claimed = await db.rpc('email_campaign_next_batch', { p_id: id, p_limit: BATCH });
  if (claimed.error) return Response.json({ error: 'Could not start sending. Please try again.' }, { status: 500 });
  const rows = (claimed.data ?? []) as { member_id: string; email: string; full_name: string }[];

  const transport = makeTransport(smtp);
  const results: { member_id: string; ok: boolean; error?: string }[] = [];
  try {
    for (let i = 0; i < rows.length; i += 3) {
      const slice = rows.slice(i, i + 3);
      const done = await Promise.all(slice.map(async r => {
        try {
          const m = renderEmail({ subject: camp.title, body: camp.body, name: r.full_name, brand: smtp.from_name || 'Hifreety' });
          await transport.sendMail({
            from: { name: smtp.from_name || 'Hifreety', address: smtp.from_email }, to: r.email,
            replyTo: smtp.reply_to || undefined, subject: camp.title, text: m.text, html: m.html,
          });
          return { member_id: r.member_id, ok: true };
        } catch (e) {
          return { member_id: r.member_id, ok: false, error: e instanceof Error ? e.message : 'Send failed' };
        }
      }));
      results.push(...done);
    }
  } finally { transport.close(); }

  const rec = await db.rpc('email_campaign_record', { p_id: id, p_results: results });
  if (rec.error) return Response.json({ error: 'Sent, but could not save the results. Reload to see the status.' }, { status: 500 });
  return Response.json(rec.data);
}
